import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SubscribeDto } from './dto/subscribe.dto';
import { ListSubscribersQueryDto } from './dto/list-subscribers-query.dto';
import { CampaignMailer } from './campaign-mailer.service';
import { ACTIVE_SUBSCRIBER_WHERE } from './subscriber-state.util';
import type { BounceEventDto } from './dto/bounce-webhook.dto';

const NOT_FOUND_ERROR = 'P2025';
const UNIQUE_CONSTRAINT_ERROR = 'P2002';
// Repeated sign-ups for the same unconfirmed address must not turn the form
// into a way to spam someone with confirmation emails.
const CONFIRMATION_RESEND_COOLDOWN_MS = 10 * 60 * 1000;

// `unsubscribeToken` is deliberately absent: it is the credential for the
// public unsubscribe link, so it must never leave through any response.
const SAFE_SUBSCRIBER_SELECT = {
  id: true,
  email: true,
  unsubscribedAt: true,
  confirmedAt: true,
  suppressedAt: true,
  suppressionReason: true,
  createdAt: true,
} satisfies Prisma.NewsletterSubscriberSelect;

@Injectable()
export class NewsletterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: CampaignMailer,
  ) {}

  private readonly logger = new Logger(NewsletterService.name);

  // Public and unauthenticated, so the response must be identical whether the
  // address was new, already subscribed, or re-subscribing: returning the row
  // (id, createdAt) would let anyone probe whether an email is on the list.
  // Double opt-in: the address only becomes mailable once its owner clicks the
  // link in the confirmation email, so nobody can subscribe someone else.
  async subscribe(dto: SubscribeDto): Promise<{ email: string }> {
    const email = dto.email.trim().toLowerCase();

    const existing = await this.prisma.newsletterSubscriber.findUnique({
      where: { email },
      select: {
        confirmedAt: true,
        unsubscribedAt: true,
        suppressedAt: true,
        confirmToken: true,
        confirmationSentAt: true,
      },
    });

    if (!existing) {
      const confirmToken = randomUUID();
      try {
        await this.prisma.newsletterSubscriber.create({
          data: { email, confirmToken, confirmationSentAt: new Date() },
        });
      } catch (error) {
        // A double-click or two tabs racing: the other request won, which is
        // exactly the outcome the caller wanted.
        if (!(
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === UNIQUE_CONSTRAINT_ERROR
        )) {
          throw error;
        }
        return { email };
      }
      this.sendConfirmation(email, confirmToken);
    } else if (existing.suppressedAt) {
      // Bounced or complained: never mailed again, and the caller is told nothing.
    } else if (existing.unsubscribedAt) {
      // Someone who unsubscribed and signs up again must re-confirm; otherwise a
      // third party could re-subscribe them.
      const confirmToken = randomUUID();
      await this.prisma.newsletterSubscriber.update({
        where: { email },
        data: {
          unsubscribedAt: null,
          confirmedAt: null,
          confirmToken,
          confirmationSentAt: new Date(),
        },
      });
      this.sendConfirmation(email, confirmToken);
    } else if (
      !existing.confirmedAt &&
      (!existing.confirmationSentAt ||
        Date.now() - existing.confirmationSentAt.getTime() >
          CONFIRMATION_RESEND_COOLDOWN_MS)
    ) {
      await this.prisma.newsletterSubscriber.update({
        where: { email },
        data: { confirmationSentAt: new Date() },
      });
      this.sendConfirmation(email, existing.confirmToken);
    }

    return { email };
  }

  // Not awaited by subscribe(): the response must not depend on (or reveal
  // through its timing) whether a mail was sent, and an SMTP outage must not
  // turn the sign-up into an error.
  private sendConfirmation(email: string, token: string): void {
    if (!this.mailer.isReady()) {
      this.logger.warn(
        `Confirmation email for ${email} not sent: SMTP_HOST, MAIL_FROM (or SMTP_FROM) and PUBLIC_SITE_URL must be set.`,
      );
      return;
    }
    this.mailer.sendConfirmation(email, token).catch((error: unknown) => {
      this.logger.error(
        `Confirmation email to ${email} failed`,
        error instanceof Error ? error.stack : String(error),
      );
    });
  }

  // Idempotent. An unknown token, or one belonging to someone who has since
  // unsubscribed, is rejected so an old email cannot re-activate them.
  async confirm(token: string): Promise<void> {
    const subscriber = await this.prisma.newsletterSubscriber.findUnique({
      where: { confirmToken: token },
      select: { id: true, confirmedAt: true, unsubscribedAt: true },
    });

    if (!subscriber || subscriber.unsubscribedAt) {
      throw new NotFoundException('Confirmation link is invalid.');
    }
    if (subscriber.confirmedAt) {
      return;
    }

    await this.prisma.newsletterSubscriber.updateMany({
      where: { id: subscriber.id, unsubscribedAt: null, confirmedAt: null },
      data: { confirmedAt: new Date() },
    });
  }

  // Called by the provider's bounce/complaint webhook. Only addresses we already
  // know are touched; suppression lasts until an admin deletes the subscriber.
  async suppress(events: BounceEventDto[]): Promise<{ suppressed: number }> {
    let suppressed = 0;
    for (const reason of ['BOUNCE', 'COMPLAINT'] as const) {
      const emails = [
        ...new Set(
          events
            .filter((event) => event.type === reason.toLowerCase())
            .map((event) => event.email.trim().toLowerCase()),
        ),
      ];
      if (emails.length === 0) continue;

      const { count } = await this.prisma.newsletterSubscriber.updateMany({
        where: { email: { in: emails }, suppressedAt: null },
        data: { suppressedAt: new Date(), suppressionReason: reason },
      });
      suppressed += count;
    }
    return { suppressed };
  }

  // Idempotent: using the link twice is not an error.
  async unsubscribe(token: string): Promise<void> {
    const subscriber = await this.prisma.newsletterSubscriber.findUnique({
      where: { unsubscribeToken: token },
      select: { id: true, unsubscribedAt: true },
    });

    if (!subscriber) {
      throw new NotFoundException('Unsubscribe link is invalid.');
    }
    if (subscriber.unsubscribedAt) {
      return;
    }

    await this.prisma.newsletterSubscriber.update({
      where: { id: subscriber.id },
      data: { unsubscribedAt: new Date() },
    });
  }

  async findAll(query: ListSubscribersQueryDto) {
    const { page, limit, search, status, sortBy, sortOrder } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.NewsletterSubscriberWhereInput = {
      ...(search && { email: { contains: search, mode: 'insensitive' } }),
      ...(status === 'active' && ACTIVE_SUBSCRIBER_WHERE),
      ...(status === 'unsubscribed' && { unsubscribedAt: { not: null } }),
      ...(status === 'pending' && {
        confirmedAt: null,
        unsubscribedAt: null,
        suppressedAt: null,
      }),
      ...(status === 'suppressed' && { suppressedAt: { not: null } }),
    };

    const [items, total] = await Promise.all([
      this.prisma.newsletterSubscriber.findMany({
        where,
        skip,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        select: SAFE_SUBSCRIBER_SELECT,
      }),
      this.prisma.newsletterSubscriber.count({ where }),
    ]);

    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  // Deleting a subscriber also erases their address from the delivery history
  // (the rows stay, so campaign statistics are unchanged): otherwise "delete"
  // would leave the email address behind in every campaign they were sent.
  async remove(id: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          UPDATE "newsletter_deliveries"
          SET "email" = 'deleted-' || "id" || '@erased.invalid', "error" = NULL
          WHERE "subscriberId" = ${id}`;
        await tx.newsletterSubscriber.delete({ where: { id } });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === NOT_FOUND_ERROR
      ) {
        throw new NotFoundException('Subscriber not found.');
      }
      throw error;
    }
  }

  // Sign-ups that never clicked the confirmation link (typos, bots, people who
  // changed their mind) were never mailed anything but the confirmation, so
  // there is no reason to keep their address.
  async purgeUnconfirmed(olderThanDays: number): Promise<number> {
    const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
    const { count } = await this.prisma.newsletterSubscriber.deleteMany({
      where: {
        confirmedAt: null,
        unsubscribedAt: null,
        suppressedAt: null,
        createdAt: { lt: cutoff },
        deliveries: { none: {} },
      },
    });
    return count;
  }
}
