import { Umzug, SequelizeStorage } from "umzug";
import { pathToFileURL } from "url";
import { fileURLToPath } from "url";
import path from "path";
import sequelize from "../config/database.js";
import { logger } from "./logger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.join(__dirname, "../migrations");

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
  storage: new SequelizeStorage({ sequelize }),
  // umzug ghi ban ghi dang object -> chuyen sang logger chung (info/debug da co log tong o runMigrations)
  logger: {
    info: () => {},
    debug: () => {},
    warn: (record) => logger.warn(`migration: ${JSON.stringify(record)}`),
    error: (record) => logger.error(`migration: ${JSON.stringify(record)}`),
  },
});

export const runMigrations = async () => {
  const pending = await migrator.pending();
  if (pending.length > 0) {
    logger.info(`⏳ Chạy ${pending.length} migration: ${pending.map((m) => m.name).join(", ")}`);
    await migrator.up();
    logger.info("✓ Migration hoàn tất");
  }
};
