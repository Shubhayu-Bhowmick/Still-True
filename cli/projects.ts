import { eq, sql } from "drizzle-orm";
import { db, closeDb } from "../lib/db/client.node";
import { assumptions, projects as pTable } from "../lib/db/schema";

/**
 * List projects, or remove one. The nightly run checks every project, so a
 * leftover test project is not free: it spends the same rate limit as a real
 * one, every night.
 */
export async function projects(opts: { remove?: string }) {
  if (opts.remove) {
    const removed = await db
      .delete(pTable)
      .where(eq(pTable.slug, opts.remove))
      .returning({ name: pTable.name });
    console.log(
      removed.length
        ? `\n  removed: ${removed[0].name}\n`
        : `\n  no project with slug ${opts.remove}\n`,
    );
    await closeDb();
    return;
  }

  const rows = await db
    .select({
      slug: pTable.slug,
      name: pTable.name,
      createdAt: pTable.createdAt,
      watching: sql<number>`count(${assumptions.id})::int`,
    })
    .from(pTable)
    .leftJoin(assumptions, eq(assumptions.projectId, pTable.id))
    .groupBy(pTable.id)
    .orderBy(pTable.createdAt);

  console.log();
  for (const r of rows) {
    console.log(
      `  ${r.slug}  ${String(r.watching).padStart(2)} watched  ` +
        `${r.createdAt.toISOString().slice(0, 10)}  ${r.name.slice(0, 50)}`,
    );
  }
  console.log(`\n  ${rows.length} project(s). Dashboard: /p/<slug>\n`);
  await closeDb();
}
