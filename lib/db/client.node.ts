import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import { loadEnv } from "../env";

/**
 * Direct connection, for the CLI and migrations.
 *
 * The HTTP driver cannot hold a transaction across statements, and ingest
 * writes a source and all of its chunks together — a half-written source is
 * worse than none, because retrieval would silently search an incomplete page.
 */
loadEnv();
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL_UNPOOLED is not set");

const pool = new Pool({ connectionString: url });
export const db = drizzle(pool, { schema });
export const closeDb = () => pool.end();
