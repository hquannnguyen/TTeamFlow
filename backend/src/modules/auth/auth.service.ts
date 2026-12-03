import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import * as bcrypt from "bcrypt";
import * as crypto from "crypto";
import type { StringValue } from "ms";
import { PrismaService } from "../../prisma/prisma.service";
import { MailService } from "../mail/mail.service";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";
import { ResendRegisterOtpDto } from "./dto/resend-register-otp.dto";
import { VerifyRegisterOtpDto } from "./dto/verify-register-otp.dto";

const OTP_EXPIRES_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @Optional() private readonly mailService?: MailService,
  ) {}

  async register(dto: RegisterDto) {
    return this.requestRegisterOtp(dto);
  }

  async requestRegisterOtp(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const fullName = dto.fullName.trim();

    const exists = await this.prisma.user.findUnique({ where: { email } });
    if (exists) throw new ConflictException("Email đã được sử dụng");

    const now = new Date();
    const existingPending = await this.prisma.pendingRegistration.findUnique({
      where: { email },
    });

    if (existingPending) {
      const elapsedMs = now.getTime() - existingPending.lastSentAt.getTime();
      if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
        const waitSeconds = Math.ceil(
          (OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000,
        );
        throw new BadRequestException(
          `Vui lòng chờ ${waitSeconds} giây trước khi gửi lại mã xác nhận`,
        );
      }
    }

    const passwordHash = await bcrypt.hash(dto.password, 10);
    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otpCode, 10);
    const expiresAt = new Date(now.getTime() + OTP_EXPIRES_MS);

    await this.prisma.pendingRegistration.upsert({
      where: { email },
      create: {
        email,
        fullName,
        passwordHash,
        otpHash,
        expiresAt,
        attempts: 0,
        lastSentAt: now,
      },
      update: {
        fullName,
        passwordHash,
        otpHash,
        expiresAt,
        attempts: 0,
        lastSentAt: now,
      },
    });

    // Dọn các bản ghi chờ xác thực đã quá hạn hơn 24 giờ
    await this.prisma.pendingRegistration.deleteMany({
      where: {
        expiresAt: { lt: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      },
    });

    const mailResult = await this.mailService?.sendRegistrationOtp({
      recipientName: fullName,
      recipientEmail: email,
      otpCode,
      expiresInMinutes: OTP_EXPIRES_MS / 60000,
    });

    if (mailResult?.configured && !mailResult.delivered) {
      if (existingPending) {
        await this.prisma.pendingRegistration.update({
          where: { email },
          data: {
            fullName: existingPending.fullName,
            passwordHash: existingPending.passwordHash,
            otpHash: existingPending.otpHash,
            expiresAt: existingPending.expiresAt,
            attempts: existingPending.attempts,
            lastSentAt: existingPending.lastSentAt,
          },
        });
      } else {
        await this.prisma.pendingRegistration
          .delete({ where: { email } })
          .catch(() => undefined);
      }
      throw new ServiceUnavailableException(
        "Không thể gửi email xác nhận lúc này. Vui lòng thử lại sau.",
      );
    }

    return {
      message: "Mã xác nhận 6 số đã được gửi đến email của bạn",
      email,
      expiresInSeconds: OTP_EXPIRES_MS / 1000,
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    };
  }

  async verifyRegisterOtp(dto: VerifyRegisterOtpDto) {
    const email = dto.email.trim().toLowerCase();
    const otp = dto.otp.trim();

    const pending = await this.prisma.pendingRegistration.findUnique({
      where: { email },
    });

    if (!pending) {
      throw new BadRequestException(
        "Yêu cầu đăng ký không tồn tại hoặc đã hết hạn. Vui lòng đăng ký lại.",
      );
    }

    if (pending.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException(
        "Mã xác nhận đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.",
      );
    }

    if (pending.attempts >= OTP_MAX_ATTEMPTS) {
      throw new BadRequestException(
        "Bạn đã nhập sai mã quá nhiều lần. Vui lòng yêu cầu gửi lại mã mới.",
      );
    }

    const isMatch = await bcrypt.compare(otp, pending.otpHash);
    if (!isMatch) {
      const nextAttempts = pending.attempts + 1;
      await this.prisma.pendingRegistration.update({
        where: { email },
        data: { attempts: nextAttempts },
      });
      const remaining = Math.max(0, OTP_MAX_ATTEMPTS - nextAttempts);
      throw new BadRequestException(
        remaining > 0
          ? `Mã xác nhận không chính xác (còn ${remaining} lần thử)`
          : "Bạn đã nhập sai quá 5 lần. Vui lòng yêu cầu gửi lại mã mới.",
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const exists = await tx.user.findUnique({ where: { email } });
      if (exists) {
        await tx.pendingRegistration.delete({ where: { email } });
        throw new ConflictException("Email đã được sử dụng");
      }

      const user = await tx.user.create({
        data: {
          fullName: pending.fullName,
          email,
          passwordHash: pending.passwordHash,
          emailVerifiedAt: new Date(),
        },
        select: {
          id: true,
          fullName: true,
          email: true,
          systemRole: true,
          emailVerifiedAt: true,
          createdAt: true,
        },
      });

      await tx.pendingRegistration.delete({ where: { email } });
      return user;
    });
  }

  async resendRegisterOtp(dto: ResendRegisterOtpDto) {
    const email = dto.email.trim().toLowerCase();

    const exists = await this.prisma.user.findUnique({ where: { email } });
    if (exists) {
      throw new ConflictException("Email đã được sử dụng");
    }

    const pending = await this.prisma.pendingRegistration.findUnique({
      where: { email },
    });
    if (!pending) {
      throw new BadRequestException(
        "Không tìm thấy thông tin đăng ký đang chờ xác nhận. Vui lòng đăng ký lại.",
      );
    }

    const now = new Date();
    const elapsedMs = now.getTime() - pending.lastSentAt.getTime();
    if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
      const waitSeconds = Math.ceil(
        (OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000,
      );
      throw new BadRequestException(
        `Vui lòng chờ ${waitSeconds} giây trước khi gửi lại mã xác nhận`,
      );
    }

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(otpCode, 10);
    const expiresAt = new Date(now.getTime() + OTP_EXPIRES_MS);

    await this.prisma.pendingRegistration.update({
      where: { email },
      data: {
        otpHash,
        expiresAt,
        attempts: 0,
        lastSentAt: now,
      },
    });

    const mailResult = await this.mailService?.sendRegistrationOtp({
      recipientName: pending.fullName,
      recipientEmail: email,
      otpCode,
      expiresInMinutes: OTP_EXPIRES_MS / 60000,
    });

    if (mailResult?.configured && !mailResult.delivered) {
      await this.prisma.pendingRegistration.update({
        where: { email },
        data: {
          otpHash: pending.otpHash,
          expiresAt: pending.expiresAt,
          attempts: pending.attempts,
          lastSentAt: pending.lastSentAt,
        },
      });
      throw new ServiceUnavailableException(
        "Không thể gửi lại email xác nhận lúc này. Vui lòng thử lại sau.",
      );
    }

    return {
      message: "Đã gửi lại mã xác nhận mới đến email của bạn",
      email,
      expiresInSeconds: OTP_EXPIRES_MS / 1000,
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    };
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (!user) {
      throw new UnauthorizedException("Email hoặc mật khẩu không chính xác");
    }

    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException("Email hoặc mật khẩu không chính xác");
    }

    if (!user.isActive) {
      throw new ForbiddenException(
        "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
      );
    }

    const tokens = await this.issueTokens(user.id, user.email);

    await this.prisma.refreshToken.deleteMany({ where: { userId: user.id } });
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: await bcrypt.hash(tokens.refreshToken, 10),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      },
    });

    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      user: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        systemRole: user.systemRole,
        avatarUrl: user.avatarUrl,
      },
    };
  }

  async refresh(refreshToken: string) {
    let payload: { sub: string; email: string };

    try {
      payload = await this.jwt.verifyAsync(refreshToken, {
        secret: this.config.getOrThrow<string>("JWT_REFRESH_SECRET"),
      });
    } catch {
      throw new UnauthorizedException(
        "Refresh token không hợp lệ hoặc đã hết hạn",
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, isActive: true },
    });

    if (!user || !user.isActive) {
      throw new ForbiddenException(
        "Tài khoản đã bị khóa hoặc không còn tồn tại",
      );
    }

    const records = await this.prisma.refreshToken.findMany({
      where: {
        userId: payload.sub,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });

    const matched = await Promise.any(
      records.map(async (record) =>
        (await bcrypt.compare(refreshToken, record.tokenHash))
          ? record
          : Promise.reject(new Error("no match")),
      ),
    ).catch(() => null);

    if (!matched) {
      throw new UnauthorizedException("Phiên đăng nhập đã hết hạn");
    }

    const tokens = await this.issueTokens(payload.sub, payload.email);

    await this.prisma.$transaction([
      this.prisma.refreshToken.update({
        where: { id: matched.id },
        data: { revokedAt: new Date() },
      }),
      this.prisma.refreshToken.create({
        data: {
          userId: payload.sub,
          tokenHash: await bcrypt.hash(tokens.refreshToken, 10),
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      }),
    ]);

    return tokens;
  }

  async logout(userId?: string, refreshToken?: string) {
    if (userId) {
      await this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return { message: "Đăng xuất thành công" };
    }

    if (refreshToken) {
      try {
        const payload = await this.jwt.verifyAsync<{ sub: string }>(
          refreshToken,
          {
            secret: this.config.getOrThrow<string>("JWT_REFRESH_SECRET"),
          },
        );
        if (payload?.sub) {
          await this.prisma.refreshToken.updateMany({
            where: { userId: payload.sub, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
      } catch {
        // Token might already be invalid or expired; continue silently
      }
    }

    return { message: "Đăng xuất thành công" };
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new UnauthorizedException("Người dùng không tồn tại");

    const ok = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!ok) {
      throw new BadRequestException("Mật khẩu hiện tại không chính xác");
    }

    const isSame = await bcrypt.compare(dto.newPassword, user.passwordHash);
    if (isSame) {
      throw new BadRequestException(
        "Mật khẩu mới không được trùng với mật khẩu hiện tại",
      );
    }

    const newHash = await bcrypt.hash(dto.newPassword, 10);

    const now = new Date();

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          passwordHash: newHash,
          passwordChangedAt: now,
        },
      }),
      // Revoke all refresh tokens → buộc đăng nhập lại trên tất cả thiết bị
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);

    this.mailService?.enqueuePasswordChanged({
      recipientName: user.fullName,
      recipientEmail: user.email,
      changedAt: now,
    });

    return { message: "Đổi mật khẩu thành công. Vui lòng đăng nhập lại." };
  }

  private async issueTokens(userId: string, email: string) {
    const payload = { sub: userId, email };

    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow<string>("JWT_ACCESS_SECRET"),
      expiresIn: this.config.get<string>(
        "JWT_ACCESS_EXPIRES_IN",
        "15m",
      ) as StringValue,
    });

    const refreshToken = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow<string>("JWT_REFRESH_SECRET"),
      expiresIn: this.config.get<string>(
        "JWT_REFRESH_EXPIRES_IN",
        "7d",
      ) as StringValue,
    });

    return { accessToken, refreshToken };
  }
}
