/** Chon giao dien sang / toi trong Cai dat (cung store voi nut doi giao dien tren Header, luu trong localStorage). */

import { Moon, Sun } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/stores/useThemeStore";

/** Giao dien sang / toi */
export function AppearanceCard() {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Giao diện</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-2 gap-3">
          {(["light", "dark"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTheme(t)}
              className={cn(
                "flex flex-col items-center gap-2 p-4 rounded-lg border-2 transition",
                theme === t ? "border-primary bg-primary/5" : "border-border"
              )}
            >
              {t === "light" ? <Sun className="size-6" /> : <Moon className="size-6" />}
              <span className="text-sm font-medium">
                {t === "light" ? "Sáng" : "Tối"}
              </span>
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
