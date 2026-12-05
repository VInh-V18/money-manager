/** Giao dien sang / toi: luu lua chon trong localStorage (persist) va bat / tat class "dark" tren <html>. */

import { create } from "zustand";
import { persist } from "zustand/middleware";

type Theme = "light" | "dark";

/** Giao dien dang dung va cac ham doi giao dien */
interface ThemeState {
  theme: Theme;
  toggle: () => void;
  setTheme: (t: Theme) => void;
  applyToDocument: () => void;
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      theme: "light",
      toggle: () => {
        const next = get().theme === "light" ? "dark" : "light";
        set({ theme: next });
        get().applyToDocument();
      },
      setTheme: (t) => {
        set({ theme: t });
        get().applyToDocument();
      },
      applyToDocument: () => {
        const root = document.documentElement;
        if (get().theme === "dark") root.classList.add("dark");
        else root.classList.remove("dark");
      },
    }),
    { name: "money-manager-theme" }
  )
);
