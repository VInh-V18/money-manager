/**
 * Chan cac trang can dang nhap (bao quanh nhom route chinh trong App.tsx):
 *  - dang kiem tra phien -> hien khung cho, khong nhay ve trang dang nhap
 *  - chua dang nhap -> chuyen toi /signin, nho trang dang mo de dang nhap xong quay lai
 *  - mat mang nhung con ho so da luu -> van cho vao (che do offline)
 */

import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { useAuthStore } from "@/stores/useAuthStore";
import { Skeleton } from "@/components/ui/avatar";

export function ProtectedRoute() {
  const { accessToken, user, initialized, initAuth, offline } = useAuthStore();
  const location = useLocation();

  // Lan dau vao app: khoi phuc phien bang refresh cookie (initAuth)
  useEffect(() => {
    if (!initialized) initAuth();
  }, [initialized, initAuth]);

  // Dang kiem tra phien: hien khung xuong
  if (!initialized) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="space-y-4 w-64">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    );
  }

  // offline: van vao app bang ho so da luu (giao dich moi vao hang doi dong bo)
  if ((!accessToken && !(offline && user)) || (initialized && !user)) {
    // Lưu trang hiện tại để sau login quay lại
    return <Navigate to="/signin" state={{ from: location.pathname }} replace />;
  }

  return <Outlet />;
}
