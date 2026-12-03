import { authHttp, http } from '../../../api/http';
import type { AuthUser } from '../store/auth.store';

// ── Payloads ──────────────────────────────────────────────────────────────────

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  fullName: string;
  email: string;
  password: string;
}

export interface RequestOtpResponse {
  message: string;
  email: string;
  expiresInSeconds: number;
  resendCooldownSeconds: number;
}

export interface VerifyRegisterOtpPayload {
  email: string;
  otp: string;
}

// ── Responses ─────────────────────────────────────────────────────────────────

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
}

// ── API functions ─────────────────────────────────────────────────────────────

/** POST /auth/login — returns accessToken + user (no passwordHash) */
export async function login(payload: LoginPayload): Promise<AuthResponse> {
  const res = await authHttp.post<{ success: true; data: AuthResponse }>(
    '/auth/login',
    payload,
  );
  return res.data.data;
}

/** POST /auth/register/request-otp — sends 6-digit OTP before creating user */
export async function requestRegisterOtp(
  payload: RegisterPayload,
): Promise<RequestOtpResponse> {
  const res = await authHttp.post<{
    success: true;
    data: RequestOtpResponse;
  }>('/auth/register/request-otp', payload);
  return res.data.data;
}

/** POST /auth/register/verify-otp — verifies OTP and creates user */
export async function verifyRegisterOtp(
  payload: VerifyRegisterOtpPayload,
): Promise<AuthUser> {
  const res = await authHttp.post<{
    success: true;
    data: AuthUser & { createdAt?: string };
  }>('/auth/register/verify-otp', payload);

  const { id, fullName, email, systemRole } = res.data.data;
  return { id, fullName, email, systemRole };
}

/** POST /auth/register/resend-otp — resends OTP for pending registration */
export async function resendRegisterOtp(
  email: string,
): Promise<RequestOtpResponse> {
  const res = await authHttp.post<{
    success: true;
    data: RequestOtpResponse;
  }>('/auth/register/resend-otp', { email });
  return res.data.data;
}

/** Backward-compatible alias */
export const register = requestRegisterOtp;

/** GET /auth/me — returns current user from access token */
export async function getMe(): Promise<AuthUser> {
  const res = await http.get<{ success: true; data: AuthUser }>('/auth/me');
  return res.data.data;
}

/** POST /auth/logout — revokes refresh token server-side */
export async function logout(): Promise<void> {
  await authHttp.post('/auth/logout');
}
