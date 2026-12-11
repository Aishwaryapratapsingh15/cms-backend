import { Module } from '@nestjs/common';
import { NewsletterController } from './newsletter.controller';
import { NewsletterService } from './newsletter.service';
import { CampaignsController } from './campaigns.controller';
import { CampaignsService } from './campaigns.service';
import { CampaignMailer } from './campaign-mailer.service';
import { CampaignSender } from './campaign-sender.service';
import { NewsletterScheduler } from './newsletter.scheduler';
import { MailService } from './mail/mail.service';
import { BlogAnnouncer } from './blog-announcer.service';
import { NewsletterTrackingController } from './tracking.controller';
import { NewsletterTrackingService } from './tracking.service';
import { BounceWebhookGuard } from './bounce-webhook.guard';

@Module({
  controllers: [
    NewsletterController,
    CampaignsController,
    NewsletterTrackingController,
  ],
  providers: [
    NewsletterService,
    CampaignsService,
    CampaignMailer,
    CampaignSender,
    NewsletterScheduler,
    MailService,
    BlogAnnouncer,
    NewsletterTrackingService,
    BounceWebhookGuard,
  ],
})
export class NewsletterModule {}
