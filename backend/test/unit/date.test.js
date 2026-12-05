/**
 * Kiem thu don vi (unit, ham thuan; bo test van can DB vi global-setup tao schema): utils/date computeNextDueDate.
 */

import { describe, it, expect } from "vitest";
import { computeNextDueDate, formatDate } from "../../src/utils/date.js";

const next = (...args) => formatDate(computeNextDueDate(...args));

describe("utils/date computeNextDueDate", () => {
  it("monthly: kẹp về cuối tháng thay vì tràn sang tháng sau", () => {
    expect(next("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(next("2028-01-31", "monthly")).toBe("2028-02-29"); // năm nhuận
  });

  it("monthly: giữ ngày neo sau tháng ngắn", () => {
    expect(next("2026-02-28", "monthly", null, 31)).toBe("2026-03-31");
    expect(next("2026-04-30", "monthly", null, 31)).toBe("2026-05-31");
  });

  it("monthly: qua năm mới", () => {
    expect(next("2026-12-15", "monthly")).toBe("2027-01-15");
  });

  it("yearly: 29/02 -> 28/02 năm không nhuận", () => {
    expect(next("2028-02-29", "yearly")).toBe("2029-02-28");
  });

  it("daily / weekly / custom", () => {
    expect(next("2026-12-31", "daily")).toBe("2027-01-01");
    expect(next("2026-12-30", "weekly")).toBe("2027-01-06");
    expect(next("2026-01-01", "custom", 10)).toBe("2026-01-11");
    expect(next("2026-01-01", "custom")).toBe("2026-01-31");
  });
});
