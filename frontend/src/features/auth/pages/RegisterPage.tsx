import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import {
  requestRegisterOtp,
  resendRegisterOtp,
  verifyRegisterOtp,
} from '../api/auth.api';
import { toast, getBackendErrorMessage } from '../../../components/ui/toast.store';

// ── Password policy (mirrors backend RegisterDto exactly) ─────────────────────
const passwordPolicy = z
  .string()
  .min(8, 'Tối thiểu 8 ký tự')
  .max(72, 'Tối đa 72 ký tự')
  .regex(/[a-z]/, 'Phải có ít nhất 1 chữ thường')
  .regex(/[A-Z]/, 'Phải có ít nhất 1 chữ hoa')
  .regex(/\d/, 'Phải có ít nhất 1 chữ số')
  .regex(/[^A-Za-z0-9]/, 'Phải có ít nhất 1 ký tự đặc biệt');

const schema = z
  .object({
    fullName: z
      .string()
      .min(2, 'Họ tên tối thiểu 2 ký tự')
      .max(100, 'Họ tên tối đa 100 ký tự'),
    email: z
      .string()
      .min(1, 'Email không được để trống')
      .email('Email không hợp lệ'),
    password: passwordPolicy,
    confirmPassword: z.string().min(1, 'Vui lòng xác nhận mật khẩu'),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Mật khẩu xác nhận không khớp',
    path: ['confirmPassword'],
  });

type FormValues = z.infer<typeof schema>;

// ── Password strength calculation ─────────────────────────────────────────────
function calcStrength(pwd: string): number {
  if (!pwd) return -1;
  let score = 0;
  if (pwd.length >= 8) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/\d/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  return score - 1; // 0-3
}

const STRENGTH_LABELS = ['Quá yếu', 'Trung bình', 'Khá tốt', 'Mạnh'];

// ── Eye icon ──────────────────────────────────────────────────────────────────
function EyeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/>
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/>
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/>
      <line x1="2" x2="22" y1="2" y2="22"/>
    </svg>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────
export function RegisterForm({ onSwitch }: { onSwitch: () => void }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [showPwd, setShowPwd] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [serverError, setServerError] = useState('');

  // Step 2 (OTP verification before creating account)
  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [pendingEmail, setPendingEmail] = useState('');
  const [otpValue, setOtpValue] = useState('');
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [expirySeconds, setExpirySeconds] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '' },
  });

  const passwordValue = watch('password');
  const strength = calcStrength(passwordValue ?? '');

  useEffect(() => {
    if (step !== 'otp') return;
    const timer = window.setInterval(() => {
      setExpirySeconds((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [step]);

  function formatCountdown(totalSeconds: number) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  async function onSubmit(values: FormValues) {
    setServerError('');
    try {
      const res = await requestRegisterOtp({
        fullName: values.fullName,
        email: values.email,
        password: values.password,
      });
      setPendingEmail(res.email || values.email.trim().toLowerCase());
      setOtpValue('');
      setExpirySeconds(res.expiresInSeconds || 600);
      setResendCooldown(res.resendCooldownSeconds || 60);
      setStep('otp');
      toast.success(res.message || 'Mã xác nhận đã được gửi đến email của bạn');
    } catch (err: unknown) {
      const msg = getBackendErrorMessage(err, 'Đã xảy ra lỗi. Vui lòng thử lại.');
      setServerError(msg);
      toast.error(msg);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    const cleanedOtp = otpValue.replace(/\D/g, '').slice(0, 6);
    if (cleanedOtp.length !== 6) {
      setServerError('Vui lòng nhập đủ 6 chữ số mã xác nhận');
      return;
    }

    setServerError('');
    setOtpSubmitting(true);
    try {
      await verifyRegisterOtp({ email: pendingEmail, otp: cleanedOtp });
      toast.success('Xác thực thành công! Tài khoản đã được tạo, vui lòng đăng nhập.');
      const redirectParam = searchParams.get('redirect');
      const loginPath = redirectParam
        ? `/login?redirect=${encodeURIComponent(redirectParam)}`
        : '/login';
      navigate(loginPath, {
        replace: true,
        state: {
          registered: true,
          email: pendingEmail,
          successMessage: 'Đăng ký và xác thực email thành công! Vui lòng đăng nhập.',
        },
      });
    } catch (err: unknown) {
      const msg = getBackendErrorMessage(err, 'Mã xác nhận không hợp lệ');
      setServerError(msg);
      toast.error(msg);
    } finally {
      setOtpSubmitting(false);
    }
  }

  async function handleResendOtp() {
    if (resendCooldown > 0 || resending || !pendingEmail) return;
    setServerError('');
    setResending(true);
    try {
      const res = await resendRegisterOtp(pendingEmail);
      setExpirySeconds(res.expiresInSeconds || 600);
      setResendCooldown(res.resendCooldownSeconds || 60);
      setOtpValue('');
      toast.success(res.message || 'Đã gửi lại mã xác nhận mới');
    } catch (err: unknown) {
      const msg = getBackendErrorMessage(err, 'Không thể gửi lại mã xác nhận');
      setServerError(msg);
      toast.error(msg);
    } finally {
      setResending(false);
    }
  }

  if (step === 'otp') {
    return (
      <>
        <h1 className="auth-heading">Xác nhận Email</h1>
        <p className="auth-sub">
          Nhập mã xác nhận 6 chữ số đã gửi tới <strong>{pendingEmail}</strong> để hoàn tất tạo tài khoản.
        </p>

        <form className="form-stack" onSubmit={handleVerifyOtp} noValidate>
          {serverError && (
            <div className="form-error-banner" role="alert">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="u-icon-top">
                <circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>
              </svg>
              {serverError}
            </div>
          )}

          <div className="form-field">
            <label className="form-label" htmlFor="reg-otp">Mã xác nhận (6 chữ số)</label>
            <input
              id="reg-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              maxLength={6}
              placeholder="••••••"
              className="form-input"
              style={{
                textAlign: 'center',
                fontSize: '22px',
                fontWeight: 700,
                letterSpacing: '0.45em',
                paddingLeft: '14px',
              }}
              value={otpValue}
              onChange={(e) => setOtpValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--gray-500)', marginTop: 6 }}>
              <span>
                {expirySeconds > 0
                  ? `Mã hết hạn sau ${formatCountdown(expirySeconds)}`
                  : 'Mã đã hết hạn, vui lòng gửi lại mã mới'}
              </span>
              <button
                type="button"
                onClick={handleResendOtp}
                disabled={resendCooldown > 0 || resending}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: resendCooldown > 0 || resending ? 'not-allowed' : 'pointer',
                  color: resendCooldown > 0 ? 'var(--gray-400)' : 'var(--indigo-600)',
                  fontWeight: 600,
                  fontSize: '12px',
                }}
              >
                {resending
                  ? 'Đang gửi…'
                  : resendCooldown > 0
                    ? `Gửi lại (${resendCooldown}s)`
                    : 'Gửi lại mã'}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={otpSubmitting || otpValue.length !== 6}
            id="register-verify-otp-submit"
          >
            {otpSubmitting && <span className="btn-spinner" aria-hidden />}
            {otpSubmitting ? 'Đang xác nhận…' : 'Xác nhận & Tạo tài khoản'}
          </button>

          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              setStep('form');
              setServerError('');
            }}
            disabled={otpSubmitting}
          >
            ← Quay lại sửa thông tin / đổi email
          </button>
        </form>
      </>
    );
  }

  return (
    <>
      <h1 className="auth-heading">Tạo tài khoản</h1>
      <p className="auth-sub">Tham gia TTeamFlow để quản lý dự án hiệu quả</p>
      <form className="form-stack" onSubmit={handleSubmit(onSubmit)} noValidate>

        {/* Server error */}
        {serverError && (
          <div className="form-error-banner" role="alert">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="u-icon-top">
              <circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>
            </svg>
            {serverError}
          </div>
        )}

        {/* Full name */}
        <div className="form-field">
          <label className="form-label" htmlFor="reg-name">Họ và tên</label>
          <div className="input-wrapper">
            <span className="input-icon"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg></span>
            <input
              id="reg-name"
              type="text"
              autoComplete="name"
              placeholder="Nguyễn Văn A"
              className={`form-input has-icon${errors.fullName ? ' error' : ''}`}
              {...register('fullName')}
            />
          </div>
          {errors.fullName && (
            <span className="field-error" role="alert">{errors.fullName.message}</span>
          )}
        </div>

        {/* Email */}
        <div className="form-field">
          <label className="form-label" htmlFor="reg-email">Email</label>
          <div className="input-wrapper">
            <span className="input-icon"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="m22 7-10 6L2 7"/></svg></span>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              className={`form-input has-icon${errors.email ? ' error' : ''}`}
              {...register('email')}
            />
          </div>
          {errors.email && (
            <span className="field-error" role="alert">{errors.email.message}</span>
          )}
        </div>

        {/* Password */}
        <div className="form-field">
          <label className="form-label" htmlFor="reg-password">Mật khẩu</label>
          <div className="input-wrapper">
            <span className="input-icon"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>
            <input
              id="reg-password"
              type={showPwd ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Tối thiểu 8 ký tự"
              className={`form-input has-icon has-suffix${errors.password ? ' error' : ''}`}
              {...register('password')}
            />
            <button
              type="button"
              className="input-suffix"
              aria-label={showPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              onClick={() => setShowPwd((v) => !v)}
              tabIndex={-1}
            >
              {showPwd ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>

          {/* Error first — immediately below input */}
          {errors.password && (
            <span className="field-error" role="alert">{errors.password.message}</span>
          )}

          {/* Strength meter — below error */}
          {passwordValue && strength >= 0 && (
            <div className="strength-meter">
              <div className="strength-bars">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={`strength-bar${i <= strength ? ` active-${strength}` : ''}`}
                  />
                ))}
              </div>
              <span className={`strength-label s${strength}`}>
                {STRENGTH_LABELS[strength]}
              </span>
            </div>
          )}
        </div>

        {/* Confirm password */}
        <div className="form-field">
          <label className="form-label" htmlFor="reg-confirm">Xác nhận mật khẩu</label>
          <div className="input-wrapper">
            <span className="input-icon"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>
            <input
              id="reg-confirm"
              type={showConfirm ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Nhập lại mật khẩu"
              className={`form-input has-icon has-suffix${errors.confirmPassword ? ' error' : ''}`}
              {...register('confirmPassword')}
            />
            <button
              type="button"
              className="input-suffix"
              aria-label={showConfirm ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              onClick={() => setShowConfirm((v) => !v)}
              tabIndex={-1}
            >
              {showConfirm ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>
          {errors.confirmPassword && (
            <span className="field-error" role="alert">{errors.confirmPassword.message}</span>
          )}
        </div>

        {/* Submit */}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={isSubmitting}
          id="register-submit"
        >
          {isSubmitting && <span className="btn-spinner" aria-hidden />}
          {isSubmitting ? 'Đang gửi mã xác nhận…' : 'Tiếp tục'}
        </button>
      </form>

      <p className="auth-footer auth-footer--mobile">
        Đã có tài khoản?{' '}
        <a href="/login" onClick={(e) => { e.preventDefault(); onSwitch(); }}>Đăng nhập</a>
      </p>
    </>
  );
}
