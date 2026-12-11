import { BadRequestException } from '@nestjs/common';
import { NewsletterTrackingService } from './tracking.service';
import { signClick } from './tracking.util';

describe('NewsletterTrackingService', () => {
  const secret = 'jwt-secret';
  let prisma: { newsletterDelivery: { updateMany: jest.Mock } };
  let mailer: { trackingEnabled: jest.Mock };
  let service: NewsletterTrackingService;

  beforeEach(() => {
    prisma = {
      newsletterDelivery: { updateMany: jest.fn().mockResolvedValue({}) },
    };
    mailer = { trackingEnabled: jest.fn().mockReturnValue(true) };
    service = new NewsletterTrackingService(
      prisma as never,
      mailer as never,
      {
        get: (key: string) => (key === 'JWT_SECRET' ? secret : undefined),
      } as never,
    );
  });

  describe('recordOpen', () => {
    it('counts every open and stamps the first one', async () => {
      await service.recordOpen('d1');

      expect(prisma.newsletterDelivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'd1' },
        data: { openCount: { increment: 1 } },
      });
      expect(prisma.newsletterDelivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'd1', openedAt: null },
        data: { openedAt: expect.any(Date) },
      });
    });

    it('records nothing when tracking is disabled', async () => {
      mailer.trackingEnabled.mockReturnValue(false);

      await service.recordOpen('d1');

      expect(prisma.newsletterDelivery.updateMany).not.toHaveBeenCalled();
    });

    it('swallows database errors so the pixel still loads', async () => {
      prisma.newsletterDelivery.updateMany.mockRejectedValue(new Error('db'));

      await expect(service.recordOpen('d1')).resolves.toBeUndefined();
    });
  });

  describe('resolveClick', () => {
    const url = 'https://example.com/post';

    it('returns the destination and records the click for a valid signature', async () => {
      const target = await service.resolveClick(
        'd1',
        url,
        signClick(secret, 'd1', url),
      );

      expect(target).toBe(url);
      expect(prisma.newsletterDelivery.updateMany).toHaveBeenCalledWith({
        where: { id: 'd1' },
        data: { clickCount: { increment: 1 } },
      });
    });

    it('refuses an unsigned or tampered url (no open redirect)', async () => {
      await expect(
        service.resolveClick('d1', 'https://evil.example', 'bad'),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.resolveClick(
          'd1',
          url,
          signClick(secret, 'd1', 'https://other.test'),
        ),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.newsletterDelivery.updateMany).not.toHaveBeenCalled();
    });

    it('refuses a non-http(s) destination even if it is signed', async () => {
      const bad = 'javascript:alert(1)';
      await expect(
        service.resolveClick('d1', bad, signClick(secret, 'd1', bad)),
      ).rejects.toThrow(BadRequestException);
    });

    it('still redirects, without recording, when tracking is off', async () => {
      mailer.trackingEnabled.mockReturnValue(false);

      await expect(
        service.resolveClick('d1', url, signClick(secret, 'd1', url)),
      ).resolves.toBe(url);
      expect(prisma.newsletterDelivery.updateMany).not.toHaveBeenCalled();
    });
  });
});
