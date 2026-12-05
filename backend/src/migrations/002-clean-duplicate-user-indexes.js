/**
 * Migration 002: don index trung tren bang users. Ban cu goi sync() kieu tao lai index unique moi lan
 * khoi dong -> username/email/phone co nhieu index giong nhau (ghi cham, de cham gioi han 64 index cua MySQL).
 * Ket qua: moi cot giu dung 1 index unique ten chuan (uniq_users_*).
 */

const TARGET_COLUMNS = new Map([
  ["username", "uniq_users_username"],
  ["email", "uniq_users_email"],
  ["phone", "uniq_users_phone"],
]);

/** Danh sach cot cua 1 index dang "a,b" de so sanh */
const normalizeColumnList = (index) =>
  (index.fields || [])
    .map((field) => (typeof field === "string" ? field : field?.attribute || field?.name))
    .filter(Boolean)
    .join(",");

const getIndexes = async (qi, tableName) => {
  try {
    return await qi.showIndex(tableName);
  } catch {
    return [];
  }
};

const removeIndexIfExists = async (qi, tableName, indexName) => {
  try {
    await qi.removeIndex(tableName, indexName);
  } catch {
    // Index may already be absent on fresh databases.
  }
};

const addUniqueIndexIfMissing = async (qi, tableName, columnName, indexName, indexes) => {
  const exists = indexes.some((index) => index.name === indexName);
  if (exists) return;
  await qi.addIndex(tableName, [columnName], { name: indexName, unique: true });
};

export const up = async ({ context: qi }) => {
  const tableName = "users";
  const indexes = await getIndexes(qi, tableName);
  if (indexes.length === 0) return;

  for (const [columnName, targetName] of TARGET_COLUMNS) {
    const duplicates = indexes.filter((index) => {
      if (index.primary) return false;
      return normalizeColumnList(index) === columnName;
    });

    // Uu tien giu index dung ten chuan, roi index khong unique, roi cai dau tien; xoa phan con lai
    const keep =
      duplicates.find((index) => index.name === targetName) ||
      duplicates.find((index) => !index.unique) ||
      duplicates[0];

    for (const index of duplicates) {
      if (keep && index.name === keep.name) continue;
      await removeIndexIfExists(qi, tableName, index.name);
    }
  }

  // Doc lai danh sach va tao index unique ten chuan cho cot nao con thieu
  const refreshed = await getIndexes(qi, tableName);
  for (const [columnName, targetName] of TARGET_COLUMNS) {
    await addUniqueIndexIfMissing(qi, tableName, columnName, targetName, refreshed);
  }
};

export const down = async () => {
  // Intentionally empty. Re-creating duplicate indexes is not useful.
};
