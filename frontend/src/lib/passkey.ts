/**
 * Passkey (dang nhap bang van tay / khuon mat / PIN thiet bi) phia trinh duyet, dung @simplewebauthn/browser:
 * lay challenge tu backend -> trinh duyet ky -> gui ket qua ve backend xac minh.
 */

import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { authService } from "@/services/authService";
import { getErrorMessage } from "@/lib/axios";

/** Trinh duyet ho tro passkey (WebAuthn) - can HTTPS hoac localhost */
export const passkeySupported = () => browserSupportsWebAuthn();

/** Tao passkey cho tai khoan dang dang nhap (van tay / khuon mat / PIN thiet bi) */
export const createPasskey = async (name?: string) => {
  const { challengeId, options } = await authService.passkeyRegisterOptions();
  const response = await startRegistration({ optionsJSON: options });
  return authService.passkeyRegisterVerify(challengeId, response, name);
};

/** Dang nhap: trinh duyet tu de xuat passkey cua trang nay, khong can go ten */
export const authenticateWithPasskey = async () => {
  const { challengeId, options } = await authService.passkeyLoginOptions();
  const response = await startAuthentication({ optionsJSON: options });
  return authService.passkeyLoginVerify(challengeId, response);
};

/** Loi WebAuthn (huy, trung, khong ho tro...) -> cau tieng Viet de hieu */
export const passkeyErrorMessage = (err: unknown, fallback = "Không dùng được passkey") => {
  const name = (err as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "AbortError") return "Bạn đã huỷ hoặc hết thời gian xác nhận passkey";
  if (name === "InvalidStateError") return "Thiết bị này đã có passkey cho tài khoản của bạn";
  if (name === "SecurityError") return "Passkey chỉ dùng được trên tên miền chính thức của ứng dụng (HTTPS)";
  if (name === "NotSupportedError") return "Trình duyệt hoặc thiết bị này chưa hỗ trợ passkey";
  return getErrorMessage(err, fallback);
};
