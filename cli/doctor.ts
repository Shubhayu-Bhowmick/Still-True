import { sql } from "drizzle-orm";
import { db, closeDb } from "../lib/db/client.node";

/**
 * Check that the database is actually shaped the way the code assumes.
 *
 * This exists because the first migration is hand-edited: drizzle generates
 * neither `CREATE EXTENSION vector` nor the HNSW and GIN indexes, so they were
 * appended by hand. If any of them is missing the app still starts and still
 * answers — retrieval just quietly degrades to a sequential scan, or returns
 * nothing, and every verdict comes back unverifiable for a reason that looks
 * like a model problem.
 */
const EXPECTED_TABLES = [
  "projects", "sources", "chunks", "assumptions",
  "runs", "verdicts", "events", "gold_examples",
];

export async function doctor() {
  let bad = 0;
  const ok = (label: string, pass: boolean, detail = "") => {
    if (!pass) bad++;
    console.log(`  ${pass ? " ok " : "FAIL"}  ${label.padEnd(44)} ${detail}`);
  };

  console.log("\nst doctor\n");

  const [{ version }] = await db.execute<{ version: string }>(
    sql`select current_setting('server_version') as version`,
  ).then((r) => r.rows ?? r);
  console.log(`  postgres ${version}\n`);

  const ext = await db
    .execute<{ extname: string }>(sql`select extname from pg_extension where extname = 'vector'`)
    .then((r) => r.rows ?? r);
  ok("pgvector extension installed", ext.length === 1, ext.length ? "" : "run db:migrate");

  const tables = await db
    .execute<{ tablename: string }>(
      sql`select tablename from pg_tables where schemaname = 'public'`,
    )
    .then((r) => r.rows ?? r);
  const names = new Set(tables.map((t) => t.tablename));
  for (const t of EXPECTED_TABLES) ok(`table ${t}`, names.has(t));

  const idx = await db
    .execute<{ indexname: string; indexdef: string }>(
      sql`select indexname, indexdef from pg_indexes where schemaname = 'public'`,
    )
    .then((r) => r.rows ?? r);
  const defs = idx.map((i) => i.indexdef.toLowerCase());

  ok(
    "HNSW index on chunk embeddings",
    defs.some((d) => d.includes("hnsw") && d.includes("vector_cosine_ops")),
    "vector search falls back to a full scan without it",
  );
  ok(
    "GIN index for keyword search",
    defs.some((d) => d.includes("gin") && d.includes("to_tsvector")),
    "the keyword arm of retrieval is unusable without it",
  );

  // The embedding width is baked into the schema and into the model choice.
  // A mismatch is silent until the first insert, which is a long way from the
  // cause.
  const dim = await db
    .execute<{ atttypmod: number }>(
      sql`select atttypmod from pg_attribute
          where attrelid = 'chunks'::regclass and attname = 'embedding'`,
    )
    .then((r) => r.rows ?? r)
    .catch(() => []);
  ok("embedding column is 384-dimensional", dim[0]?.atttypmod === 384, dim[0] ? `got ${dim[0].atttypmod}` : "");

  const unlabelled = await db
    .execute<{ key: string }>(
      sql`select key from sources where component is null or component = 'unknown'`,
    )
    .then((r) => r.rows ?? r);
  ok(
    "every source has a component",
    unlabelled.length === 0,
    unlabelled.length ? `${unlabelled.map((u) => u.key).join(", ")} — re-run ingest` : "",
  );

  const [{ n }] = await db
    .execute<{ n: string }>(sql`select count(*)::text as n from chunks`)
    .then((r) => r.rows ?? r);
  console.log(`\n  ${n} chunks ingested${n === "0" ? "  — run `npm run st -- ingest` next" : ""}`);

  console.log(bad === 0 ? "\n  schema looks right\n" : `\n  ${bad} problem(s) above\n`);
  await closeDb();
  if (bad > 0) process.exit(1);
}
