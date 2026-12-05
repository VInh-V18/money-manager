/**
 * The doi mat khau trong Cai dat. Doi xong backend thu hoi moi phien dang nhap (ke ca phien nay)
 * -> app dang xuat ngay va nhac dang nhap lai bang mat khau moi.
 */

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { authService } from "@/services/authService";
import { toastError } from "@/lib/notify";
import { useAuthStore } from "@/stores/useAuthStore";

/** Kiem tra truoc khi gui. Yeu cau chu hoa / thuong / so / ky tu dac biet chi co o day; backend chi bat 8-100 ky tu */
const passwordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z
    .string()
    .min(8, "Mật khẩu mới tối thiểu 8 ký tự")
    .regex(/[a-z]/, "Cần có chữ thường")
    .regex(/[A-Z]/, "Cần có chữ hoa")
    .regex(/\d/, "Cần có số")
    .regex(/[^A-Za-z0-9]/, "Cần có ký tự đặc biệt"),
});
type PasswordForm = z.infer<typeof passwordSchema>;

/** Doi mat khau (backend thu hoi moi phien -> dang nhap lai) */
export function ChangePasswordCard() {
  const passwordForm = useForm<PasswordForm>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { currentPassword: "", newPassword: "" },
  });

  const changePassword = async (data: PasswordForm) => {
    try {
      await authService.changePassword(data.currentPassword, data.newPassword);
      passwordForm.reset();
      // Backend da thu hoi MOI phien (ke ca phien nay) -> dang xuat ngay, khong doi lan goi API sau bi 401
      useAuthStore.getState().forceSignOut("Đã đổi mật khẩu. Hãy đăng nhập lại bằng mật khẩu mới.");
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Đổi mật khẩu</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={passwordForm.handleSubmit(changePassword)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="pwd-current">Mật khẩu hiện tại</Label>
            <Input id="pwd-current" type="password" autoComplete="current-password" {...passwordForm.register("currentPassword")} />
            {passwordForm.formState.errors.currentPassword && (
              <p className="text-xs text-destructive">{passwordForm.formState.errors.currentPassword.message}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="pwd-new">Mật khẩu mới</Label>
            <Input id="pwd-new" type="password" autoComplete="new-password" {...passwordForm.register("newPassword")} />
            <p className="text-xs text-muted-foreground">
              Tối thiểu 8 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc biệt.
            </p>
            {passwordForm.formState.errors.newPassword && (
              <p className="text-xs text-destructive">{passwordForm.formState.errors.newPassword.message}</p>
            )}
          </div>
          <Button type="submit" variant="outline" loading={passwordForm.formState.isSubmitting}>
            Đổi mật khẩu
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
