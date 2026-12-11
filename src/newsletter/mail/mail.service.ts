import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
}

// Thrown for a failure no retry can fix (bad address, rejected content).
export class PermanentMailError extends Error {}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private transporter?: Transporter;

  constructor(private readonly config: ConfigService) {}

  // Same reasoning as MediaService's lazy S3 client: SMTP settings are optional
  // so the app must boot without them. The transport is only built on first send.
  isConfigured(): boolean {
    return Boolean(
      this.config.get<string>('SMTP_HOST') &&
      this.config.get<string>('MAIL_FROM'),
    );
  }

  async send(mail: OutgoingMail): Promise<void> {
    try {
      await this.getTransporter().sendMail({
        from: this.config.get<string>('MAIL_FROM'),
        to: mail.to,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        headers: mail.headers,
      });
    } catch (error) {
      throw this.classify(error);
    }
  }

  private getTransporter(): Transporter {
    if (this.transporter) {
      return this.transporter;
    }

    const host = this.config.get<string>('SMTP_HOST');
    // A blank SMTP_PORT reaches here as '' (ConfigService falls back to process.env).
    const port = Number(this.config.get<string>('SMTP_PORT')) || 587;
    const user = this.config.get<string>('SMTP_USER');
    const pass = this.config.get<string>('SMTP_PASS');

    this.transporter = createTransport({
      host,
      port,
      // 465 is implicit TLS; 587/25 upgrade via STARTTLS, which nodemailer
      // negotiates itself when secure is false.
      secure: this.parseSecure(port),
      ...(user && pass ? { auth: { user, pass } } : {}),
    });
    this.logger.log(`SMTP transport created for ${host}:${port}`);
    return this.transporter;
  }

  // Env values are strings; Boolean('false') would be true.
  private parseSecure(port: number): boolean {
    const value = this.config.get<string>('SMTP_SECURE')?.trim().toLowerCase();
    return value === undefined || value === ''
      ? port === 465
      : value === 'true';
  }

  // A 5xx SMTP reply is the server saying "no, and don't ask again" (unknown
  // mailbox, policy rejection). Anything else (timeouts, 4xx, connection
  // resets) is worth retrying.
  private classify(error: unknown): Error {
    const code = (error as { responseCode?: number } | undefined)?.responseCode;
    const message = error instanceof Error ? error.message : String(error);

    if (typeof code === 'number' && code >= 500 && code < 600) {
      return new PermanentMailError(message);
    }
    return error instanceof Error ? error : new Error(message);
  }
}
