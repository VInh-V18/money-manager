import { describe, it, expect, afterAll } from "vitest";
import { sequelize, syncModels } from "../../src/models/index.js";

afterAll(() => sequelize.close());

const columns = async (table) => Object.keys(await sequelize.getQueryInterface().describeTable(table));
const indexNames = async (table) => (await sequelize.getQueryInterface().showIndex(table)).map((i) => i.name);

/**
 * Nang cap DB dang chay that (ban truoc P4) len ban moi: server goi sync() TRUOC migration.
 * Neu model khai bao index tren cot chi migration moi them -> sync() loi -> server khong khoi dong.
 */
describe("Nâng cấp schema từ bản trước", () => {
  it("DB cũ (thiếu cột/enum mới) khởi động được: sync + migration 011–013 + index sau migration", async () => {
    const qi = sequelize.getQueryInterface();
    // dua DB ve trang thai ban P3
    for (const idx of ["idx_debts_payment_code", "idx_debts_bill_split"]) {
      if ((await indexNames("debts")).includes(idx)) await qi.removeIndex("debts", idx);
    }
    await qi.removeColumn("debts", "paymentCode");
    await qi.removeColumn("debts", "billSplitId");
    await qi.removeColumn("users", "deletionScheduledAt");
    await sequelize.query(
      "ALTER TABLE notifications MODIFY `type` ENUM('budget_warning','budget_exceeded','low_balance','fixed_expense_due','fixed_expense_generated','abnormal_spending','goal_progress','debt_due','remind_log','system') NOT NULL"
    );
    await sequelize.query("DELETE FROM `SequelizeMeta` WHERE name IN ('011-p4-bank-webhooks.js','012-p4-bill-split.js','013-p4-account-deletion.js')");

    await expect(syncModels()).resolves.toBeUndefined();

    expect(await columns("debts")).toEqual(expect.arrayContaining(["paymentCode", "billSplitId"]));
    expect(await columns("users")).toContain("deletionScheduledAt");
    expect(await indexNames("debts")).toEqual(expect.arrayContaining(["idx_debts_payment_code", "idx_debts_bill_split"]));
    const [[type]] = await sequelize.query(
      "SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'notifications' AND COLUMN_NAME = 'type'"
    );
    expect(type.t).toContain("'bank_transaction'");
    const [meta] = await sequelize.query("SELECT name FROM `SequelizeMeta` WHERE name LIKE '01%-p4-%' ORDER BY name");
    expect(meta.map((m) => m.name)).toEqual(["011-p4-bank-webhooks.js", "012-p4-bill-split.js", "013-p4-account-deletion.js"]);
  });
});
