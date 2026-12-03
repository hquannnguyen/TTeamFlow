import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { BrandLoader } from '../../components/ui/BrandLoader';
import { useMinimumDelay } from '../../hooks/useMinimumDelay';
import { useAuthStore } from '../../features/auth/store/auth.store';

export function ProtectedRoute() {
  const { accessToken, isBootstrapping } = useAuthStore();
  const location = useLocation();
  // Giữ màn loading thương hiệu đủ lâu để hoạt ảnh không bị chớp khi mạng nhanh
  const showLoader = useMinimumDelay(isBootstrapping);

  if (showLoader) return <BrandLoader />;

  if (accessToken) {
    return <Outlet />;
  }

  const targetPath = `${location.pathname}${location.search}${location.hash}`;
  const isRootOrAuth =
    !targetPath ||
    targetPath === '/' ||
    targetPath.startsWith('/login') ||
    targetPath.startsWith('/register');

  const loginUrl = isRootOrAuth
    ? '/login'
    : `/login?redirect=${encodeURIComponent(targetPath)}`;

  return <Navigate to={loginUrl} replace state={{ from: targetPath }} />;
}
