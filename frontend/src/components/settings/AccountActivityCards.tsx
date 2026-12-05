/**
 * Cac the bao mat trong Cai dat: thiet bi dang dang nhap (dang xuat tung thiet bi / moi thiet bi khac),
 * 8 lan dang nhap gan nhat (loc theo trang thai), 8 hoat dong gan nhat (nhan tieng Viet tu lib/activityLabels.ts).
 */

import { useCallback, useEffect, useState } from "react";
import { History, LogOut, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { authService } from "@/services/authService";
import { toastError } from "@/lib/notify";
import { cn, formatDateTime } from "@/lib/utils";
import { useAuthStore } from "@/stores/useAuthStore";
import type { ActivityLog, AuthSession, LoginHistory } from "@/types";
import { describeActivity } from "@/lib/activityLabels";

/** Thiet bi dang dang nhap (thu hoi phien), lich su dang nhap co loc trang thai, nhat ky hoat dong */
export function AccountActivityCards() {
  const [sessions, setSessions] = useState<AuthSession[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistory[]>([]);
  const [loginStatusFilter, setLoginStatusFilter] = useState<LoginHistory["status"] | "all">("all");
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [securityLoading, setSecurityLoading] = useState(false);

  // Tai ca 3 danh sach cung luc; doi bo loc trang thai -> ham moi -> useEffect tai lai
  const loadSecurity = useCallback(async () => {
    try {
      setSecurityLoading(true);
      const [sessionItems, history, activities] = await Promise.all([
        authService.sessions(),
        authService.loginHistory(1, 8, loginStatusFilter === "all" ? undefined : loginStatusFilter),
        authService.activityLogs(1, 8),
      ]);
      setSessions(sessionItems);
      setLoginHistory(history.items);
      setActivityLogs(activities.items);
    } catch (err) {
      toastError(err, "Không tải được thông tin bảo mật");
    } finally {
      setSecurityLoading(false);
    }
  }, [loginStatusFilter]);

  useEffect(() => {
    void loadSecurity();
  }, [loadSecurity]);

  const revokeSession = async (session: AuthSession) => {
    try {
      const data = await authService.revokeSession(session.id);
      toast.success("Đã đăng xuất thiết bị");
      // Vua dang xuat chinh phien dang dung -> dang xuat luon tren may nay
      if (data.revokedCurrent) {
        await useAuthStore.getState().signOut();
        return;
      }
      await loadSecurity();
    } catch (err) {
      toastError(err);
    }
  };

  // Dang xuat moi thiet bi khac, giu phien hien tai
  const revokeOthers = async () => {
    try {
      const data = await authService.revokeOtherSessions();
      toast.success(`Đã đăng xuất ${data.revokedCount} thiết bị khác`);
      await loadSecurity();
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MonitorSmartphone className="size-5" />
              Thiết bị đang đăng nhập
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={revokeOthers} disabled={securityLoading || sessions.length <= 1}>
                <LogOut className="size-4" />
                Đăng xuất thiết bị khác
              </Button>
            </div>
            {sessions.length === 0 ? (
              <p className="text-sm text-muted-foreground">Chưa có dữ liệu phiên đăng nhập.</p>
            ) : (
              <div className="space-y-2">
                {sessions.map((session) => (
                  <div key={session.id} className="rounded-lg border p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {session.deviceName || "Thiết bị"} · {session.browser || "Unknown"}
                          {session.isCurrent && (
                            <span className="ml-2 rounded-full bg-success/15 px-2 py-0.5 text-xs text-success">Hiện tại</span>
                          )}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {session.os || "Unknown OS"} · {session.ipAddress || "Không rõ IP"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Hoạt động cuối: {formatDateTime(session.lastActiveAt || session.createdAt)}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={session.isCurrent ? "outline" : "destructive"}
                        onClick={() => revokeSession(session)}
                      >
                        Đăng xuất
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="size-5" />
              Lịch sử đăng nhập
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Select
              value={loginStatusFilter}
              onValueChange={(value) => setLoginStatusFilter(value as LoginHistory["status"] | "all")}
            >
              <SelectTrigger aria-label="Lọc lịch sử đăng nhập theo trạng thái">
                <SelectValue placeholder="Lọc trạng thái" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả trạng thái</SelectItem>
                <SelectItem value="SUCCESS">Đăng nhập thành công</SelectItem>
                <SelectItem value="FAILED_PASSWORD">Sai mật khẩu</SelectItem>
                <SelectItem value="FAILED_USER">Không tìm thấy tài khoản</SelectItem>
                <SelectItem value="LOCKED">Tài khoản bị khóa</SelectItem>
                <SelectItem value="FAILED_2FA">Sai mã 2FA</SelectItem>
                <SelectItem value="OAUTH_SUCCESS">OAuth thành công</SelectItem>
                <SelectItem value="OAUTH_FAILED">OAuth thất bại</SelectItem>
                <SelectItem value="PASSKEY_SUCCESS">Passkey thành công</SelectItem>
                <SelectItem value="PASSKEY_FAILED">Passkey thất bại</SelectItem>
              </SelectContent>
            </Select>
            {loginHistory.length === 0 ? (
              <p className="text-sm text-muted-foreground">Chưa có lịch sử đăng nhập.</p>
            ) : (
              loginHistory.map((item) => (
                <div key={item.id} className="flex items-start gap-3 rounded-lg border p-3">
                  <ShieldCheck className={cn(
                    "mt-0.5 size-4",
                    item.status.includes("SUCCESS") ? "text-success" : "text-destructive"
                  )} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{item.status}</p>
                    <p className="text-xs text-muted-foreground">
                      {item.browser || "Unknown"} · {item.os || "Unknown"} · {item.ipAddress || "Không rõ IP"}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatDateTime(item.createdAt)}</p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="size-5" />
            Nhật ký hoạt động gần đây
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {activityLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có hoạt động nào được ghi nhận.</p>
          ) : (
            activityLogs.map((item) => (
              <div key={item.id} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {describeActivity(item)}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {item.ipAddress || "Không rõ IP"} · {formatDateTime(item.createdAt)}
                  </p>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
      </div>
    </>
  );
}
