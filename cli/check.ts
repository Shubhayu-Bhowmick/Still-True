import { and, desc, eq, isNull } from "drizzle-orm";
import pLimit from "p-limit";
import { db, closeDb } from "../lib/db/client.node";
import {
  assumptions as aTable, chunks as cTable, events as eTable,
  projects as pTable, runs as rTable, verdicts as vTable,
} from "../lib/db/schema";
import { verify, type VerdictStatus } from "../lib/agents/verifier";
import { shouldConfirm, urgencyOf, type StoredStatus } from "../lib/agents/transitions";
import { corpusVersion } from "../lib/ingest/corpus";
import { createHash } from "node:crypto";

/** Above this fraction unreachable, the run reports degraded and holds
 *  notifications. A run that reached a third of its sources should not be
 *  telling anyone their stack is healthy. */
const DEGRADED_ABOVE = 0.34;

export async function check(opts: { project?: string; concurrency?: number }) {
  const limit = pLimit(opts.concurrency ?? 4);
  // One timestamp, taken once and threaded through. Components calling the
  // clock independently is a determinism leak that no model-level test finds.
  const now = new Date();

  const project = opts.project
    ? await db.query.projects.findFirst({ where: eq(pTable.slug, opts.project) })
    : (await db.select().from(pTable).orderBy(desc(pTable.createdAt)).limit(1))[0];

  if (!project) {
    console.error("no project found — create one first");
    process.exit(1);
  }

  const watched = await db
    .select()
    .from(aTable)
    .where(and(eq(aTable.projectId, project.id), eq(aTable.status, "proposed")));
  const live = await db
    .select()
    .from(aTable)
    .where(eq(aTable.projectId, project.id));
  const toCheck = live.filter((a) => a.status !== "proposed");

  if (toCheck.length === 0) {
    console.log(
      `\n  ${watched.length} assumptions still awaiting approval, none being checked.\n`,
    );
    await closeDb();
    return;
  }

  // Fingerprint the chunk set, not the git commit. A commit hash would
  // fragment history on every push that touched an unrelated file, while
  // missing the change that matters: the corpus moving because a page did.
  const allChunks = await db.select({ id: cTable.id, content: cTable.content }).from(cTable);
  const version = corpusVersion(
    allChunks.map((c) => createHash("sha256").update(c.content).digest("hex")),
  );

  const [run] = await db
    .insert(rTable)
    .values({ projectId: project.id, startedAt: now, corpusVersion: version })
    .returning();

  console.log(
    `\nstill-true check · ${project.name} · ${toCheck.length} assumptions · corpus ${version.slice(0, 8)}\n`,
  );

  const results: { id: string; statement: string; status: VerdictStatus; reason: string }[] = [];

  await Promise.all(
    toCheck.map((a) =>
      limit(async () => {
        const v = await verify(a.statement);
        await db
          .insert(vTable)
          .values({
            runId: run.id,
            assumptionId: a.id,
            status: v.status,
            reason: v.reason,
            evidenceChunkIds: v.evidenceChunkIds,
            rationale: v.rationale,
            modelResolved: v.modelResolved,
            promptVersion: v.promptVersion,
            latencyMs: v.latencyMs,
          })
          // Natural key, so a retry after a timeout that actually succeeded
          // updates one row rather than writing a second.
          .onConflictDoUpdate({
            target: [vTable.runId, vTable.assumptionId],
            set: { status: v.status, reason: v.reason, rationale: v.rationale },
          });
        results.push({ id: a.id, statement: a.statement, status: v.status, reason: v.reason });
      }),
    ),
  );

  // Sorted by id, never by completion order. Parallel work arrives
  // nondeterministically and the output must not.
  results.sort((x, y) => x.id.localeCompare(y.id));

  const unreachable = results.filter(
    (r) => r.reason === "fetch_failed" || r.reason === "provider_unavailable",
  ).length;
  const coverage = 1 - unreachable / results.length;
  const degraded = coverage < 1 - DEGRADED_ABOVE;

  for (const r of results) {
    const before = toCheck.find((a) => a.id === r.id)!.status as StoredStatus;
    if (before === r.status) {
      if (r.status !== "holding") {
        console.log(`  ${r.status.padEnd(13)} ${r.statement.slice(0, 64)}`);
      }
      continue;
    }

    const pending = (
      await db
        .select()
        .from(eTable)
        .where(and(eq(eTable.assumptionId, r.id), isNull(eTable.confirmedAt)))
        .orderBy(desc(eTable.openedAt))
        .limit(1)
    )[0];

    const action = shouldConfirm(pending ? { toStatus: pending.toStatus } : null, r.status);

    if (action === "open") {
      await db.insert(eTable).values({
        assumptionId: r.id, fromStatus: before, toStatus: r.status, openedAt: now,
      });
      console.log(`  watching      ${r.statement.slice(0, 60)}  → ${r.status}`);
    } else if (action === "confirm") {
      await db.update(eTable).set({ confirmedAt: now }).where(eq(eTable.id, pending.id));
      await db
        .update(aTable)
        .set({ status: r.status, lastConfirmedAt: now })
        .where(eq(aTable.id, r.id));
      const urgency = degraded
        ? "held (run degraded)"
        : urgencyOf(before === "proposed" ? "holding" : before, r.status);
      console.log(`  ${r.status.toUpperCase().padEnd(13)} ${r.statement.slice(0, 54)}  ${urgency}`);
    } else {
      // Reverted before a second run agreed. Logged, never sent — the
      // confirmation gate exists precisely to absorb this.
      await db.delete(eTable).where(eq(eTable.id, pending.id));
      console.log(`  flapped       ${r.statement.slice(0, 60)}`);
    }
  }

  await db
    .update(rTable)
    .set({
      finishedAt: new Date(),
      status: degraded ? "degraded" : "complete",
      coverage,
    })
    .where(eq(rTable.id, run.id));

  const tally = (s: string) => results.filter((r) => r.status === s).length;
  console.log(
    `\n  ${tally("holding")} holding · ${tally("broken")} broken · ` +
      `${tally("unverifiable")} unverifiable · ${tally("contested")} contested` +
      `  ·  coverage ${(coverage * 100).toFixed(0)}%${degraded ? " (degraded, notifications held)" : ""}\n`,
  );

  await closeDb();
}
