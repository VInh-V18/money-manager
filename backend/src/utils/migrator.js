/**
 * Chay migration DB (Umzug). Moi file trong src/migrations chay 1 lan theo thu tu ten;
 * ten file da chay luu trong bang SequelizeMeta nen khoi dong lai khong chay lap.
 */

import { Umzug, SequelizeStorage } from "umzug";
import { pathToFileURL } from "url";
import { fileURLToPath } from "url";
import path from "path";
import sequelize from "../config/database.js";
import { logger } from "./logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, "../migrations");

/** Tim file migration, nap dong (ESM) va goi up/down voi queryInterface cua Sequelize */
export const migrator = new Umzug({
  migrations: {
    glob: `${migrationsDir}/*.js`,
    resolve: ({ name, path: mPath }) => ({
      name,
      up: async () => {
        const mod = await import(pathToFileURL(mPath).href);
        return mod.up({ context: sequelize.getQueryInterface() });
      },
      down: async () => {
        const mod = await import(pathToFileURL(mPath).href);
        return mod.down?.({ context: sequelize.getQueryInterface() });
      },
    }),
  },
  context: sequelize.getQueryInterface(),
  // Ghi lai migration da chay vao bang SequelizeMeta
  storage: new SequelizeStorage({ sequelize }),
  // umzug ghi ban ghi dang object -> chuyen sang logger chung (info/debug da co log tong o runMigrations)
  logger: {
    info: () => {},
    debug: () => {},
    warn: (record) => logger.warn(`migration: ${JSON.stringify(record)}`),
    error: (record) => logger.error(`migration: ${JSON.stringify(record)}`),
  },
});

/** Chay cac migration chua chay (goi luc khoi dong, trong syncModels) */
export const runMigrations = async () => {
  const pending = await migrator.pending();
  if (pending.length > 0) {
    logger.info(`⏳ Chạy ${pending.length} migration: ${pending.map((m) => m.name).join(", ")}`);
    await migrator.up();
    logger.info("✓ Migration hoàn tất");
  }
};
