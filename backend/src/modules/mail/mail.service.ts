import { Injectable, Logger, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import type {
  DynamicNotificationMailContext,
  MailMessage,
  PasswordChangedMailContext,
  RegistrationOtpMailContext,
} from "./interfaces/mail-template.interface";
import {
  buildDynamicNotificationEmail,
  buildPasswordChangedEmail,
  buildRegistrationOtpEmail,
} from "./templates/dynamic-email.template";

export interface RegistrationOtpSendResult {
  delivered: boolean;
  configured: boolean;
}

@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;
  private brevoApiKey: string | null = null;
  private isConfigured = false;
  private devLogEnabled = true;
  private fromAddress = "TTeamFlow <no-reply@tteamflow.local>";
  private appUrl = "http://localhost:5173";

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const host =
      this.config.get<string>("MAIL_HOST")?.trim() || "smtp-relay.brevo.com";
    const port = Number(this.config.get<string>("MAIL_PORT") || 587);
    const secureEnv = this.config.get<string>("MAIL_SECURE");
    const secure =
      secureEnv !== undefined ? secureEnv === "true" : port === 465;

    const user = this.config.get<string>("MAIL_USER")?.trim();
    const pass = (
      this.config.get<string>("MAIL_PASSWORD") ||
      this.config.get<string>("MAIL_PASS") ||
      this.config.get<string>("BREVO_SMTP_KEY")
    )?.trim();
    const apiKeyEnv = this.config.get<string>("BREVO_API_KEY")?.trim();
    const inferredApiKey =
      apiKeyEnv || (pass && pass.startsWith("xkeysib-") ? pass : undefined);

    const configuredFrom = this.config.get<string>("MAIL_FROM")?.trim();
    this.fromAddress =
      configuredFrom ||
      (user && !user.endsWith("@smtp-brevo.com")
        ? `TTeamFlow <${user}>`
        : "TTeamFlow <no-reply@tteamflow.local>");

    this.appUrl =
      this.config.get<string>("APP_URL")?.trim() ||
      this.config.get<string>("FRONTEND_ORIGIN")?.trim() ||
      "http://localhost:5173";

    const devLogFlag = this.config.get<string>("MAIL_DEV_LOG");
    this.devLogEnabled =
      devLogFlag !== undefined
        ? devLogFlag === "true"
        : process.env.NODE_ENV !== "production";

    const mailEnabledFlag = this.config.get<string>("MAIL_ENABLED");
    const mailEnabled = mailEnabledFlag !== "false";

    if (mailEnabled && inferredApiKey) {
      if (!configuredFrom || this.fromAddress.includes(".local")) {
        this.logger.warn(
          "Brevo API yêu cầu MAIL_FROM phải là email Sender đã xác minh trên Brevo.",
        );
      }
      this.brevoApiKey = inferredApiKey;
      this.isConfigured = true;
      this.logger.log(
        `Brevo HTTPS Mailer sẵn sàng (api.brevo.com, from=${this.fromAddress})`,
      );
    } else if (mailEnabled && user && pass) {
      if (!configuredFrom || this.fromAddress.includes(".local")) {
        this.logger.warn(
          "Brevo SMTP yêu cầu MAIL_FROM phải là email Sender đã xác minh trên Brevo.",
        );
      }
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 12000,
      });
      this.isConfigured = true;
      this.logger.log(`SMTP Mailer sẵn sàng (${host}:${port}, user=${user})`);
    } else {
      this.logger.warn(
        "Chưa cấu hình đầy đủ BREVO_API_KEY hoặc MAIL_USER / MAIL_PASSWORD — chuyển sang chế độ log dev (MAIL_DEV_LOG).",
      );
    }
  }

  getAppUrl(): string {
    return this.appUrl;
  }

  isConfiguredForSending(): boolean {
    return this.isConfigured;
  }

  private parseSender(address: string): { name?: string; email: string } {
    const match = /^(.+?)\s*<([^<>]+)>$/.exec(address.trim());
    if (match) {
      const name = match[1].trim().replace(/^["']|["']$/g, "");
      const email = match[2].trim();
      return name ? { name, email } : { email };
    }
    return { email: address.trim() };
  }

  private async sendViaBrevoApi(message: MailMessage): Promise<boolean> {
    if (!this.brevoApiKey) return false;
    const sender = this.parseSender(this.fromAddress);
    const maxRetries = 2;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
            "api-key": this.brevoApiKey,
          },
          body: JSON.stringify({
            sender,
            to: [{ email: message.to }],
            subject: message.subject,
            htmlContent: message.html,
            textContent: message.text,
          }),
          signal: AbortSignal.timeout(10000),
        });

        if (res.ok) {
          return true;
        }

        const detail = await res.text().catch(() => "");
        const retryable = res.status === 429 || res.status >= 500;
        if (!retryable || attempt === maxRetries) {
          this.logger.error(
            `Brevo API gửi email thất bại tới ${message.to} (${message.subject}) [HTTP ${res.status}]: ${detail}`,
          );
          return false;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt === maxRetries) {
          this.logger.error(
            `Brevo API gửi email thất bại tới ${message.to} (${message.subject}): ${msg}`,
          );
          return false;
        }
      }

      await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
    }
    return false;
  }

  async sendMail(message: MailMessage): Promise<boolean> {
    if (!this.isConfigured) {
      if (this.devLogEnabled) {
        this.logger.log(
          `[DEV-MAIL] To: ${message.to} | Subject: ${message.subject}\n${message.text}`,
        );
      }
      return false;
    }

    if (this.brevoApiKey) {
      return this.sendViaBrevoApi(message);
    }

    if (!this.transporter) {
      return false;
    }

    const maxRetries = 2;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        await this.transporter.sendMail({
          from: this.fromAddress,
          to: message.to,
          subject: message.subject,
          html: message.html,
          text: message.text,
        });
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (attempt === maxRetries) {
          this.logger.error(
            `Gửi email thất bại tới ${message.to} (${message.subject}): ${msg}`,
          );
          return false;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, 400 * (attempt + 1)),
        );
      }
    }
    return false;
  }

  /** Gửi email bất đồng bộ không chặn luồng HTTP chính */
  enqueueMail(message: MailMessage): void {
    void this.sendMail(message).catch((err) => {
      this.logger.error(
        `Lỗi nền khi gửi email tới ${message.to}: ${err instanceof Error ? err.message : String(err)}`,
      );
    });
  }

  async sendRegistrationOtp(
    ctx: RegistrationOtpMailContext,
  ): Promise<RegistrationOtpSendResult> {
    const mail = buildRegistrationOtpEmail(ctx, this.appUrl);
    const delivered = await this.sendMail(mail);
    return { delivered, configured: this.isConfigured };
  }

  enqueuePasswordChanged(ctx: PasswordChangedMailContext): void {
    const mail = buildPasswordChangedEmail(ctx, this.appUrl);
    this.enqueueMail(mail);
  }

  enqueueNotification(ctx: DynamicNotificationMailContext): void {
    if (!ctx.recipientEmail) return;
    const mail = buildDynamicNotificationEmail(ctx, this.appUrl);
    this.enqueueMail(mail);
  }
}
