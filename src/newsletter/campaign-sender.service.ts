import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CampaignStatus, DeliveryStatus } from '@prisma/client';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CampaignMailer } from './campaign-mailer.service';
import { CampaignsService } from './campaigns.service';
import type { RenderedCampaign } from './campaign-template.util';
import { PermanentMailError } from './mail/mail.service';
import { inactiveReason } from './subscriber-state.util';

const MAX_ATTEMPTS = 3;
const DEFAULT_BATCH_SIZE = 100;
const CONCURRENCY = 5;
// A claimed row not finished within this long means its worker died mid-send.
const STALE_CLAIM_MS = 10 * 60 * 1000;
const MAX_ERROR_LENGTH = 500;

interface ClaimedDelivery {
  id: string;
  campaignId: string;
  subscriberId: string | null;
  email: string;
  attempts: number;
}

// The DB is the queue: each tick claims a batch of PENDING deliveries with
// FOR UPDATE SKIP LOCKED, so several app instances can run this at once without
// ever mailing the same recipient twice, and no Redis/BullMQ is needed.
@Injectable()
export class CampaignSender {
  private readonly logger = new Logger(CampaignSender.name);
  private warnedNotReady = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: CampaignMailer,
    private readonly campaigns: CampaignsService,
    private readonly config: ConfigService,
  ) {}

  async tick(): Promise<void> {
    if (!this.mailer.isReady()) {
      // Queued work simply waits until email is configured.
      if (!this.warnedNotReady) {
        this.logger.warn(
          'Email is not fully configured (SMTP_HOST, MAIL_FROM/SMTP_FROM, PUBLIC_SITE_URL); campaigns will wait.',
        );
        this.warnedNotReady = true;
      }
      return;
    }
    this.warnedNotReady = false;

    await this.promoteDueCampaigns();
    await this.reclaimStaleClaims();
    await this.processBatch();
    await this.completeFinishedCampaigns();
  }

  private async promoteDueCampaigns(): Promise<void> {
    const due = await this.prisma.newsletterCampaign.findMany({
      where: {
        status: CampaignStatus.SCHEDULED,
        scheduledAt: { lte: new Date() },
      },
      select: { id: true, subject: true },
    });

    for (const campaign of due) {
      try {
        const queued = await this.campaigns.startSending(
          campaign.id,
          'SCHEDULED',
        );
        this.logger.log(
          `Started "${campaign.subject}": ${queued} recipient(s) queued.`,
        );
      } catch (error) {
        if (error instanceof ConflictException) {
          continue; // another instance started it first
        }
        if (error instanceof BadRequestException) {
          // Nobody to send to; cancel instead of retrying every minute forever.
          await this.prisma.newsletterCampaign.updateMany({
            where: { id: campaign.id, status: CampaignStatus.SCHEDULED },
            data: { status: CampaignStatus.CANCELLED, completedAt: new Date() },
          });
          this.logger.warn(
            `Cancelled "${campaign.subject}": no active subscribers.`,
          );
          continue;
        }
        this.logError(
          `Starting scheduled campaign ${campaign.id} failed`,
          error,
        );
      }
    }
  }

  private async reclaimStaleClaims(): Promise<void> {
    const { count } = await this.prisma.newsletterDelivery.updateMany({
      where: {
        status: DeliveryStatus.SENDING,
        claimedAt: { lt: new Date(Date.now() - STALE_CLAIM_MS) },
      },
      data: { status: DeliveryStatus.PENDING, claimedAt: null },
    });
    if (count > 0) {
      this.logger.warn(
        `Re-queued ${count} delivery(ies) abandoned by a stalled worker.`,
      );
    }
  }

  private async processBatch(): Promise<void> {
    const limit =
      Number(this.config.get<string>('MAIL_BATCH_SIZE')) || DEFAULT_BATCH_SIZE;

    const claimed = await this.prisma.$queryRaw<ClaimedDelivery[]>`
      UPDATE "newsletter_deliveries"
      SET "status" = 'SENDING'::"DeliveryStatus",
          "claimedAt" = now(),
          "attempts" = "attempts" + 1
      WHERE "id" IN (
        SELECT d."id"
        FROM "newsletter_deliveries" d
        JOIN "newsletter_campaigns" c ON c."id" = d."campaignId"
        WHERE d."status" = 'PENDING'::"DeliveryStatus"
          AND c."status" = 'SENDING'::"CampaignStatus"
        ORDER BY d."createdAt"
        LIMIT ${limit}::int
        FOR UPDATE OF d SKIP LOCKED
      )
      RETURNING "id", "campaignId", "subscriberId", "email", "attempts"`;

    if (claimed.length === 0) {
      return;
    }

    const campaignIds = [...new Set(claimed.map((d) => d.campaignId))];
    const subscriberIds = claimed
      .map((d) => d.subscriberId)
      .filter((id): id is string => id !== null);

    const [campaigns, subscribers] = await Promise.all([
      this.prisma.newsletterCampaign.findMany({
        where: { id: { in: campaignIds } },
        select: {
          id: true,
          subject: true,
          preheader: true,
          content: true,
          blocks: true,
          settings: true,
          template: true,
        },
      }),
      this.prisma.newsletterSubscriber.findMany({
        where: { id: { in: subscriberIds } },
        select: {
          id: true,
          unsubscribeToken: true,
          unsubscribedAt: true,
          confirmedAt: true,
          suppressedAt: true,
        },
      }),
    ]);

    // Rendered once per campaign, not once per recipient.
    const rendered = new Map<string, RenderedCampaign>(
      campaigns.map((c) => [c.id, this.mailer.render(c)]),
    );
    const subjectById = new Map(campaigns.map((c) => [c.id, c.subject]));
    const subscriberById = new Map(subscribers.map((s) => [s.id, s]));

    let sent = 0;
    for (let i = 0; i < claimed.length; i += CONCURRENCY) {
      const chunk = claimed.slice(i, i + CONCURRENCY);
      const results = await Promise.all(
        chunk.map((delivery) =>
          this.deliverOne(delivery, rendered, subjectById, subscriberById),
        ),
      );
      sent += results.filter(Boolean).length;
    }

    this.logger.log(`Processed ${claimed.length} delivery(ies), ${sent} sent.`);
  }

  // Resolves true only when the mail was actually sent.
  private async deliverOne(
    delivery: ClaimedDelivery,
    rendered: Map<string, RenderedCampaign>,
    subjectById: Map<string, string>,
    subscriberById: Map<
      string,
      {
        id: string;
        unsubscribeToken: string;
        unsubscribedAt: Date | null;
        confirmedAt: Date | null;
        suppressedAt: Date | null;
      }
    >,
  ): Promise<boolean> {
    try {
      const subscriber = delivery.subscriberId
        ? subscriberById.get(delivery.subscriberId)
        : undefined;
      const body = rendered.get(delivery.campaignId);
      const subject = subjectById.get(delivery.campaignId);

      // Re-checked at send time: someone may have unsubscribed, bounced (or been
      // deleted) after the campaign was queued, and must not get this mail.
      const skipReason = subscriber
        ? inactiveReason(subscriber)
        : 'Subscriber removed';
      if (!subscriber || skipReason || !body || !subject) {
        await this.finish(delivery.id, DeliveryStatus.SKIPPED, {
          error: skipReason ?? 'Subscriber removed',
        });
        return false;
      }

      await this.mailer.deliver({
        rendered: body,
        subject,
        to: delivery.email,
        unsubscribeToken: subscriber.unsubscribeToken,
        deliveryId: delivery.id,
      });
      await this.finish(delivery.id, DeliveryStatus.SENT, {
        sentAt: new Date(),
      });
      return true;
    } catch (error) {
      await this.handleFailure(delivery, error);
      return false;
    }
  }

  private async handleFailure(
    delivery: ClaimedDelivery,
    error: unknown,
  ): Promise<void> {
    const message = (
      error instanceof Error ? error.message : String(error)
    ).slice(0, MAX_ERROR_LENGTH);
    const giveUp =
      error instanceof PermanentMailError || delivery.attempts >= MAX_ATTEMPTS;

    try {
      if (giveUp) {
        await this.finish(delivery.id, DeliveryStatus.FAILED, {
          error: message,
        });
      } else {
        // Back to the queue; the next tick tries again.
        await this.prisma.newsletterDelivery.update({
          where: { id: delivery.id },
          data: {
            status: DeliveryStatus.PENDING,
            claimedAt: null,
            error: message,
          },
        });
      }
    } catch (dbError) {
      // Left as SENDING; reclaimStaleClaims() will requeue it.
      this.logError(
        `Recording failure for delivery ${delivery.id} failed`,
        dbError,
      );
    }
  }

  private finish(
    id: string,
    status: DeliveryStatus,
    extra: { error?: string; sentAt?: Date },
  ) {
    return this.prisma.newsletterDelivery.update({
      where: { id },
      data: { status, claimedAt: null, ...extra },
    });
  }

  private async completeFinishedCampaigns(): Promise<void> {
    const finished = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE "newsletter_campaigns" c
      SET "status" = 'SENT'::"CampaignStatus", "completedAt" = now()
      WHERE c."status" = 'SENDING'::"CampaignStatus"
        AND NOT EXISTS (
          SELECT 1 FROM "newsletter_deliveries" d
          WHERE d."campaignId" = c."id"
            AND d."status" IN ('PENDING'::"DeliveryStatus", 'SENDING'::"DeliveryStatus")
        )
      RETURNING c."id"`;

    for (const { id } of finished) {
      this.logger.log(`Campaign ${id} finished sending.`);
    }
  }

  private logError(message: string, error: unknown): void {
    this.logger.error(
      message,
      error instanceof Error ? error.stack : String(error),
    );
  }
}
