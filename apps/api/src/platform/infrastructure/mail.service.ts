import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { ConfigService } from './config.service.js';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: Array<{ filename: string; content: Buffer | string; contentType?: string; cid?: string }>;
}

/** SMTP mail adapter. Locally this points at Mailpit. */
@Injectable()
export class MailService implements OnApplicationShutdown {
  private readonly transporter: Transporter;
  readonly from: string;

  constructor(config: ConfigService) {
    const user = config.get('SMTP_USER');
    const password = config.get('SMTP_PASSWORD');
    this.from = config.get('MAIL_FROM');
    this.transporter = nodemailer.createTransport({
      host: config.get('SMTP_HOST'),
      port: config.get('SMTP_PORT'),
      secure: config.get('SMTP_SECURE'),
      auth: user ? { user, pass: password ?? '' } : undefined,
      connectionTimeout: 4000,
      greetingTimeout: 4000,
      socketTimeout: 10_000,
    });
  }

  async verify(): Promise<void> {
    await this.transporter.verify();
  }

  async send(message: MailMessage): Promise<{ messageId: string }> {
    const info = await this.transporter.sendMail({ from: this.from, ...message });
    return { messageId: info.messageId };
  }

  onApplicationShutdown(): void {
    this.transporter.close();
  }
}
