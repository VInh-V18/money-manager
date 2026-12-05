/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): utils/text, utils/async.
 */

import { describe, it, expect } from "vitest";
import { dropTimeWords, escapeHtml, foldText, stripDiacritics, toLetterKey, toSearchKey } from "../../src/utils/text.js";
import { withTimeout, sleep } from "../../src/utils/async.js";

describe("utils/text", () => {
  it("bỏ dấu tiếng Việt, kể cả đ/Đ", () => {
    expect(stripDiacritics("Đặng Văn Định – tiền điện")).toBe("Dang Van Dinh – tien dien");
    expect(stripDiacritics(null)).toBe("");
  });

  it("foldText: không dấu, chữ thường, gộp khoảng trắng", () => {
    expect(foldText("  Ăn   SÁNG\tphở ")).toBe("an sang pho");
  });

  it("toSearchKey giữ số, toLetterKey bỏ số (khớp quy tắc/định kỳ)", () => {
    expect(toSearchKey("CK: Tiền nhà T12/2026!")).toBe("ck tien nha t12 2026");
    expect(toLetterKey("CK: Tiền nhà T12/2026!")).toBe("ck tien nha t");
    expect(dropTimeWords(toLetterKey("Tiền điện tháng 11 kỳ 2"))).toBe("tien dien");
  });

  it("escapeHtml chặn chèn thẻ và thuộc tính", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
  });
});

describe("utils/async", () => {
  it("withTimeout trả kết quả khi kịp, báo lỗi có nhãn khi quá hạn", async () => {
    await expect(withTimeout(Promise.resolve(42), 50, "db")).resolves.toBe(42);
    await expect(withTimeout(sleep(200), 10, "redis")).rejects.toThrow("redis timeout 10ms");
  });
});
