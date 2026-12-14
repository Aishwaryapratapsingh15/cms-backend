import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { CampaignSender } from './campaign-sender.service';
import { CampaignMailer } from './campaign-mailer.service';
import { CampaignsService } from './campaigns.service';
import { PermanentMailError, SystemicMailError } from './mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';

describe('CampaignSender', () => {
  let sender: CampaignSender;
  let prisma: {
    $queryRaw: jest.Mock;
    newsletterCampaign: {
      findMany: jest.Mock;
      updateMany: jest.Mock;
      findUnique: jest.Mock;
    };
    newsletterSubscriber: { findMany: jest.Mock };
    newsletterDelivery: { updateMany: jest.Mock; update: jest.Mock };
  };
  let mailer: { isReady: jest.Mock; render: jest.Mock; deliver: jest.Mock };
  let campaigns: { startSending: jest.Mock };

  const delivery = (over: Record<string, unknown> = {}) => ({
    id: 'd1',
    campaignId: 'c1',
    subscriberId: 's1',
    email: 'jane@example.com',
    attempts: 1,
    ...over,
  });
  const subscriber = (over: Record<string, unknown> = {}) => ({
    id: 's1',
    unsubscribeToken: 'tok',
    unsubscribedAt: null,
    confirmedAt: new Date(),
    suppressedAt: null,
    ...over,
  });

  // $queryRaw is called for the claim, then for the completion sweep.
  function claim(rows: unknown[]) {
    prisma.$queryRaw.mockResolvedValueOnce(rows).mockResolvedValueOnce([]);
  }
  const lastStatusUpdate = () =>
    prisma.newsletterDelivery.update.mock.calls.at(-1)?.[0] as {
      where: { id: string };
      data: Record<string, unknown>;
    };

  beforeEach(async () => {
    prisma = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      newsletterCampaign: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'c1', subject: 'Hello', preheader: null, content: 'Body' },
          ]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue({ status: 'SENDING' }),
      },
      newsletterSubscriber: {
        findMany: jest.fn().mockResolvedValue([subscriber()]),
      },
      newsletterDelivery: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    mailer = {
      isReady: jest.fn().mockReturnValue(true),
      render: jest.fn().mockReturnValue({ html: 'h', text: 't' }),
      deliver: jest.fn().mockResolvedValue(undefined),
    };
    campaigns = { startSending: jest.fn().mockResolvedValue(5) };

    const module = await Test.createTestingModule({
      providers: [
        CampaignSender,
        { provide: PrismaService, useValue: prisma },
        { provide: CampaignMailer, useValue: mailer },
        { provide: CampaignsService, useValue: campaigns },
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();
    sender = module.get(CampaignSender);
  });

  it('does nothing while email is not configured', async () => {
    mailer.isReady.mockReturnValue(false);

    await sender.tick();

    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect(prisma.newsletterCampaign.findMany).not.toHaveBeenCalled();
  });

  describe('delivery', () => {
    it('sends to the subscriber with their own unsubscribe token and marks it SENT', async () => {
      claim([delivery()]);

      await sender.tick();

      expect(mailer.deliver).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'jane@example.com',
          subject: 'Hello',
          unsubscribeToken: 'tok',
          deliveryId: 'd1',
        }),
      );
      expect(lastStatusUpdate().data).toMatchObject({
        status: 'SENT',
        claimedAt: null,
        sentAt: expect.any(Date),
      });
    });

    it('renders the campaign once, however many recipients it has', async () => {
      claim([
        delivery({ id: 'd1', subscriberId: 's1' }),
        delivery({ id: 'd2', subscriberId: 's2', email: 'b@example.com' }),
      ]);
      prisma.newsletterSubscriber.findMany.mockResolvedValue([
        subscriber(),
        subscriber({ id: 's2', unsubscribeToken: 'tok2' }),
      ]);

      await sender.tick();

      expect(mailer.render).toHaveBeenCalledTimes(1);
      expect(mailer.deliver).toHaveBeenCalledTimes(2);
    });

    it('skips someone who unsubscribed after the campaign was queued', async () => {
      claim([delivery()]);
      prisma.newsletterSubscriber.findMany.mockResolvedValue([
        subscriber({ unsubscribedAt: new Date() }),
      ]);

      await sender.tick();

      expect(mailer.deliver).not.toHaveBeenCalled();
      expect(lastStatusUpdate().data).toMatchObject({
        status: 'SKIPPED',
        error: 'Unsubscribed',
      });
    });

    it('skips a subscriber who was deleted', async () => {
      claim([delivery({ subscriberId: null })]);
      prisma.newsletterSubscriber.findMany.mockResolvedValue([]);

      await sender.tick();

      expect(mailer.deliver).not.toHaveBeenCalled();
      expect(lastStatusUpdate().data).toMatchObject({ status: 'SKIPPED' });
    });

    it('puts a transient failure back in the queue to retry', async () => {
      claim([delivery({ attempts: 1 })]);
      mailer.deliver.mockRejectedValue(new Error('ETIMEDOUT'));

      await sender.tick();

      expect(lastStatusUpdate().data).toMatchObject({
        status: 'PENDING',
        claimedAt: null,
        error: 'ETIMEDOUT',
      });
    });

    it('gives up after the maximum number of attempts', async () => {
      claim([delivery({ attempts: 3 })]);
      mailer.deliver.mockRejectedValue(new Error('ETIMEDOUT'));

      await sender.tick();

      expect(lastStatusUpdate().data).toMatchObject({ status: 'FAILED' });
    });

    it('fails a permanent rejection immediately, without retrying', async () => {
      claim([delivery({ attempts: 1 })]);
      mailer.deliver.mockRejectedValue(
        new PermanentMailError('550 no such user'),
      );

      await sender.tick();

      expect(lastStatusUpdate().data).toMatchObject({
        status: 'FAILED',
        error: '550 no such user',
      });
    });

    it('one bad recipient does not stop the rest of the batch', async () => {
      claim([
        delivery({ id: 'd1' }),
        delivery({ id: 'd2', subscriberId: 's2', email: 'b@example.com' }),
      ]);
      prisma.newsletterSubscriber.findMany.mockResolvedValue([
        subscriber(),
        subscriber({ id: 's2', unsubscribeToken: 'tok2' }),
      ]);
      mailer.deliver
        .mockRejectedValueOnce(new PermanentMailError('550'))
        .mockResolvedValueOnce(undefined);

      await sender.tick();

      expect(mailer.deliver).toHaveBeenCalledTimes(2);
    });
  });

  describe('failure handling', () => {
    const twoCampaigns = () => {
      prisma.newsletterCampaign.findMany.mockResolvedValue([
        { id: 'c1', subject: 'Broken', preheader: null, content: 'x' },
        { id: 'c2', subject: 'Fine', preheader: null, content: 'y' },
      ]);
      prisma.newsletterSubscriber.findMany.mockResolvedValue([
        subscriber(),
        subscriber({ id: 's2', unsubscribeToken: 'tok2' }),
      ]);
    };

    it('fails only the rows of a campaign whose layout no longer renders, and still sends the rest', async () => {
      twoCampaigns();
      claim([
        delivery({ id: 'd1', campaignId: 'c1' }),
        delivery({
          id: 'd2',
          campaignId: 'c2',
          subscriberId: 's2',
          email: 'b@example.com',
        }),
      ]);
      mailer.render.mockImplementation((c: { id: string }) => {
        if (c.id === 'c1')
          throw new Error('blocks[0].imageUrl must be an https:// image URL.');
        return { html: 'h', text: 't' };
      });

      await expect(sender.tick()).resolves.toBeUndefined();

      expect(prisma.newsletterDelivery.update).toHaveBeenCalledWith({
        where: { id: 'd1' },
        data: expect.objectContaining({
          status: 'FAILED',
          error: expect.stringContaining('Email layout is invalid'),
        }),
      });
      expect(mailer.deliver).toHaveBeenCalledTimes(1);
      expect(mailer.deliver).toHaveBeenCalledWith(
        expect.objectContaining({ to: 'b@example.com' }),
      );
      // The sweep that closes finished campaigns still ran.
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it('a provider/login problem does not use up the attempt, and pauses the batch', async () => {
      const rows = Array.from({ length: 12 }, (_, i) =>
        delivery({
          id: `d${i}`,
          subscriberId: 's1',
          email: `u${i}@example.com`,
          attempts: 3,
        }),
      );
      claim(rows);
      mailer.deliver.mockRejectedValue(
        new SystemicMailError('535 bad credentials'),
      );

      await sender.tick();

      // Only the first chunk was attempted; the other rows were handed back.
      expect(mailer.deliver.mock.calls.length).toBeLessThanOrEqual(5);
      const requeue = prisma.newsletterDelivery.update.mock.calls[0][0] as {
        data: Record<string, unknown>;
      };
      expect(requeue.data).toMatchObject({
        status: 'PENDING',
        error: '535 bad credentials',
        attempts: { decrement: 1 },
      });
      expect(prisma.newsletterDelivery.updateMany).toHaveBeenCalledWith({
        where: {
          id: { in: rows.slice(5).map((r) => r.id) },
          status: 'SENDING',
        },
        data: {
          status: 'PENDING',
          claimedAt: null,
          attempts: { decrement: 1 },
        },
      });
      // Nothing was marked FAILED, even though attempts was already at the maximum.
      const statuses = prisma.newsletterDelivery.update.mock.calls.map(
        (c: [{ data: { status: string } }]) => c[0].data.status,
      );
      expect(statuses).not.toContain('FAILED');
    });

    it('keeps the rest of a long batch claimed while earlier chunks send', async () => {
      const rows = Array.from({ length: 12 }, (_, i) =>
        delivery({
          id: `d${i}`,
          subscriberId: 's1',
          email: `u${i}@example.com`,
        }),
      );
      claim(rows);

      await sender.tick();

      const refreshes = prisma.newsletterDelivery.updateMany.mock.calls.filter(
        (c: [{ data: { claimedAt?: Date } }]) =>
          c[0].data.claimedAt instanceof Date,
      );
      expect(refreshes).toHaveLength(2);
      expect(refreshes[0][0].where.id.in).toHaveLength(7);
    });

    it('does not requeue a mail that failed after its campaign was cancelled', async () => {
      claim([delivery({ attempts: 1 })]);
      mailer.deliver.mockRejectedValue(new Error('ETIMEDOUT'));
      prisma.newsletterCampaign.findUnique.mockResolvedValue({
        status: 'CANCELLED',
      });

      await sender.tick();

      expect(lastStatusUpdate().data).toMatchObject({
        status: 'SKIPPED',
        error: 'Campaign cancelled',
      });
    });
  });

  describe('scheduled campaigns', () => {
    beforeEach(() => {
      prisma.newsletterCampaign.findMany.mockResolvedValueOnce([
        { id: 'c1', subject: 'Hello' },
      ]);
    });

    it('starts a due campaign', async () => {
      await sender.tick();
      expect(campaigns.startSending).toHaveBeenCalledWith('c1', 'SCHEDULED');
    });

    it('ignores a campaign another instance already started', async () => {
      campaigns.startSending.mockRejectedValue(new ConflictException());
      await expect(sender.tick()).resolves.toBeUndefined();
      expect(prisma.newsletterCampaign.updateMany).not.toHaveBeenCalled();
    });

    it('cancels a due campaign that has nobody to send to, instead of retrying forever', async () => {
      campaigns.startSending.mockRejectedValue(new BadRequestException());

      await sender.tick();

      expect(prisma.newsletterCampaign.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'c1', status: 'SCHEDULED' },
          data: expect.objectContaining({ status: 'CANCELLED' }),
        }),
      );
    });
  });

  it('re-queues deliveries abandoned by a stalled worker', async () => {
    prisma.newsletterDelivery.updateMany.mockResolvedValue({ count: 2 });

    await sender.tick();

    expect(prisma.newsletterDelivery.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'SENDING' }),
        data: { status: 'PENDING', claimedAt: null },
      }),
    );
  });
});
