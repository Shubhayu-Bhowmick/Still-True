import { defineConfig } from "drizzle-kit";
import { loadEnv } from "./lib/env";

// drizzle-kit is a plain Node process, so nothing has loaded .env.local yet.
loadEnv();

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;

if (!url) {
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
  dbCredentials: { url },
});
