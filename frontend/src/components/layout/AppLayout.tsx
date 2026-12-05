/**
 * Khung chung cua moi trang sau khi dang nhap: menu trai (may tinh) / menu duoi (dien thoai), header,
 * banner nhac xoa tai khoan, noi dung trang (Outlet) va nut chat AI noi (an o trang /ai vi trang do da la chat).
 */

import { useOfflineSync } from "@/hooks/useOfflineSync";
import { useState } from "react";
import { Outlet, useLocation } from "react-router";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { MobileBottomNav } from "./MobileBottomNav";
import { FloatingAiChatbot } from "@/components/ai/FloatingAiChatbot";
import { DeletionBanner } from "./DeletionBanner";

export function AppLayout() {
  // Menu trai dang mo tren dien thoai (man hinh lon luon hien)
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { pathname } = useLocation();
  // Dong bo giao dich nhap luc mat mang (chay 1 lan cho toan app)
  useOfflineSync();

  return (
    <div className="min-h-screen bg-background">
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="min-w-0 overflow-x-hidden lg:pl-64">
        <Header onToggleSidebar={() => setSidebarOpen(true)} />
        <main className="mx-auto w-full min-w-0 max-w-7xl px-3 pt-20 pb-24 sm:px-4 lg:px-6 lg:pb-24">
          <DeletionBanner />
          <Outlet />
        </main>
      </div>
      <MobileBottomNav />
      {pathname !== "/ai" && <FloatingAiChatbot />}
    </div>
  );
}
