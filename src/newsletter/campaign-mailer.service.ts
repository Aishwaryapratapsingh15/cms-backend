import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  renderConfirmation,
  withUnsubscribeUrl,
  type RenderedCampaign,
} from './campaign-template.util';
import { renderEmail, type EmailInput } from './render-email';
import { MailService } from './mail/mail.service';
import { applyTracking, signClick } from './tracking.util';

// Everything about turning a campaign into one recipient's email: the
// unsubscribe link, its one-click header, and the readiness checks shared by
// the admin actions and the background sender.
@Injectable()
export class CampaignMailer {
  constructor(
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  // Sending also needs PUBLIC_SITE_URL: every email must carry a working
  // unsubscribe link, and that page lives on the public site.
  isReady(): boolean {
    return this.mail.isConfigured() && Boolean(this.siteUrl());
  }

  assertReady(): void {
    if (!this.mail.isConfigured()) {
      throw new ServiceUnavailableException(
        'Email is not configured. Set SMTP_HOST and MAIL_FROM or SMTP_FROM (and SMTP_USER/SMTP_PASS if your server needs a login).',
      );
    }
    if (!this.siteUrl()) {
      throw new ServiceUnavailableException(
        'PUBLIC_SITE_URL is not set. It is required so every email can carry an unsubscribe link.',
      );
    }
  }

  render(campaign: EmailInput): RenderedCampaign {
    return renderEmail(campaign);
  }

  async deliver(params: {
    rendered: RenderedCampaign;
    subject: string;
    to: string;
    unsubscribeToken: string;
    // Present only for real recipients; test mails are never tracked.
    deliveryId?: string;
  }): Promise<void> {
    const { rendered, subject, to, unsubscribeToken, deliveryId } = params;
    const tracked = this.track(rendered, deliveryId);
    const personalised = withUnsubscribeUrl(
      tracked,
      this.unsubscribeUrl(unsubscribeToken),
    );

    await this.mail.send({
      to,
      subject,
      html: personalised.html,
      text: personalised.text,
      headers: this.unsubscribeHeaders(unsubscribeToken),
    });
  }

  // Open/click tracking is opt-in (NEWSLETTER_TRACKING=true) because it processes
  // recipients' behaviour; it also needs API_PUBLIC_URL for the tracker URLs.
  trackingEnabled(): boolean {
    return (
      this.config.get<string>('NEWSLETTER_TRACKING')?.trim().toLowerCase() ===
        'true' &&
      Boolean(this.apiUrl()) &&
      Boolean(this.trackingSecret())
    );
  }

  private track(
    rendered: RenderedCampaign,
    deliveryId: string | undefined,
  ): RenderedCampaign {
    const apiUrl = this.apiUrl();
    const secret = this.trackingSecret();
    if (!deliveryId || !apiUrl || !secret || !this.trackingEnabled()) {
      return rendered;
    }
    return {
      text: rendered.text,
      html: applyTracking(rendered.html, {
        apiUrl,
        deliveryId,
        sign: (url) => signClick(secret, deliveryId, url),
      }),
    };
  }

  async sendConfirmation(to: string, confirmToken: string): Promise<void> {
    const rendered = renderConfirmation(this.confirmUrl(confirmToken));
    await this.mail.send({
      to,
      subject: 'Please confirm your subscription',
      html: rendered.html,
      text: rendered.text,
    });
  }

  confirmUrl(token: string): string {
    return `${this.siteUrl()}/newsletter/confirm?token=${encodeURIComponent(token)}`;
  }

  unsubscribeUrl(token: string): string {
    return `${this.siteUrl()}/newsletter/unsubscribe?token=${encodeURIComponent(token)}`;
  }

  // RFC 8058 one-click unsubscribe (what Gmail/Yahoo require from bulk senders).
  // The POST endpoint lives on this API, so it needs the API's public URL; when
  // that isn't configured we still send the mailto-less browser link only.
  private unsubscribeHeaders(token: string): Record<string, string> {
    const apiUrl = this.apiUrl();

    const browserLink = `<${this.unsubscribeUrl(token)}>`;
    if (!apiUrl) {
      return { 'List-Unsubscribe': browserLink };
    }

    return {
      'List-Unsubscribe': `<${apiUrl}/newsletter/unsubscribe/${encodeURIComponent(token)}>, ${browserLink}`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    };
  }

  private apiUrl(): string | undefined {
    return (
      this.config.get<string>('API_PUBLIC_URL')?.trim().replace(/\/+$/, '') ||
      undefined
    );
  }

  private trackingSecret(): string | undefined {
    return this.config.get<string>('JWT_SECRET') || undefined;
  }

  private siteUrl(): string | undefined {
    return (
      this.config.get<string>('PUBLIC_SITE_URL')?.trim().replace(/\/+$/, '') ||
      undefined
    );
  }
}
