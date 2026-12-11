import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CampaignsService } from './campaigns.service';
import { CampaignMailer } from './campaign-mailer.service';
import { PrismaService } from '../prisma/prisma.service';

describe('CampaignsService', () => {
  let service: CampaignsService;
  let tx: {
    newsletterSubscriber: { count: jest.Mock };
    newsletterCampaign: { updateMany: jest.Mock };
    newsletterDelivery: { updateMany: jest.Mock };
    $executeRaw: jest.Mock;
  };
  let prisma: {
    newsletterCampaign: {
      create: jest.Mock;
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      updateMany: jest.Mock;
      deleteMany: jest.Mock;
    };
    newsletterDelivery: {
      groupBy: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
    };
    $transaction: jest.Mock;
  };
  let mailer: {
    assertReady: jest.Mock;
    render: jest.Mock;
    deliver: jest.Mock;
  };

  const campaign = (status: string) => ({
    id: 'c1',
    subject: 'Hello',
    preheader: null,
    content: 'Body',
    status,
  });

  beforeEach(async () => {
    tx = {
      newsletterSubscriber: { count: jest.fn().mockResolvedValue(3) },
      newsletterCampaign: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      newsletterDelivery: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $executeRaw: jest.fn().mockResolvedValue(3),
    };
    prisma = {
      newsletterCampaign: {
        create: jest.fn(),
        findUnique: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      newsletterDelivery: {
        groupBy: jest.fn().mockResolvedValue([]),
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      $transaction: jest.fn((cb: (t: typeof tx) => unknown) => cb(tx)),
    };
    mailer = {
      assertReady: jest.fn(),
      render: jest.fn().mockReturnValue({ html: 'h', text: 't' }),
      deliver: jest.fn().mockResolvedValue(undefined),
    };

    const module = await Test.createTestingModule({
      providers: [
        CampaignsService,
        { provide: PrismaService, useValue: prisma },
        { provide: CampaignMailer, useValue: mailer },
      ],
    }).compile();
    service = module.get(CampaignsService);
  });

  describe('update', () => {
    it('rejects editing a campaign that is not a draft', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(
        campaign('SENDING'),
      );

      await expect(service.update('c1', { subject: 'x' })).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.newsletterCampaign.updateMany).not.toHaveBeenCalled();
    });

    it('guards the write on status=DRAFT (no edit after a concurrent send)', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      prisma.newsletterCampaign.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.update('c1', { subject: 'x' })).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.newsletterCampaign.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'c1', status: 'DRAFT' } }),
      );
    });
  });

  describe('remove', () => {
    it.each(['SENDING', 'SENT', 'SCHEDULED'])(
      'refuses to delete a %s campaign',
      async (status) => {
        prisma.newsletterCampaign.findUnique.mockResolvedValue(
          campaign(status),
        );

        await expect(service.remove('c1')).rejects.toThrow(ConflictException);
        expect(prisma.newsletterCampaign.deleteMany).not.toHaveBeenCalled();
      },
    );

    it('deletes a draft', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      await expect(service.remove('c1')).resolves.toBeUndefined();
    });

    it('404s for an unknown campaign', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(null);
      await expect(service.remove('nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('startSending', () => {
    it('queues deliveries inside the same transaction as the status change', async () => {
      await expect(service.startSending('c1', 'DRAFT')).resolves.toBe(3);

      expect(tx.newsletterCampaign.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'c1', status: 'DRAFT' } }),
      );
      expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
    });

    it('refuses when there are no active subscribers, without touching the campaign', async () => {
      tx.newsletterSubscriber.count.mockResolvedValue(0);

      await expect(service.startSending('c1', 'DRAFT')).rejects.toThrow(
        BadRequestException,
      );
      expect(tx.newsletterCampaign.updateMany).not.toHaveBeenCalled();
    });

    it('does not queue anything when another request already started it', async () => {
      tx.newsletterCampaign.updateMany.mockResolvedValue({ count: 0 });

      await expect(service.startSending('c1', 'DRAFT')).rejects.toThrow(
        ConflictException,
      );
      expect(tx.$executeRaw).not.toHaveBeenCalled();
    });
  });

  describe('send', () => {
    it('fails fast when email is not configured', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      mailer.assertReady.mockImplementation(() => {
        throw new ServiceUnavailableException('Email is not configured');
      });

      await expect(service.send('c1')).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('schedule', () => {
    it('rejects a time in the past', async () => {
      await expect(
        service.schedule('c1', {
          scheduledAt: new Date(Date.now() - 1000).toISOString(),
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('only schedules drafts', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('SENT'));
      prisma.newsletterCampaign.updateMany.mockResolvedValue({ count: 0 });

      await expect(
        service.schedule('c1', {
          scheduledAt: new Date(Date.now() + 3_600_000).toISOString(),
        }),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('cancel', () => {
    it('returns a scheduled campaign to draft', async () => {
      prisma.newsletterCampaign.findUnique
        .mockResolvedValueOnce(campaign('SCHEDULED'))
        .mockResolvedValueOnce({ ...campaign('DRAFT'), createdBy: null });

      await service.cancel('c1');

      expect(prisma.newsletterCampaign.updateMany).toHaveBeenCalledWith({
        where: { id: 'c1', status: 'SCHEDULED' },
        data: { status: 'DRAFT', scheduledAt: null },
      });
    });

    it('stops a sending campaign and skips its pending recipients', async () => {
      prisma.newsletterCampaign.findUnique
        .mockResolvedValueOnce(campaign('SENDING'))
        .mockResolvedValueOnce({ ...campaign('CANCELLED'), createdBy: null });

      await service.cancel('c1');

      expect(tx.newsletterDelivery.updateMany).toHaveBeenCalledWith({
        where: { campaignId: 'c1', status: 'PENDING' },
        data: { status: 'SKIPPED', error: 'Campaign cancelled' },
      });
    });

    it('refuses a campaign that already finished', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('SENT'));
      await expect(service.cancel('c1')).rejects.toThrow(ConflictException);
    });
  });

  describe('sendTest', () => {
    it('sends with the inert preview token and a [TEST] subject', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));

      await service.sendTest('c1', '  Me@Example.com ');

      expect(mailer.deliver).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'me@example.com',
          subject: '[TEST] Hello',
          unsubscribeToken: 'preview',
        }),
      );
    });

    it('reports an SMTP failure as a 502 with the reason', async () => {
      prisma.newsletterCampaign.findUnique.mockResolvedValue(campaign('DRAFT'));
      mailer.deliver.mockRejectedValue(new Error('connection refused'));

      await expect(service.sendTest('c1', 'me@example.com')).rejects.toThrow(
        BadGatewayException,
      );
    });
  });
});
