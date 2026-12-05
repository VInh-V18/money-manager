/** Nhan tieng Viet cho nhat ky hoat dong (ActivityLog.action / entityType do backend ghi) */

// Backend ghi ca kieu "create" lan "IMPORT_STATEMENT" -> tra cuu bang chu thuong
const ACTION_LABELS: Record<string, string> = {
  create: "Tạo",
  update: "Sửa",
  delete: "Xóa",
  restore: "Khôi phục",
  transfer: "Chuyển tiền giữa các ví",
  import_statement: "Nhập sao kê",
  invite_wallet_member: "Mời thành viên vào ví",
  reconcile_wallet: "Đối soát số dư ví",
  change_base_currency: "Đổi tiền tệ chính",
  set_fx_rates: "Cập nhật tỷ giá",
  run_job: "Chạy tác vụ hệ thống",
  admin_change_role: "Đổi vai trò người dùng",
  ai_action_confirm: "Xác nhận đề xuất của AI",
  passkey_add: "Thêm passkey",
  passkey_remove: "Xóa passkey",
  data_export: "Tải toàn bộ dữ liệu",
  restore_backup: "Khôi phục bản sao lưu",
  account_deletion_scheduled: "Hẹn xóa tài khoản",
  account_deletion_cancelled: "Hủy xóa tài khoản",
  change_password: "Đổi mật khẩu",
  revoke_other_sessions: "Đăng xuất các thiết bị khác",
  enable_2fa: "Bật xác thực 2 bước",
  disable_2fa: "Tắt xác thực 2 bước",
  regenerate_backup_codes: "Tạo lại mã dự phòng 2FA",
};

const ENTITY_LABELS: Record<string, string> = {
  transaction: "giao dịch",
  wallet: "ví",
  budget: "ngân sách",
  goal: "mục tiêu",
  debt: "khoản nợ",
  fixed_expense: "chi phí cố định",
  category: "danh mục",
};

const GENERIC_ACTIONS = new Set(["create", "update", "delete", "restore"]);

/** Cac truong toi thieu de mo ta 1 hoat dong (ActivityLog hoac du lieu tuong tu) */
type ActivityLike = { action: string; entityType: string; entityId?: number | null };

/**
 * "Tạo giao dịch #12", "Bật xác thực 2 bước"...
 * Ma chua co nhan (ban ghi cu / tinh nang moi) thi hien nguyen ma de khong mat thong tin.
 */
export const describeActivity = ({ action, entityType, entityId }: ActivityLike): string => {
  const key = action.toLowerCase();
  const verb = ACTION_LABELS[key];
  if (!verb) return `${action} · ${entityType}${entityId ? ` #${entityId}` : ""}`;
  if (!GENERIC_ACTIONS.has(key)) return verb;
  const target = ENTITY_LABELS[entityType] ?? entityType;
  return `${verb} ${target}${entityId ? ` #${entityId}` : ""}`;
};
