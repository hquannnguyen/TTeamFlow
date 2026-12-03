import {
  Body,
  Controller,
  Get,
  HttpCode,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Public } from "../../common/decorators/public.decorator";
import {
  RateLimit,
  RateLimitGuard,
} from "../../common/guards/rate-limit.guard";
import type { AuthUser } from "../../common/interfaces/auth-user.interface";
import { AuthService } from "./auth.service";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";
import { ResendRegisterOtpDto } from "./dto/resend-register-otp.dto";
import { VerifyRegisterOtpDto } from "./dto/verify-register-otp.dto";

const getRefreshTokenCookieOptions = () => {
  const sameSiteEnv = process.env.COOKIE_SAME_SITE?.trim().toLowerCase();
  const sameSite: "lax" | "strict" | "none" =
    sameSiteEnv === "none" || sameSiteEnv === "strict" || sameSiteEnv === "lax"
      ? sameSiteEnv
      : "lax";

  const isSecure =
    sameSite === "none"
      ? true
      : process.env.COOKIE_SECURE !== undefined
        ? process.env.COOKIE_SECURE === "true"
        : process.env.NODE_ENV === "production" &&
          (process.env.FRONTEND_ORIGIN?.startsWith("https://") ?? false);

  return {
    httpOnly: true,
    sameSite,
    secure: isSecure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/api/v1/auth",
  };
};

const getClearRefreshTokenCookieOptions = () => {
  const { maxAge: _maxAge, ...rest } = getRefreshTokenCookieOptions();
  void _maxAge;
  return rest;
};

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60 * 60 * 1000 })
  @Post("register")
  @HttpCode(200)
  register(@Body() dto: RegisterDto) {
    return this.authService.requestRegisterOtp(dto);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60 * 60 * 1000 })
  @Post("register/request-otp")
  @HttpCode(200)
  requestRegisterOtp(@Body() dto: RegisterDto) {
    return this.authService.requestRegisterOtp(dto);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 15, windowMs: 15 * 60 * 1000 })
  @Post("register/verify-otp")
  @HttpCode(201)
  verifyRegisterOtp(@Body() dto: VerifyRegisterOtpDto) {
    return this.authService.verifyRegisterOtp(dto);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 60 * 60 * 1000 })
  @Post("register/resend-otp")
  @HttpCode(200)
  resendRegisterOtp(@Body() dto: ResendRegisterOtpDto) {
    return this.authService.resendRegisterOtp(dto);
  }

  @Public()
  @UseGuards(RateLimitGuard)
  @RateLimit({ limit: 10, windowMs: 15 * 60 * 1000 })
  @Post("login")
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(dto);

    response.cookie(
      "refresh_token",
      result.refreshToken,
      getRefreshTokenCookieOptions(),
    );

    const { refreshToken: _hidden, ...publicResult } = result;
    void _hidden;
    return publicResult;
  }

  @Public()
  @Post("refresh")
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = request.cookies?.refresh_token as string | undefined;
    if (!refreshToken) throw new UnauthorizedException("Thiếu refresh token");

    const result = await this.authService.refresh(refreshToken);

    response.cookie(
      "refresh_token",
      result.refreshToken,
      getRefreshTokenCookieOptions(),
    );

    return { accessToken: result.accessToken };
  }

  @Public()
  @Post("logout")
  async logout(
    @CurrentUser() user: AuthUser | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = request.cookies?.refresh_token as string | undefined;
    const result = await this.authService.logout(user?.id, refreshToken);
    response.clearCookie("refresh_token", getClearRefreshTokenCookieOptions());
    return result;
  }

  @Patch("change-password")
  @HttpCode(200)
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.changePassword(user.id, dto);
    response.clearCookie("refresh_token", getClearRefreshTokenCookieOptions());
    return result;
  }

  @Get("me")
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
