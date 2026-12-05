/**
 * The "Cai dat thong bao" trong Cai dat: kenh (trong app, email), nhac nhap giao dich hang ngay, thong bao day
 * (PushSettings), bao cao email dinh ky (ReportEmailSettings) va bat / tat tung loai thong bao.
 * Moi thay doi luu ngay (khong co nut Luu).
 */

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { PushSettings } from "@/components/settings/PushSettings";
import { ReportEmailSettings } from "@/components/settings/ReportEmailSettings";
import { notificationService } from "@/services/moduleServices";
import { toastError } from "@/lib/notify";
import type { NotificationPreference, NotificationType } from "@/types";

/** Nhan tieng Viet cua tung loai thong bao (bat / tat rieng o cuoi the) */
const notificationLabels: Record<NotificationType, string> = {
  budget_warning: "Cảnh báo gần vượt ngân sách",
  budget_exceeded: "Vượt ngân sách",
  low_balance: "Số dư ví thấp",
  fixed_expense_due: "Chi cố định đến hạn",
  fixed_expense_generated: "Chi cố định đã tạo",
  abnormal_spending: "Chi tiêu bất thường",
  goal_progress: "Tiến độ mục tiêu",
  debt_due: "Nợ đến hạn",
  remind_log: "Nhắc nhập giao dịch",
  system: "Thông báo hệ thống",
  bank_transaction: "Biến động số dư ngân hàng",
};

/** Kenh thong bao (app, email, day, bao cao email), nhac nhap giao dich, bat/tat tung loai */
export function NotificationSettingsCard({ className }: { className?: string }) {
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreference | null>(null);
  const [notificationSaving, setNotificationSaving] = useState(false);

  useEffect(() => {
    notificationService
      .preferences()
      .then(setNotificationPrefs)
      .catch((err) => toastError(err, "Không tải được cài đặt thông báo"));
  }, []);

  // Doi giao dien truoc roi moi luu; API loi thi tra ve gia tri cu
  const updateNotificationPrefs = async (patch: Partial<NotificationPreference>) => {
    if (!notificationPrefs) return;
    const next = {
      ...notificationPrefs,
      ...patch,
      // Gop rieng typePreferences: doi 1 loai khong lam mat cac loai khac
      typePreferences: {
        ...notificationPrefs.typePreferences,
        ...(patch.typePreferences || {}),
      },
    };
    setNotificationPrefs(next);
    setNotificationSaving(true);
    try {
      const saved = await notificationService.updatePreferences({
        inAppEnabled: next.inAppEnabled,
        emailEnabled: next.emailEnabled,
        remindLogEnabled: next.remindLogEnabled,
        remindLogTime: next.remindLogTime,
        typePreferences: next.typePreferences,
        reportEmailFrequency: next.reportEmailFrequency,
        pushEnabled: next.pushEnabled,
      });
      setNotificationPrefs(saved);
      toast.success("Đã cập nhật cài đặt thông báo");
    } catch (err) {
      setNotificationPrefs(notificationPrefs);
      toastError(err, "Không lưu được cài đặt thông báo");
    } finally {
      setNotificationSaving(false);
    }
  };

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Bell className="size-5" />
          Cài đặt thông báo
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {!notificationPrefs ? (
          <p className="text-sm text-muted-foreground">Đang tải cài đặt thông báo...</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <span>
                  <span className="block text-sm font-medium">Thông báo trong app</span>
                  <span className="text-xs text-muted-foreground">Hiển thị tại trang Thông báo</span>
                </span>
                <input
                  type="checkbox"
                  className="size-4"
                  checked={notificationPrefs.inAppEnabled}
                  disabled={notificationSaving}
                  onChange={(event) => updateNotificationPrefs({ inAppEnabled: event.target.checked })}
                />
              </label>
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <span>
                  <span className="block text-sm font-medium">Gửi qua email</span>
                  <span className="text-xs text-muted-foreground">Dùng SMTP đã cấu hình trên backend</span>
                </span>
                <input
                  type="checkbox"
                  className="size-4"
                  checked={notificationPrefs.emailEnabled}
                  disabled={notificationSaving}
                  onChange={(event) => updateNotificationPrefs({ emailEnabled: event.target.checked })}
                />
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <label className="flex items-center justify-between gap-3 rounded-lg border p-3">
                <span>
                  <span className="block text-sm font-medium">Nhắc nhập giao dịch mỗi ngày</span>
                  <span className="text-xs text-muted-foreground">Chỉ nhắc nếu hôm đó chưa có giao dịch nào</span>
                </span>
                <input
                  type="checkbox"
                  className="size-4"
                  checked={notificationPrefs.remindLogEnabled}
                  disabled={notificationSaving}
                  onChange={(event) => updateNotificationPrefs({ remindLogEnabled: event.target.checked })}
                />
              </label>
              <div className="space-y-2 rounded-lg border p-3">
                <Label htmlFor="remind-time">Giờ nhắc</Label>
                <Input
                  id="remind-time"
                  type="time"
                  value={notificationPrefs.remindLogTime || "20:00"}
                  disabled={notificationSaving || !notificationPrefs.remindLogEnabled}
                  onChange={(event) => updateNotificationPrefs({ remindLogTime: event.target.value })}
                />
              </div>
            </div>

            <PushSettings
              accountEnabled={notificationPrefs.pushEnabled !== false}
              disabled={notificationSaving}
              onAccountChange={(pushEnabled) => updateNotificationPrefs({ pushEnabled })}
            />

            <ReportEmailSettings
              value={notificationPrefs.reportEmailFrequency || "off"}
              disabled={notificationSaving}
              onChange={(reportEmailFrequency) => updateNotificationPrefs({ reportEmailFrequency })}
            />

            <div className="grid gap-2 sm:grid-cols-2">
              {(Object.keys(notificationLabels) as NotificationType[]).map((type) => (
                <label key={type} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2">
                  <span className="text-sm">{notificationLabels[type]}</span>
                  <input
                    type="checkbox"
                    className="size-4"
                    // Chua co gia tri = dang bat
                    checked={notificationPrefs.typePreferences[type] !== false}
                    disabled={notificationSaving}
                    onChange={(event) =>
                      updateNotificationPrefs({
                        typePreferences: {
                          ...notificationPrefs.typePreferences,
                          [type]: event.target.checked,
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
