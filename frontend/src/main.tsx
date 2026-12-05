/**
 * Diem khoi dong frontend: bat giam sat loi, dong bo nguoi dung / tien te chinh vao cac tien ich, ap giao dien
 * sang / toi roi render <App />.
 */

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { useThemeStore } from "@/stores/useThemeStore";
import { initMonitoring, setMonitoringUser } from "@/lib/monitoring";
import { useAuthStore } from "@/stores/useAuthStore";
import { setDefaultCurrency } from "@/lib/utils";

void initMonitoring();
// gan id nguoi dung (khong email/ten) vao loi gui Sentry
useAuthStore.subscribe((state, prev) => {
  if (state.user?.id !== prev.user?.id) setMonitoringUser(state.user?.id ?? null);
  // so tong / bao cao hien thi theo tien te chinh cua nguoi dung
  if (state.user?.baseCurrency !== prev.user?.baseCurrency) setDefaultCurrency(state.user?.baseCurrency);
});

// Apply theme từ localStorage trước khi render để tránh flash
useThemeStore.getState().applyToDocument();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
