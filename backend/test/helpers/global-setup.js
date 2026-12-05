// Tao lai toan bo schema 1 lan truoc khi chay test
// Vitest chay 1 lan truoc moi file test: xoa sach bang cu roi tao lai schema bang chinh code khoi dong cua app
export default async function setup() {
  await import("./setup-env.js");
  const { sequelize, syncModels } = await import("../../src/models/index.js");
  const originalLog = console.log;
  console.log = () => {};
  try {
    await sequelize.query("SET FOREIGN_KEY_CHECKS = 0");
    await sequelize.drop();
    await sequelize.query("DROP TABLE IF EXISTS `SequelizeMeta`");
    await sequelize.query("SET FOREIGN_KEY_CHECKS = 1");
    await syncModels({ force: false });
  } finally {
    console.log = originalLog;
    await sequelize.close();
  }
}
