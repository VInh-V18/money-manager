/** The "Ho so" trong Cai dat: anh dai dien (toi da 5MB), ho ten, so dien thoai, gioi thieu. */

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage, Separator } from "@/components/ui/avatar";
import { authService } from "@/services/authService";
import { useAssetUrl } from "@/lib/assets";
import { toastError } from "@/lib/notify";
import { useAuthStore } from "@/stores/useAuthStore";
import type { User } from "@/types";

const profileSchema = z.object({
  displayName: z.string().min(1),
  bio: z.string().optional(),
  phone: z.string().optional(),
});
type ProfileForm = z.infer<typeof profileSchema>;

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

/** Ho so: anh dai dien + ten / SDT / gioi thieu */
export function ProfileCard({ user }: { user: User }) {
  const setUser = useAuthStore((s) => s.setUser);
  const avatarSrc = useAssetUrl(user.avatarUrl);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const profileForm = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema),
    defaultValues: { displayName: "", bio: "", phone: "" },
  });

  // Dien form tu ho so hien tai (va khi ho so doi o noi khac)
  useEffect(() => {
    profileForm.reset({
      displayName: user.displayName,
      bio: user.bio || "",
      phone: user.phone || "",
    });
  }, [user, profileForm]);

  const saveProfile = async (data: ProfileForm) => {
    try {
      const updated = await authService.updateProfile(data);
      setUser(updated);
      toast.success("Đã cập nhật hồ sơ");
    } catch (err) {
      toastError(err);
    }
  };

  // Tai anh dai dien len ngay khi chon file; kiem tra dung luong truoc de khong gui file qua lon
  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_AVATAR_BYTES) {
      toast.error("Ảnh tối đa 5MB");
      return;
    }
    setUploading(true);
    try {
      const { avatarUrl } = await authService.uploadAvatar(file);
      setUser({ ...user, avatarUrl });
      toast.success("Đã cập nhật ảnh đại diện");
    } catch (err) {
      toastError(err);
    } finally {
      setUploading(false);
      // Xoa gia tri o chon file: chon lai cung anh van kich hoat onChange
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  // Chu cai dau cua ten khi chua co anh
  const initials = (user.displayName || user.username)
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hồ sơ</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-4">
          <div className="relative">
            <Avatar className="size-20">
              {avatarSrc && <AvatarImage src={avatarSrc} alt={user.displayName} />}
              <AvatarFallback className="text-xl bg-primary/10 text-primary">{initials}</AvatarFallback>
            </Avatar>
            <Button
              size="icon-sm"
              variant="outline"
              className="absolute -right-2 -bottom-2 size-8 rounded-full"
              aria-label="Đổi ảnh đại diện"
              onClick={() => fileInputRef.current?.click()}
              loading={uploading}
            >
              <Camera className="size-4" />
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleAvatarChange}
            />
          </div>
          <div>
            <p className="font-semibold">{user.displayName}</p>
            <p className="text-sm text-muted-foreground">@{user.username}</p>
            <p className="text-sm text-muted-foreground">{user.email}</p>
          </div>
        </div>

        <Separator />

        <form onSubmit={profileForm.handleSubmit(saveProfile)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="profile-name">Họ tên</Label>
            <Input id="profile-name" autoComplete="name" {...profileForm.register("displayName")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-phone">Số điện thoại</Label>
            <Input id="profile-phone" type="tel" autoComplete="tel" {...profileForm.register("phone")} placeholder="0901234567" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="profile-bio">Bio</Label>
            <Textarea id="profile-bio" {...profileForm.register("bio")} rows={3} placeholder="Giới thiệu bản thân..." />
          </div>
          <Button type="submit" loading={profileForm.formState.isSubmitting}>
            Lưu hồ sơ
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
