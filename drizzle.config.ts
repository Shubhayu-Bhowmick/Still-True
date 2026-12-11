import { defineConfig } from "drizzle-kit";
import { loadEnv } from "./lib/env";

// drizzle-kit is a plain Node process, so nothing has loaded .env.local yet.
loadEnv();

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

/*
 * Only the commands that connect need credentials. `generate` reads the
 * schema file and writes SQL; demanding a database for it means you cannot
 * author a migration without one, which is both wrong and surprising.
 */
const NEEDS_DB = ["migrate", "push", "pull", "studio", "check", "up"];
const connecting = process.argv.some((a) => NEEDS_DB.includes(a));

if (!url && connecting) {
  throw new Error(
    "DATABASE_URL_UNPOOLED (or DATABASE_URL) is not set.\n\n" +
      "  Put the Neon DIRECT connection string in .env.local as\n" +
      "  DATABASE_URL_UNPOOLED. Migrations need the direct string, not the\n" +
      "  pooled one — DDL over the pooler fails in ways that are hard to read.",
  );
}

export default defineConfig({
  schema: "./lib/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  // Empty only on the offline commands, which never read it.
  dbCredentials: { url: url ?? "" },
});
