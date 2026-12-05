/**
 * P3 hieu nang: dam bao MOI index khai bao trong model co tren DB that.
 * sequelize.sync() chi tao index khi tao bang MOI -> bang co tu truoc thieu cac index them
 * ve sau (vd index bao cao, thung rac, lich su dang nhap). Them online (InnoDB khong khoa ghi).
 */
const signature = (fields) =>
  fields.map((f) => (typeof f === "string" ? f : f.attribute || f.name)).join(",");

export const up = async ({ context: qi }) => {
  const { sequelize } = qi;
  for (const model of Object.values(sequelize.models)) {
    const declared = model._indexes || [];
    if (!declared.length) continue;
    const table = model.getTableName();
    let existing;
    try {
      existing = await qi.showIndex(table);
    } catch {
      continue; // bang chua ton tai -> sync() tao kem index
    }
    const names = new Set(existing.map((i) => i.name));
    const sigs = new Set(existing.map((i) => signature(i.fields || [])));
    for (const index of declared) {
      if (names.has(index.name) || sigs.has(signature(index.fields))) continue;
      try {
        await qi.addIndex(table, index.fields, { name: index.name, unique: Boolean(index.unique) });
      } catch (err) {
        // vd du lieu cu trung lap voi index unique -> bao, khong chan khoi dong
        console.warn(`[migration 009] Không thêm được index ${index.name} trên ${table}: ${err.message}`);
      }
    }
  }
};

export const down = async () => {};
