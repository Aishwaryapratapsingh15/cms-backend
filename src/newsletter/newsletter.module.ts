import { Module } from '@nestjs/common';
import { NewsletterController } from './newsletter.controller';
import { NewsletterService } from './newsletter.service';
import { CampaignsController } from './campaigns.controller';
import { CampaignsService } from './campaigns.service';
import { CampaignMailer } from './campaign-mailer.service';
import { CampaignSender } from './campaign-sender.service';
import { NewsletterScheduler } from './newsletter.scheduler';
import { MailService } from './mail/mail.service';
import { TemplatesController } from './templates.controller';
import { NewsletterPagesController } from './newsletter-pages.controller';
import { TemplatesService } from './templates.service';
import { BlogAnnouncer } from './blog-announcer.service';
import { NewsletterTrackingController } from './tracking.controller';
import { NewsletterTrackingService } from './tracking.service';
import { BounceWebhookGuard } from './bounce-webhook.guard';

@Module({
  controllers: [
    NewsletterController,
    CampaignsController,
    NewsletterTrackingController,
    TemplatesController,
    NewsletterPagesController,
  ],
  providers: [
    NewsletterService,
    CampaignsService,
    CampaignMailer,
    CampaignSender,
    NewsletterScheduler,
    MailService,
    BlogAnnouncer,
    TemplatesService,
    NewsletterTrackingService,
    BounceWebhookGuard,
  ],
})
export class NewsletterModule {}
