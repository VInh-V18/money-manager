/**
 * Kiem thu tich hop (API + MySQL that): Nang cap schema tu ban truoc.
 * Chay: DB_USER=... DB_PASSWORD=... npx vitest run test/integration/schema-upgrade.test.js
 */

import { describe, it, expect, afterAll } from "vitest";
import { sequelize, syncModels, Notification, Transaction } from "../../src/models/index.js";
import { createUser, createWallet, today } from "../helpers/factory.js";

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
    const OLD_TYPES = [
      "budget_warning",
      "budget_exceeded",
      "low_balance",
      "fixed_expense_due",
      "fixed_expense_generated",
      "abnormal_spending",
      "goal_progress",
      "debt_due",
      "remind_log",
      "system",
    ];
    // du lieu that da co thong bao loai moi (bien dong ngan hang) truoc khi ha cap
    const { user } = await createUser();
    await Notification.create({ userId: user.id, type: "bank_transaction", title: "VCB: +1đ", message: "x", severity: "info" });
    try {
      // dua DB ve trang thai ban P3 (MySQL strict: doi gia tri enum moi ve gia tri cu truoc khi thu hep enum)
      await sequelize.query(`UPDATE notifications SET type = 'system' WHERE type NOT IN (${OLD_TYPES.map((t) => `'${t}'`).join(",")})`);
      for (const idx of ["idx_debts_payment_code", "idx_debts_bill_split"]) {
        if ((await indexNames("debts")).includes(idx)) await qi.removeIndex("debts", idx);
      }
      await qi.removeColumn("debts", "paymentCode");
      await qi.removeColumn("debts", "billSplitId");
      await qi.removeColumn("users", "deletionScheduledAt");
      await sequelize.query(`ALTER TABLE notifications MODIFY \`type\` ENUM(${OLD_TYPES.map((t) => `'${t}'`).join(",")}) NOT NULL`);
      await sequelize.query("DELETE FROM `SequelizeMeta` WHERE name IN ('011-p4-bank-webhooks.js','012-p4-bill-split.js','013-p4-account-deletion.js')");

      await expect(syncModels()).resolves.toBeUndefined();
    } finally {
      // du test hong giua chung, van khoi phuc schema day du cho cac file test sau
      // (migration 011-013 idempotent: chay lai chi them phan con thieu)
      await sequelize.query("DELETE FROM `SequelizeMeta` WHERE name IN ('011-p4-bank-webhooks.js','012-p4-bill-split.js','013-p4-account-deletion.js')").catch(() => {});
      await syncModels().catch(() => {});
    }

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

  it("index khai báo trong model trên cột do migration thêm (transactions.baseAmount - 006) không chặn khởi động", async () => {
    // Loi that khi thu nang cap DB production (ban main): sync() them idx_tx_report_cover truoc khi
    // migration 006 them cot baseAmount -> "Key column 'baseAmount' doesn't exist", server khong len.
    const qi = sequelize.getQueryInterface();
    const { user } = await createUser();
    const wallet = await createWallet(user.id);
    const tx = await Transaction.create({ userId: user.id, walletId: wallet.id, type: "expense", amount: 12_345, baseAmount: 12_345, transactionDate: today() });
    try {
      // DB production cu: chua co cot baseAmount, chua co index nao dung no
      for (const idx of await qi.showIndex("transactions")) {
        if (idx.fields.some((f) => f.attribute === "baseAmount")) await qi.removeIndex("transactions", idx.name);
      }
      await qi.removeColumn("transactions", "baseAmount");
      await sequelize.query("DELETE FROM `SequelizeMeta` WHERE name = '006-p1-features.js'");

      await expect(syncModels()).resolves.toBeUndefined();
    } finally {
      if (!(await columns("transactions")).includes("baseAmount")) {
        await sequelize.query("DELETE FROM `SequelizeMeta` WHERE name = '006-p1-features.js'").catch(() => {});
        await syncModels().catch(() => {});
      }
    }

    expect(await columns("transactions")).toContain("baseAmount");
    // index cua model duoc them SAU migration, du cot
    const cover = (await qi.showIndex("transactions")).find((i) => i.name === "idx_tx_report_cover");
    expect(cover?.fields.map((f) => f.attribute)).toContain("baseAmount");
    // migration dien lai baseAmount cho giao dich cu (vi cung tien te chinh)
    expect(Number((await Transaction.findByPk(tx.id)).baseAmount)).toBe(12_345);
  });
});
