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

/**
 * "unverifiable" is three different findings wearing one word.
 *
 * no_evidence is a statement about the documentation: nothing in the corpus
 * speaks to this. The other two are statements about us — we never managed to
 * look. Showing them identically is what made the first real run look like a
 * retrieval disaster when most of it was the planner proposing claims the
 * corpus could never answer.
 */
function label(status: string, reason: string): string {
  if (status !== "unverifiable") return status;
  if (reason === "no_evidence") return "no evidence";
  if (reason === "fetch_failed") return "retrieval failed";
  if (reason === "provider_unavailable") return "model failed";
  return status;
}

export async function check(opts: { project?: string; all?: boolean; concurrency?: number }) {
  // The scheduled run checks every project; by hand, the newest is usually
  // the one you mean.
  const targets = opts.all
    ? await db.select().from(pTable).orderBy(pTable.createdAt)
    : opts.project
      ? await db.select().from(pTable).where(eq(pTable.slug, opts.project))
      : await db.select().from(pTable).orderBy(desc(pTable.createdAt)).limit(1);

  if (targets.length === 0) {
    console.error("no project found — create one first");
    await closeDb();
    process.exit(1);
  }

  // One project failing must not stop the others being checked, but the run
  // as a whole still has to report that it happened.
  let failed = 0;
  for (const project of targets) {
    try {
      await checkProject(project, opts.concurrency ?? 1);
    } catch (err) {
      failed++;
      console.error(`\n  ${project.name}: check failed — ${err instanceof Error ? err.message : err}\n`);
    }
  }

  await closeDb();
  if (failed > 0) process.exit(1);
}

async function checkProject(project: typeof pTable.$inferSelect, concurrency: number) {
  const limit = pLimit(concurrency);
  // One timestamp, taken once and threaded through. Components calling the
  // clock independently is a determinism leak that no model-level test finds.
  const now = new Date();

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
      `\n  ${project.name}: ${watched.length} assumptions awaiting approval, none being checked.\n`,
    );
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

  const results: {
    id: string; statement: string; status: VerdictStatus; reason: string;
    rationale: string; retrieved: number;
  }[] = [];

  await Promise.all(
    toCheck.map((a) =>
      limit(async () => {
        const v = await verify(a.statement, { component: a.component });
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
        results.push({
          id: a.id, statement: a.statement, status: v.status, reason: v.reason,
          rationale: v.rationale, retrieved: v.retrieved,
        });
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
    // One line of why, under every row that is not simply holding. A status
    // with no reason attached has sent this project's debugging the wrong way
    // three times already.
    const why = () => {
      if (r.status !== "holding") {
        console.log(`      ↳ ${r.retrieved} chunks read · ${r.rationale.slice(0, 150)}`);
      }
    };
    const before = toCheck.find((a) => a.id === r.id)!.status as StoredStatus;
    if (before === r.status) {
      if (r.status !== "holding") {
        console.log(`  ${label(r.status, r.reason).padEnd(22)} ${r.statement.slice(0, 56)}`);
        why();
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
      console.log(
        `  ${"watching".padEnd(22)} ${r.statement.slice(0, 56)}  → ${label(r.status, r.reason)}`,
      );
      why();
    } else if (action === "confirm") {
      await db.update(eTable).set({ confirmedAt: now }).where(eq(eTable.id, pending.id));
      await db
        .update(aTable)
        .set({ status: r.status, lastConfirmedAt: now })
        .where(eq(aTable.id, r.id));
      const urgency = degraded
        ? "held (run degraded)"
        : urgencyOf(before === "proposed" ? "holding" : before, r.status);
      console.log(
        `  ${label(r.status, r.reason).toUpperCase().padEnd(22)} ${r.statement.slice(0, 48)}  ${urgency}`,
      );
      why();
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

  // Report unverifiable by cause. The three are not the same finding: no
  // evidence means the documentation no longer says it, while the other two
  // mean we never got to look. Printing one word for all three is what sent
  // the last run's diagnosis in the wrong direction.
  const byReason = (reason: string) => results.filter((r) => r.reason === reason).length;
  const unver = results.filter((r) => r.status === "unverifiable");
  if (unver.length > 0) {
    console.log(
      `\n  unverifiable breakdown: ${byReason("no_evidence")} no evidence in the corpus · ` +
        `${byReason("fetch_failed")} retrieval failed · ` +
        `${byReason("provider_unavailable")} model unavailable`,
    );
  }

  const tally = (s: string) => results.filter((r) => r.status === s).length;
  console.log(
    `\n  ${tally("holding")} holding · ${tally("broken")} broken · ` +
      `${tally("unverifiable")} unverifiable · ${tally("contested")} contested` +
      `  ·  coverage ${(coverage * 100).toFixed(0)}%${degraded ? " (degraded, notifications held)" : ""}\n`,
  );

}
