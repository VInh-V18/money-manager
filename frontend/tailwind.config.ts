/**
 * Cau hinh Tailwind (Tailwind v4 nap file nay qua dong `@config` trong src/index.css).
 * Mau lay tu bien CSS (--primary, --success...) dinh nghia trong src/index.css cho ca giao dien sang va toi:
 * doi theme chi can doi class "dark" tren the <html> (useThemeStore), khong can sua class trong component.
 */

import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

const config: Config = {
  // Che do toi bat bang class "dark" (khong theo prefers-color-scheme tu dong)
  darkMode: "class",
  // Tailwind quet cac file nay de chi sinh CSS cho class thuc su dung
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        // Mau rieng cua app: thu nhap / thanh cong (xanh la) va canh bao (vang cam)
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        // Mau rieng cho thanh dieu huong ben trai
        sidebar: {
          DEFAULT: "hsl(var(--sidebar))",
          foreground: "hsl(var(--sidebar-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
        },
      },
      // Bo goc theo bien --radius (doi 1 cho, ap dung toan app)
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 4px)",
        sm: "calc(var(--radius) - 6px)",
      },
    },
  },
  // Hieu ung mo / dong cho dialog, dropdown (data-[state=open]:animate-in ...)
  plugins: [animate],
};

export default config;
