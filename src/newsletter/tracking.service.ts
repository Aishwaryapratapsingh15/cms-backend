import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { CampaignMailer } from './campaign-mailer.service';
import { verifyClick } from './tracking.util';

// Opens and clicks are best-effort signals: a failure to record one must never
// break the pixel or the redirect, so errors here are logged and swallowed.
@Injectable()
export class NewsletterTrackingService {
  private readonly logger = new Logger(NewsletterTrackingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: CampaignMailer,
    private readonly config: ConfigService,
  ) {}

  async recordOpen(deliveryId: string): Promise<void> {
    if (!this.mailer.trackingEnabled()) {
      return;
    }
    try {
      await this.prisma.newsletterDelivery.updateMany({
        where: { id: deliveryId },
        data: { openCount: { increment: 1 } },
      });
      await this.prisma.newsletterDelivery.updateMany({
        where: { id: deliveryId, openedAt: null },
        data: { openedAt: new Date() },
      });
    } catch (error) {
      this.logFailure('open', deliveryId, error);
    }
  }

  // Returns the destination only if this server signed it; the redirect is
  // never driven by an unsigned, attacker-supplied URL. Recording is skipped
  // when tracking is off, but links in already-sent mail keep working.
  async resolveClick(
    deliveryId: string,
    url: string,
    signature: string,
  ): Promise<string> {
    const secret = this.config.get<string>('JWT_SECRET');
    if (
      !secret ||
      !/^https?:\/\//i.test(url) ||
      !verifyClick(secret, deliveryId, url, signature)
    ) {
      throw new BadRequestException('Invalid link.');
    }

    if (this.mailer.trackingEnabled()) {
      try {
        await this.prisma.newsletterDelivery.updateMany({
          where: { id: deliveryId },
          data: { clickCount: { increment: 1 } },
        });
        await this.prisma.newsletterDelivery.updateMany({
          where: { id: deliveryId, clickedAt: null },
          data: { clickedAt: new Date() },
        });
      } catch (error) {
        this.logFailure('click', deliveryId, error);
      }
    }
    return url;
  }

  private logFailure(kind: string, deliveryId: string, error: unknown): void {
    this.logger.warn(
      `Recording ${kind} for delivery ${deliveryId} failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
