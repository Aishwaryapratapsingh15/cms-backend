import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { CampaignSender } from './campaign-sender.service';
import { BlogAnnouncer } from './blog-announcer.service';

@Injectable()
export class NewsletterScheduler {
  private readonly logger = new Logger(NewsletterScheduler.name);
  private isRunning = false;

  constructor(
    private readonly sender: CampaignSender,
    private readonly announcer: BlogAnnouncer,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'send-newsletters' })
  async handleTick() {
    // A slow batch must not overlap the next tick in this process. Across
    // instances, CampaignSender's row claiming keeps ticks from colliding.
    if (this.isRunning) {
      this.logger.warn('Previous send run still in progress; skipping tick.');
      return;
    }

    this.isRunning = true;
    try {
      // First, so a post announced now is queued and sent in this same tick.
      await this.announcer.announcePublishedBlogs();
      await this.sender.tick();
    } catch (error) {
      this.logger.error(
        'Newsletter send tick failed',
        error instanceof Error ? error.stack : String(error),
      );
    } finally {
      this.isRunning = false;
    }
  }
}
