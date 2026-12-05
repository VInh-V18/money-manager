/**
 * Kiem thu don vi (Vitest + jsdom): describeActivity.
 * Chay: cd frontend && npx vitest run src/lib/activityLabels.test.ts
 */

import { describe, expect, it } from "vitest";
import { describeActivity } from "./activityLabels";

describe("describeActivity", () => {
  it("thao tác chung ghép với loại bản ghi và mã số", () => {
    expect(describeActivity({ action: "create", entityType: "transaction", entityId: 12 })).toBe("Tạo giao dịch #12");
    expect(describeActivity({ action: "delete", entityType: "wallet", entityId: null })).toBe("Xóa ví");
  });

  it("thao tác riêng tự mô tả, không phân biệt hoa thường", () => {
    expect(describeActivity({ action: "enable_2fa", entityType: "user", entityId: 3 })).toBe("Bật xác thực 2 bước");
    expect(describeActivity({ action: "IMPORT_STATEMENT", entityType: "wallet", entityId: 5 })).toBe("Nhập sao kê");
  });

  it("mã lạ giữ nguyên để không mất thông tin", () => {
    expect(describeActivity({ action: "SOMETHING_NEW", entityType: "thing", entityId: 7 })).toBe("SOMETHING_NEW · thing #7");
  });
});
