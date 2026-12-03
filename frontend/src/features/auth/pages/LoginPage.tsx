import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { login } from '../api/auth.api';
import { useAuthStore } from '../store/auth.store';
import { toast, getBackendErrorMessage } from '../../../components/ui/toast.store';

function getSafeRedirectPath(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/login') ||
    trimmed.startsWith('/register')
  ) {
    return null;
  }
  return trimmed;
}

// ── Validation schema ─────────────────────────────────────────────────────────
const schema = z.object({
  email: z
    .string()
    .min(1, 'Email không được để trống')
    .email('Email không hợp lệ'),
  password: z
    .string()
    .min(1, 'Mật khẩu không được để trống')
    .max(72, 'Mật khẩu tối đa 72 ký tự'),
});

type FormValues = z.infer<typeof schema>;

// ── Icons ─────────────────────────────────────────────────────────────────────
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
export function LoginForm({ onSwitch }: { onSwitch: () => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const state = location.state as {
    successMessage?: string;
    email?: string;
    from?: string;
  } | null;
  const { setAuth } = useAuthStore();
  const queryClient = useQueryClient();

  const redirectTarget =
    getSafeRedirectPath(searchParams.get('redirect')) ??
    getSafeRedirectPath(state?.from);

  const [showPwd, setShowPwd] = useState(false);
  const [serverError, setServerError] = useState('');
  const [successBanner, setSuccessBanner] = useState(state?.successMessage ?? '');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: state?.email ?? '', password: '' },
  });

  async function onSubmit(values: FormValues) {
    setServerError('');
    setSuccessBanner('');
    try {
      const result = await login(values);
      queryClient.clear();
      setAuth(result.accessToken, result.user);
      toast.success('Đăng nhập thành công!');
      navigate(redirectTarget ?? '/projects', { replace: true });
    } catch (err: unknown) {
      const msg = getBackendErrorMessage(err, 'Email hoặc mật khẩu không chính xác');
      setServerError(msg);
      toast.error(msg);
    }
  }

  return (
    <>
      <h1 className="auth-heading">Đăng nhập</h1>
      <p className="auth-sub">Chào mừng trở lại! Đăng nhập để tiếp tục với TTeamFlow</p>
      <form className="form-stack" onSubmit={handleSubmit(onSubmit)} noValidate>

        {/* Deep-link info banner */}
        {redirectTarget && !successBanner && (
          <div className="form-success-banner" role="status">
            <span>Vui lòng đăng nhập để mở trang bạn đã chọn.</span>
          </div>
        )}

        {/* Success banner (e.g. after changing password) */}
        {successBanner && (
          <div className="form-success-banner" role="status">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="u-icon-top">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>{successBanner}</span>
          </div>
        )}

        {/* Server error banner */}
        {serverError && (
          <div className="form-error-banner" role="alert">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="u-icon-top">
              <circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>
            </svg>
            {serverError}
          </div>
        )}

        {/* Email */}
        <div className="form-field">
          <label className="form-label" htmlFor="login-email">Email</label>
          <div className="input-wrapper">
            <span className="input-icon"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="m22 7-10 6L2 7"/></svg></span>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              autoFocus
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
          <label className="form-label" htmlFor="login-password">Mật khẩu</label>
          <div className="input-wrapper">
            <span className="input-icon"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>
            <input
              id="login-password"
              type={showPwd ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="••••••••"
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
          {errors.password && (
            <span className="field-error" role="alert">{errors.password.message}</span>
          )}
        </div>

        {/* Submit */}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={isSubmitting}
          id="login-submit"
        >
          {isSubmitting && <span className="btn-spinner" aria-hidden />}
          {isSubmitting ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </button>
      </form>

      <p className="auth-footer auth-footer--mobile">
        Chưa có tài khoản?{' '}
        <a href="/register" onClick={(e) => { e.preventDefault(); onSwitch(); }}>Đăng ký ngay</a>
      </p>
    </>
  );
}
