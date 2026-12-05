import { useEffect, useState } from "react";
import { Menu, Moon, Sun, LogOut, User as UserIcon, Bell, Mic } from "lucide-react";
import { useSearchParams, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAssetUrl } from "@/lib/assets";
import { useAuthStore } from "@/stores/useAuthStore";
import { useThemeStore } from "@/stores/useThemeStore";
import { useNotificationStore } from "@/stores/useNotificationStore";
import { OfflineIndicator } from "./OfflineIndicator";
import { QuickAddDialog } from "@/components/ai/QuickAddDialog";

interface HeaderProps {
  onToggleSidebar: () => void;
}

export function Header({ onToggleSidebar }: HeaderProps) {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const avatarSrc = useAssetUrl(user?.avatarUrl);
  const signOut = useAuthStore((s) => s.signOut);
  const theme = useThemeStore((s) => s.theme);
  const toggleTheme = useThemeStore((s) => s.toggle);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [params, setParams] = useSearchParams();

  // phim tat PWA / widget app: /?quickAdd=voice -> mo ghi nhanh
  useEffect(() => {
    if (params.get("quickAdd") !== "voice") return;
    setQuickAddOpen(true);
    params.delete("quickAdd");
    setParams(params, { replace: true });
  }, [params, setParams]);
  const unreadCount = useNotificationStore((s) => s.unreadCount);
  const fetchUnreadCount = useNotificationStore((s) => s.fetchUnreadCount);
  const listenSocket = useNotificationStore((s) => s.listenSocket);

  useEffect(() => {
    fetchUnreadCount();
  }, [fetchUnreadCount]);

  useEffect(() => {
    if (!user) return;
    return listenSocket();
  }, [user, listenSocket]);

  const initials = (user?.displayName || user?.username || "?")
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handleSignOut = async () => {
    await signOut();
    navigate("/signin");
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-20 flex h-16 items-center gap-4 border-b bg-background/80 backdrop-blur px-4 lg:left-64 lg:px-6">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden"
        onClick={onToggleSidebar}
        aria-label="Mở menu"
      >
        <Menu className="size-5" />
      </Button>

      <div className="flex-1" />

      <OfflineIndicator />

      <Button variant="ghost" size="icon" onClick={() => setQuickAddOpen(true)} aria-label="Ghi nhanh bằng giọng nói hoặc hóa đơn" title="Ghi nhanh (giọng nói / hóa đơn)">
        <Mic className="size-5" />
      </Button>
      <QuickAddDialog open={quickAddOpen} onClose={() => setQuickAddOpen(false)} />

      <Button
        variant="ghost"
        size="icon"
        onClick={() => navigate("/notifications")}
        aria-label="Thông báo"
        className="relative"
      >
        <Bell className="size-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </Button>

      <Button
        variant="ghost"
        size="icon"
        onClick={toggleTheme}
        aria-label="Đổi giao diện"
      >
        {theme === "light" ? <Moon className="size-5" /> : <Sun className="size-5" />}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="relative h-9 px-2 gap-2">
            <Avatar className="size-7">
              {avatarSrc && <AvatarImage src={avatarSrc} alt={user?.displayName} />}
              <AvatarFallback className="text-xs bg-primary/10 text-primary">{initials}</AvatarFallback>
            </Avatar>
            <span className="hidden sm:inline-block max-w-[120px] truncate text-sm font-medium">
              {user?.displayName}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel>
            <div className="flex flex-col space-y-1">
              <p className="text-sm font-medium">{user?.displayName}</p>
              <p className="text-xs text-muted-foreground truncate">{user?.email}</p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => navigate("/settings")}>
            <UserIcon className="size-4 mr-2" />
            Tài khoản
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={handleSignOut} className="text-destructive focus:text-destructive">
            <LogOut className="size-4 mr-2" />
            Đăng xuất
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
