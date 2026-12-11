import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CampaignStatus, DeliveryStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ACTIVE_SUBSCRIBER_WHERE } from './subscriber-state.util';
import { CampaignMailer } from './campaign-mailer.service';
import { CreateCampaignDto } from './dto/create-campaign.dto';
import { UpdateCampaignDto } from './dto/update-campaign.dto';
import { ScheduleCampaignDto } from './dto/schedule-campaign.dto';
import { ListCampaignsQueryDto } from './dto/list-campaigns-query.dto';
import { ListDeliveriesQueryDto } from './dto/list-deliveries-query.dto';

const CAMPAIGN_SELECT = {
  id: true,
  subject: true,
  preheader: true,
  content: true,
  status: true,
  scheduledAt: true,
  startedAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, fullName: true } },
} satisfies Prisma.NewsletterCampaignSelect;

type DeliveryCounts = Record<DeliveryStatus, number> & {
  total: number;
  // Engagement; stays 0 unless NEWSLETTER_TRACKING is enabled.
  opened: number;
  clicked: number;
};

function emptyCounts(): DeliveryCounts {
  return {
    PENDING: 0,
    SENDING: 0,
    SENT: 0,
    FAILED: 0,
    SKIPPED: 0,
    total: 0,
    opened: 0,
    clicked: 0,
  };
}

@Injectable()
export class CampaignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: CampaignMailer,
  ) {}

  create(dto: CreateCampaignDto, userId: string) {
    return this.prisma.newsletterCampaign.create({
      data: {
        subject: dto.subject,
        preheader: dto.preheader || null,
        content: dto.content,
        createdById: userId,
      },
      select: CAMPAIGN_SELECT,
    });
  }

  async findAll(query: ListCampaignsQueryDto) {
    const { page, limit, search, status, sortBy, sortOrder } = query;

    const where: Prisma.NewsletterCampaignWhereInput = {
      ...(search && { subject: { contains: search, mode: 'insensitive' } }),
      ...(status && { status }),
    };

    const [campaigns, total] = await Promise.all([
      this.prisma.newsletterCampaign.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
        // The list doesn't need every body; the detail view does.
        select: { ...CAMPAIGN_SELECT, content: false },
      }),
      this.prisma.newsletterCampaign.count({ where }),
    ]);

    const countsById = await this.countDeliveries(campaigns.map((c) => c.id));
    const items = campaigns.map((campaign) => ({
      ...campaign,
      stats: countsById.get(campaign.id) ?? emptyCounts(),
    }));

    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(id: string) {
    const campaign = await this.prisma.newsletterCampaign.findUnique({
      where: { id },
      select: CAMPAIGN_SELECT,
    });
    if (!campaign) {
      throw new NotFoundException('Campaign not found.');
    }

    const countsById = await this.countDeliveries([id]);
    return { ...campaign, stats: countsById.get(id) ?? emptyCounts() };
  }

  async update(id: string, dto: UpdateCampaignDto) {
    const campaign = await this.requireCampaign(id);
    if (campaign.status !== CampaignStatus.DRAFT) {
      throw new ConflictException(
        'Only draft campaigns can be edited. Unschedule it first to change it.',
      );
    }

    // Guarded on status so an edit can't slip in after a concurrent send began.
    const { count } = await this.prisma.newsletterCampaign.updateMany({
      where: { id, status: CampaignStatus.DRAFT },
      data: {
        ...(dto.subject !== undefined && { subject: dto.subject }),
        ...(dto.preheader !== undefined && {
          preheader: dto.preheader || null,
        }),
        ...(dto.content !== undefined && { content: dto.content }),
      },
    });
    if (count === 0) {
      throw new ConflictException('Campaign is no longer a draft.');
    }

    return this.findOne(id);
  }

  async remove(id: string): Promise<void> {
    const campaign = await this.requireCampaign(id);
    if (
      campaign.status !== CampaignStatus.DRAFT &&
      campaign.status !== CampaignStatus.CANCELLED
    ) {
      throw new ConflictException(
        'Only draft or cancelled campaigns can be deleted; sent campaigns are kept as a record.',
      );
    }

    const { count } = await this.prisma.newsletterCampaign.deleteMany({
      where: {
        id,
        status: { in: [CampaignStatus.DRAFT, CampaignStatus.CANCELLED] },
      },
    });
    if (count === 0) {
      throw new ConflictException('Campaign can no longer be deleted.');
    }
  }

  async sendTest(id: string, email: string): Promise<void> {
    const campaign = await this.requireCampaign(id);
    this.mailer.assertReady();

    try {
      await this.mailer.deliver({
        rendered: this.mailer.render(campaign),
        subject: `[TEST] ${campaign.subject}`,
        to: email.trim().toLowerCase(),
        // Never a real subscriber's token: a test mail's link must be inert.
        unsubscribeToken: 'preview',
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new BadGatewayException(`Could not send the test email: ${reason}`);
    }
  }

  async send(id: string) {
    await this.requireCampaign(id);
    this.mailer.assertReady();
    await this.startSending(id, 'DRAFT');
    return this.findOne(id);
  }

  async schedule(id: string, dto: ScheduleCampaignDto) {
    const scheduledAt = new Date(dto.scheduledAt);
    if (scheduledAt.getTime() <= Date.now()) {
      throw new BadRequestException('scheduledAt must be in the future.');
    }

    await this.requireCampaign(id);
    this.mailer.assertReady();

    const { count } = await this.prisma.newsletterCampaign.updateMany({
      where: { id, status: CampaignStatus.DRAFT },
      data: { status: CampaignStatus.SCHEDULED, scheduledAt },
    });
    if (count === 0) {
      throw new ConflictException('Only draft campaigns can be scheduled.');
    }

    return this.findOne(id);
  }

  // SCHEDULED goes back to an editable DRAFT; a SENDING campaign is stopped
  // for good (recipients already mailed stay mailed).
  async cancel(id: string) {
    const campaign = await this.requireCampaign(id);

    if (campaign.status === CampaignStatus.SCHEDULED) {
      const { count } = await this.prisma.newsletterCampaign.updateMany({
        where: { id, status: CampaignStatus.SCHEDULED },
        data: { status: CampaignStatus.DRAFT, scheduledAt: null },
      });
      if (count === 0) {
        throw new ConflictException('Campaign already started sending.');
      }
      return this.findOne(id);
    }

    if (campaign.status === CampaignStatus.SENDING) {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.newsletterCampaign.updateMany({
          where: { id, status: CampaignStatus.SENDING },
          data: { status: CampaignStatus.CANCELLED, completedAt: new Date() },
        });
        if (count === 0) {
          throw new ConflictException('Campaign already finished sending.');
        }
        await tx.newsletterDelivery.updateMany({
          where: { campaignId: id, status: DeliveryStatus.PENDING },
          data: { status: DeliveryStatus.SKIPPED, error: 'Campaign cancelled' },
        });
      });
      return this.findOne(id);
    }

    throw new ConflictException(
      'Only scheduled or in-progress campaigns can be cancelled.',
    );
  }

  async findDeliveries(id: string, query: ListDeliveriesQueryDto) {
    await this.requireCampaign(id);

    const { page, limit, status, sortOrder } = query;
    const where: Prisma.NewsletterDeliveryWhereInput = {
      campaignId: id,
      ...(status && { status }),
    };

    const [items, total] = await Promise.all([
      this.prisma.newsletterDelivery.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: sortOrder },
        select: {
          id: true,
          email: true,
          status: true,
          attempts: true,
          error: true,
          sentAt: true,
          openedAt: true,
          openCount: true,
          clickedAt: true,
          clickCount: true,
        },
      }),
      this.prisma.newsletterDelivery.count({ where }),
    ]);

    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  // Moves a campaign into SENDING and queues one delivery per active subscriber,
  // atomically. The status-guarded update is what makes a double-click (or the
  // scheduler racing an admin) queue the recipients exactly once.
  async startSending(id: string, from: 'DRAFT' | 'SCHEDULED'): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const recipients = await tx.newsletterSubscriber.count({
        where: ACTIVE_SUBSCRIBER_WHERE,
      });
      if (recipients === 0) {
        throw new BadRequestException(
          'There are no active subscribers to send to.',
        );
      }

      const { count } = await tx.newsletterCampaign.updateMany({
        where: { id, status: from },
        data: { status: CampaignStatus.SENDING, startedAt: new Date() },
      });
      if (count === 0) {
        throw new ConflictException(
          'Campaign is not in a state that can be sent.',
        );
      }

      return tx.$executeRaw`
        INSERT INTO "newsletter_deliveries" ("id", "campaignId", "subscriberId", "email", "status", "createdAt")
        SELECT gen_random_uuid()::text, ${id}::text, s."id", s."email", 'PENDING'::"DeliveryStatus", now()
        FROM "newsletter_subscribers" s
        WHERE s."unsubscribedAt" IS NULL
          AND s."confirmedAt" IS NOT NULL
          AND s."suppressedAt" IS NULL
        ON CONFLICT ("campaignId", "email") DO NOTHING`;
    });
  }

  private async requireCampaign(id: string) {
    const campaign = await this.prisma.newsletterCampaign.findUnique({
      where: { id },
    });
    if (!campaign) {
      throw new NotFoundException('Campaign not found.');
    }
    return campaign;
  }

  private async countDeliveries(
    campaignIds: string[],
  ): Promise<Map<string, DeliveryCounts>> {
    const result = new Map<string, DeliveryCounts>();
    if (campaignIds.length === 0) {
      return result;
    }

    const groups = await this.prisma.newsletterDelivery.groupBy({
      by: ['campaignId', 'status'],
      where: { campaignId: { in: campaignIds } },
      _count: { _all: true },
    });

    for (const group of groups) {
      const counts = result.get(group.campaignId) ?? emptyCounts();
      counts[group.status] = group._count._all;
      counts.total += group._count._all;
      result.set(group.campaignId, counts);
    }

    const [opened, clicked] = await Promise.all([
      this.prisma.newsletterDelivery.groupBy({
        by: ['campaignId'],
        where: { campaignId: { in: campaignIds }, openedAt: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.newsletterDelivery.groupBy({
        by: ['campaignId'],
        where: { campaignId: { in: campaignIds }, clickedAt: { not: null } },
        _count: { _all: true },
      }),
    ]);
    for (const row of opened) {
      const counts = result.get(row.campaignId);
      if (counts) counts.opened = row._count._all;
    }
    for (const row of clicked) {
      const counts = result.get(row.campaignId);
      if (counts) counts.clicked = row._count._all;
    }
    return result;
  }
}
