import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { useThemeStore } from "@/stores/useThemeStore";
import { initMonitoring, setMonitoringUser } from "@/lib/monitoring";
import { useAuthStore } from "@/stores/useAuthStore";

void initMonitoring();
// gan id nguoi dung (khong email/ten) vao loi gui Sentry
useAuthStore.subscribe((state, prev) => {
  if (state.user?.id !== prev.user?.id) setMonitoringUser(state.user?.id ?? null);
});

// Apply theme từ localStorage trước khi render để tránh flash
useThemeStore.getState().applyToDocument();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
