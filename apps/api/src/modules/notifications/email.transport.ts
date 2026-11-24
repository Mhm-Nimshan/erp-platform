import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import type { Env } from '../../config/env';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Abstraction over the mail provider so tests (and later other providers) can replace SMTP. */
export abstract class EmailTransport {
  abstract send(message: EmailMessage): Promise<void>;
}

/** Development default: logs instead of sending. Never logs bodies, which may contain personal data. */
@Injectable()
export class LogEmailTransport extends EmailTransport {
  private readonly logger = new Logger('Email');
  send(m: EmailMessage): Promise<void> {
    this.logger.log(`(log transport) would send "${m.subject}" to ${m.to.replace(/^(.).*(@.*)$/, '$1***$2')}`);
    return Promise.resolve();
  }
}

@Injectable()
export class SmtpEmailTransport extends EmailTransport {
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: ConfigService<Env, true>) {
    super();
    const port = config.get('SMTP_PORT', { infer: true });
    const user = config.get('SMTP_USER', { infer: true });
    this.from = config.get('SMTP_FROM', { infer: true });
    this.transporter = createTransport({
      host: config.get('SMTP_HOST', { infer: true }),
      port,
      secure: port === 465,
      requireTLS: config.get('NODE_ENV', { infer: true }) === 'production' && port !== 465,
      auth: user ? { user, pass: config.get('SMTP_PASS', { infer: true }) } : undefined,
      connectionTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  async send(m: EmailMessage): Promise<void> {
    await this.transporter.sendMail({ from: this.from, to: m.to, subject: m.subject, text: m.text, html: m.html });
  }
}

export const emailTransportProvider = {
  provide: EmailTransport,
  inject: [ConfigService],
  useFactory: (config: ConfigService<Env, true>): EmailTransport =>
    config.get('EMAIL_TRANSPORT', { infer: true }) === 'smtp' ? new SmtpEmailTransport(config) : new LogEmailTransport(),
};
