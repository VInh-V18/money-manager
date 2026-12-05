/** Trang Cai dat (/settings). */

import { PageHeader } from "@/components/common/PageHeader";
import { AccountActivityCards } from "@/components/settings/AccountActivityCards";
import { AiMemoryCard } from "@/components/settings/AiMemoryCard";
import { AppearanceCard } from "@/components/settings/AppearanceCard";
import { BankSyncCard } from "@/components/settings/BankSyncCard";
import { BaseCurrencyCard } from "@/components/settings/BaseCurrencyCard";
import { ChangePasswordCard } from "@/components/settings/ChangePasswordCard";
import { NotificationSettingsCard } from "@/components/settings/NotificationSettingsCard";
import { PrivacyCard } from "@/components/settings/PrivacyCard";
import { ProfileCard } from "@/components/settings/ProfileCard";
import { ReceivingAccountsCard } from "@/components/settings/ReceivingAccountsCard";
import { SecurityCard } from "@/components/settings/SecurityCard";
import { TelegramCard } from "@/components/settings/TelegramCard";
import { useAuthStore } from "@/stores/useAuthStore";

/**
 * Trang cai dat: chi bo cuc. Moi the tu tai / luu du lieu cua minh trong components/settings/.
 * Them muc cai dat moi = them 1 the moi vao day.
 */
export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  // ProtectedRoute dam bao da dang nhap; phong khi ho so chua tai xong
  if (!user) return null;

  return (
    <div>
      <PageHeader title="Cài đặt" description="Quản lý hồ sơ và tuỳ chỉnh giao diện" />

      <div className="grid gap-6 lg:grid-cols-2">
        <ProfileCard user={user} />

        <div className="space-y-6">
          <BaseCurrencyCard />
          <AppearanceCard />
          <ChangePasswordCard />
        </div>
      </div>

      <NotificationSettingsCard className="mt-6" />

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <BankSyncCard />
        <ReceivingAccountsCard />
        <TelegramCard />
        <PrivacyCard />
      </div>

      <div className="mt-6">
        <AiMemoryCard />
      </div>

      <div className="mt-6">
        <SecurityCard />
      </div>

      <AccountActivityCards />
    </div>
  );
}
