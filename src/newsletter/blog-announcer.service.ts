import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BlogStatus, CampaignStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { stripMarkdown, truncate } from '../common/utils/text.util';
import { CampaignMailer } from './campaign-mailer.service';
import { CampaignsService } from './campaigns.service';

const BATCH = 5;
const SUMMARY_LENGTH = 300;
const PREHEADER_LENGTH = 140;

// Emails a blog to the subscribers once it is PUBLISHED, for posts whose author
// ticked "notify subscribers". Driven by polling rather than hooks in
// BlogsService so it also covers posts the blog scheduler flips from SCHEDULED
// to PUBLISHED, and so the blogs module stays unaware of newsletters.
@Injectable()
export class BlogAnnouncer {
  private readonly logger = new Logger(BlogAnnouncer.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: CampaignMailer,
    private readonly campaigns: CampaignsService,
    private readonly config: ConfigService,
  ) {}

  async announcePublishedBlogs(): Promise<void> {
    // Wait (don't claim) until email works, so nothing is silently dropped.
    if (!this.mailer.isReady()) {
      return;
    }

    const blogs = await this.prisma.blog.findMany({
      where: {
        status: BlogStatus.PUBLISHED,
        deletedAt: null,
        notifySubscribers: true,
        subscribersNotifiedAt: null,
      },
      orderBy: { publishedAt: 'asc' },
      take: BATCH,
      select: {
        id: true,
        title: true,
        slug: true,
        excerpt: true,
        content: true,
        authorId: true,
      },
    });

    for (const blog of blogs) {
      try {
        await this.announce(blog);
      } catch (error) {
        this.logger.error(
          `Announcing blog ${blog.id} failed`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
  }

  private async announce(blog: {
    id: string;
    title: string;
    slug: string;
    excerpt: string | null;
    content: string;
    authorId: string;
  }): Promise<void> {
    // The claim: only one instance wins, so a post is announced exactly once.
    // Re-checking status/flag here covers an unpublish or untick in between.
    const claimedAt = new Date();
    const { count } = await this.prisma.blog.updateMany({
      where: {
        id: blog.id,
        status: BlogStatus.PUBLISHED,
        deletedAt: null,
        notifySubscribers: true,
        subscribersNotifiedAt: null,
      },
      data: { subscribersNotifiedAt: claimedAt },
    });
    if (count === 0) {
      return;
    }

    const summary = truncate(
      blog.excerpt?.trim() || stripMarkdown(blog.content),
      SUMMARY_LENGTH,
    );
    const site = this.config
      .get<string>('PUBLIC_SITE_URL')
      ?.trim()
      .replace(/\/+$/, '');
    const link = `${site}/blog/${blog.slug}`;

    let campaign: { id: string };
    try {
      campaign = await this.prisma.newsletterCampaign.create({
        data: {
          subject: blog.title,
          preheader: truncate(summary, PREHEADER_LENGTH) || null,
          content: `# ${blog.title}\n\n${summary}\n\n[Read the full article](${link})`,
          createdById: blog.authorId,
        },
        select: { id: true },
      });
    } catch (error) {
      // Nothing was sent or even drafted, so give the post back: otherwise one
      // database hiccup means it is never announced and never retried.
      await this.prisma.blog.updateMany({
        where: { id: blog.id, subscribersNotifiedAt: claimedAt },
        data: { subscribersNotifiedAt: null },
      });
      throw error;
    }

    try {
      const queued = await this.campaigns.startSending(campaign.id, 'DRAFT');
      this.logger.log(
        `Announced "${blog.title}" to ${queued} subscriber(s) (campaign ${campaign.id}).`,
      );
    } catch (error) {
      if (error instanceof BadRequestException) {
        // No active subscribers: nothing to send, so don't leave a stray draft.
        await this.prisma.newsletterCampaign.update({
          where: { id: campaign.id },
          data: { status: CampaignStatus.CANCELLED, completedAt: new Date() },
        });
        this.logger.warn(
          `"${blog.title}" not announced: no active subscribers.`,
        );
        return;
      }
      // The campaign is kept as a draft so an admin can still send it by hand.
      throw error;
    }
  }
}
