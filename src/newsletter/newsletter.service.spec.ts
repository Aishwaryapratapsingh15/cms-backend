import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { NewsletterService } from './newsletter.service';
import { PrismaService } from '../prisma/prisma.service';
import { CampaignMailer } from './campaign-mailer.service';

describe('NewsletterService', () => {
  let service: NewsletterService;
  let prisma: {
    newsletterSubscriber: {
      findUnique: jest.Mock;
      findMany: jest.Mock;
      count: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      updateMany: jest.Mock;
      deleteMany: jest.Mock;
      delete: jest.Mock;
    };
    $transaction: jest.Mock;
    $executeRaw: jest.Mock;
  };
  let mailer: { isReady: jest.Mock; sendConfirmation: jest.Mock };

  beforeEach(async () => {
    prisma = {
      newsletterSubscriber: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        deleteMany: jest.fn(),
        delete: jest.fn(),
      },
      $executeRaw: jest.fn().mockResolvedValue(0),
      $transaction: jest.fn((cb: (tx: unknown) => unknown) => cb(prisma)),
    };
    mailer = {
      isReady: jest.fn().mockReturnValue(true),
      sendConfirmation: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NewsletterService,
        { provide: PrismaService, useValue: prisma },
        { provide: CampaignMailer, useValue: mailer },
      ],
    }).compile();

    service = module.get<NewsletterService>(NewsletterService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('subscribe', () => {
    it('creates an unconfirmed subscriber with a normalized email and mails a confirmation', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue(null);
      prisma.newsletterSubscriber.create.mockResolvedValue({});

      const result = await service.subscribe({ email: '  Jane@Example.com  ' });

      expect(prisma.newsletterSubscriber.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({ where: { email: 'jane@example.com' } }),
      );
      const { data } = prisma.newsletterSubscriber.create.mock.calls[0][0];
      expect(data).toMatchObject({ email: 'jane@example.com' });
      expect(data).not.toHaveProperty('confirmedAt');
      expect(mailer.sendConfirmation).toHaveBeenCalledWith(
        'jane@example.com',
        data.confirmToken,
      );
      expect(result).toEqual({ email: 'jane@example.com' });
    });

    it('answers identically for new, pending, confirmed, re-subscribing and suppressed addresses (no existence leak)', async () => {
      prisma.newsletterSubscriber.create.mockResolvedValue({});
      prisma.newsletterSubscriber.update.mockResolvedValue({});
      const state = (over: Record<string, unknown>) => ({
        confirmedAt: null,
        unsubscribedAt: null,
        suppressedAt: null,
        confirmToken: 'tok',
        confirmationSentAt: new Date(),
        ...over,
      });

      const answers: { email: string }[] = [];
      for (const existing of [
        null,
        state({}),
        state({ confirmedAt: new Date() }),
        state({ unsubscribedAt: new Date() }),
        state({ suppressedAt: new Date() }),
      ]) {
        prisma.newsletterSubscriber.findUnique.mockResolvedValueOnce(existing);
        answers.push(await service.subscribe({ email: 'jane@example.com' }));
      }

      for (const answer of answers) {
        expect(answer).toEqual(answers[0]);
      }
      expect(Object.keys(answers[0])).toEqual(['email']);
    });

    it('does nothing for an already-confirmed subscriber', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue({
        confirmedAt: new Date(),
        unsubscribedAt: null,
        suppressedAt: null,
      });

      await service.subscribe({ email: 'jane@example.com' });

      expect(prisma.newsletterSubscriber.create).not.toHaveBeenCalled();
      expect(prisma.newsletterSubscriber.update).not.toHaveBeenCalled();
      expect(mailer.sendConfirmation).not.toHaveBeenCalled();
    });

    it('never mails or reactivates a suppressed address', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue({
        confirmedAt: new Date(),
        unsubscribedAt: null,
        suppressedAt: new Date(),
      });

      await service.subscribe({ email: 'jane@example.com' });

      expect(prisma.newsletterSubscriber.update).not.toHaveBeenCalled();
      expect(mailer.sendConfirmation).not.toHaveBeenCalled();
    });

    it('makes someone who unsubscribed re-confirm, with a fresh token', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue({
        confirmedAt: new Date(),
        unsubscribedAt: new Date(),
        suppressedAt: null,
        confirmToken: 'old',
      });
      prisma.newsletterSubscriber.update.mockResolvedValue({});

      await service.subscribe({ email: 'jane@example.com' });

      const { where, data } =
        prisma.newsletterSubscriber.update.mock.calls[0][0];
      expect(where).toEqual({ email: 'jane@example.com' });
      expect(data).toMatchObject({ unsubscribedAt: null, confirmedAt: null });
      expect(data.confirmToken).not.toBe('old');
      expect(mailer.sendConfirmation).toHaveBeenCalledWith(
        'jane@example.com',
        data.confirmToken,
      );
    });

    it('re-sends the confirmation to a pending address, but not more than once per cooldown', async () => {
      prisma.newsletterSubscriber.update.mockResolvedValue({});
      const pending = (sentMinutesAgo: number) => ({
        confirmedAt: null,
        unsubscribedAt: null,
        suppressedAt: null,
        confirmToken: 'tok',
        confirmationSentAt: new Date(Date.now() - sentMinutesAgo * 60_000),
      });

      prisma.newsletterSubscriber.findUnique.mockResolvedValueOnce(pending(1));
      await service.subscribe({ email: 'jane@example.com' });
      expect(mailer.sendConfirmation).not.toHaveBeenCalled();

      prisma.newsletterSubscriber.findUnique.mockResolvedValueOnce(pending(30));
      await service.subscribe({ email: 'jane@example.com' });
      expect(mailer.sendConfirmation).toHaveBeenCalledWith(
        'jane@example.com',
        'tok',
      );
    });

    it('still succeeds when email is not configured or the send fails', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue(null);
      prisma.newsletterSubscriber.create.mockResolvedValue({});

      mailer.isReady.mockReturnValue(false);
      await expect(
        service.subscribe({ email: 'a@example.com' }),
      ).resolves.toEqual({ email: 'a@example.com' });
      expect(mailer.sendConfirmation).not.toHaveBeenCalled();

      mailer.isReady.mockReturnValue(true);
      mailer.sendConfirmation.mockRejectedValue(new Error('smtp down'));
      await expect(
        service.subscribe({ email: 'b@example.com' }),
      ).resolves.toEqual({ email: 'b@example.com' });
    });

    it('treats a concurrent duplicate insert as success, not a 500', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue(null);
      prisma.newsletterSubscriber.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('dup', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );

      await expect(
        service.subscribe({ email: 'jane@example.com' }),
      ).resolves.toEqual({ email: 'jane@example.com' });
      expect(mailer.sendConfirmation).not.toHaveBeenCalled();
    });

    it('still surfaces unexpected database errors', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue(null);
      prisma.newsletterSubscriber.create.mockRejectedValue(
        new Error('db down'),
      );

      await expect(
        service.subscribe({ email: 'jane@example.com' }),
      ).rejects.toThrow('db down');
    });
  });

  describe('confirm', () => {
    it('marks the subscriber confirmed', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue({
        id: 'sub-id',
        confirmedAt: null,
        unsubscribedAt: null,
      });
      prisma.newsletterSubscriber.updateMany.mockResolvedValue({ count: 1 });

      await service.confirm('token');

      expect(prisma.newsletterSubscriber.updateMany).toHaveBeenCalledWith({
        where: { id: 'sub-id', unsubscribedAt: null, confirmedAt: null },
        data: { confirmedAt: expect.any(Date) },
      });
    });

    it('is a no-op when already confirmed', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue({
        id: 'sub-id',
        confirmedAt: new Date(),
        unsubscribedAt: null,
      });

      await service.confirm('token');

      expect(prisma.newsletterSubscriber.updateMany).not.toHaveBeenCalled();
    });

    it('rejects an unknown token', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue(null);

      await expect(service.confirm('nope')).rejects.toThrow(NotFoundException);
    });

    it('rejects the link of someone who has since unsubscribed', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue({
        id: 'sub-id',
        confirmedAt: null,
        unsubscribedAt: new Date(),
      });

      await expect(service.confirm('token')).rejects.toThrow(NotFoundException);
      expect(prisma.newsletterSubscriber.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('suppress', () => {
    it('suppresses bounced and complaining addresses with the right reason', async () => {
      prisma.newsletterSubscriber.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.suppress([
        { email: 'Gone@Example.com', type: 'bounce' },
        { email: 'gone@example.com', type: 'bounce' },
        { email: 'angry@example.com', type: 'complaint' },
      ]);

      expect(prisma.newsletterSubscriber.updateMany).toHaveBeenCalledWith({
        where: { email: { in: ['gone@example.com'] }, suppressedAt: null },
        data: { suppressedAt: expect.any(Date), suppressionReason: 'BOUNCE' },
      });
      expect(prisma.newsletterSubscriber.updateMany).toHaveBeenCalledWith({
        where: { email: { in: ['angry@example.com'] }, suppressedAt: null },
        data: {
          suppressedAt: expect.any(Date),
          suppressionReason: 'COMPLAINT',
        },
      });
      expect(result).toEqual({ suppressed: 2 });
    });
  });

  describe('unsubscribe', () => {
    it('marks the subscriber unsubscribed', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue({
        id: 'sub-id',
        unsubscribedAt: null,
      });

      await service.unsubscribe('token');

      expect(prisma.newsletterSubscriber.update).toHaveBeenCalledWith({
        where: { id: 'sub-id' },
        data: { unsubscribedAt: expect.any(Date) },
      });
    });

    it('is a no-op when already unsubscribed', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue({
        id: 'sub-id',
        unsubscribedAt: new Date(),
      });

      await service.unsubscribe('token');

      expect(prisma.newsletterSubscriber.update).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for an unknown token', async () => {
      prisma.newsletterSubscriber.findUnique.mockResolvedValue(null);

      await expect(service.unsubscribe('nope')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findAll', () => {
    const base = { page: 2, limit: 10, sortBy: 'createdAt', sortOrder: 'desc' };

    beforeEach(() => {
      prisma.newsletterSubscriber.findMany.mockResolvedValue([]);
      prisma.newsletterSubscriber.count.mockResolvedValue(25);
    });

    it('paginates and reports totals', async () => {
      const result = await service.findAll(base as never);

      expect(prisma.newsletterSubscriber.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 10, take: 10, where: {} }),
      );
      expect(result.meta).toEqual({
        total: 25,
        page: 2,
        limit: 10,
        totalPages: 3,
      });
    });

    it('filters by search and unsubscribed status', async () => {
      await service.findAll({
        ...base,
        search: 'jane',
        status: 'unsubscribed',
      } as never);

      expect(prisma.newsletterSubscriber.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            email: { contains: 'jane', mode: 'insensitive' },
            unsubscribedAt: { not: null },
          },
        }),
      );
    });

    it('filters active subscribers', async () => {
      await service.findAll({ ...base, status: 'active' } as never);

      expect(prisma.newsletterSubscriber.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            confirmedAt: { not: null },
            unsubscribedAt: null,
            suppressedAt: null,
          },
        }),
      );
    });

    it('filters subscribers still waiting to confirm', async () => {
      await service.findAll({ ...base, status: 'pending' } as never);

      expect(prisma.newsletterSubscriber.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            confirmedAt: null,
            unsubscribedAt: null,
            suppressedAt: null,
          },
        }),
      );
    });

    it('filters suppressed subscribers', async () => {
      await service.findAll({ ...base, status: 'suppressed' } as never);

      expect(prisma.newsletterSubscriber.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { suppressedAt: { not: null } },
        }),
      );
    });

    it('never selects the unsubscribe token', async () => {
      await service.findAll(base as never);

      const { select } = prisma.newsletterSubscriber.findMany.mock.calls[0][0];
      expect(select).not.toHaveProperty('unsubscribeToken');
    });
  });

  describe('remove', () => {
    it('deletes the subscriber and erases their address from the delivery history first', async () => {
      prisma.newsletterSubscriber.delete.mockResolvedValue({});

      await service.remove('sub-id');

      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      expect(prisma.newsletterSubscriber.delete).toHaveBeenCalledWith({
        where: { id: 'sub-id' },
      });
      expect(prisma.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.newsletterSubscriber.delete.mock.invocationCallOrder[0],
      );
    });

    it('turns a missing row into NotFoundException', async () => {
      prisma.newsletterSubscriber.delete.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('missing', {
          code: 'P2025',
          clientVersion: 'test',
        }),
      );

      await expect(service.remove('nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('purgeUnconfirmed', () => {
    it('removes only never-confirmed, never-mailed sign-ups older than the cutoff', async () => {
      prisma.newsletterSubscriber.deleteMany.mockResolvedValue({ count: 4 });

      const removed = await service.purgeUnconfirmed(30);

      expect(removed).toBe(4);
      const { where } = prisma.newsletterSubscriber.deleteMany.mock.calls[0][0];
      expect(where).toMatchObject({
        confirmedAt: null,
        unsubscribedAt: null,
        suppressedAt: null,
        deliveries: { none: {} },
      });
      const cutoff = (where.createdAt.lt as Date).getTime();
      expect(Date.now() - cutoff).toBeGreaterThan(29.9 * 24 * 3600 * 1000);
      expect(Date.now() - cutoff).toBeLessThan(30.1 * 24 * 3600 * 1000);
    });
  });
});
