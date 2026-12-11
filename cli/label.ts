import { eq } from "drizzle-orm";
import { db, closeDb } from "../lib/db/client.node";
import { assumptions, goldExamples, verdicts } from "../lib/db/schema";
import type { Label } from "../lib/eval/score";

const VALID: Label[] = ["holding", "broken", "unverifiable", "contested"];

/**
 * Record what the answer should have been.
 *
 * Labels are attached to a statement and the fixture that pins the corpus it
 * was judged against, never to a verdict id. A label that says only "this
 * assumption was wrong" stops meaning anything the moment the page changes;
 * one that names the corpus state stays checkable forever.
 */
type Source = "curated" | "user_correction" | "retrospective";
const SOURCES: Source[] = ["curated", "user_correction", "retrospective"];

export async function label(opts: {
  assumption: string;
  expect: string;
  fixture?: string;
  note?: string;
  source?: string;
}) {
  const expected = opts.expect as Label;
  if (!VALID.includes(expected)) {
    console.error(`expected must be one of: ${VALID.join(", ")}`);
    process.exit(1);
  }

  function sourceOf(s: string | undefined): Source {
    if (s && SOURCES.includes(s as Source)) return s as Source;
    return "curated";
  }

  const a = await db.query.assumptions.findFirst({ where: eq(assumptions.id, opts.assumption) });
  if (!a) {
    console.error("no assumption with that id");
    process.exit(1);
  }

  // Take the evidence the last verdict cited as the starting point for what
  // the right evidence is. It is a draft, not a judgement — a human editing
  // one row is cheaper than a human assembling one from nothing.
  const [last] = await db
    .select()
    .from(verdicts)
    .where(eq(verdicts.assumptionId, a.id))
    .limit(1);

  await db.insert(goldExamples).values({
    statement: a.statement,
    fixtureId: opts.fixture ?? "live",
    expectedStatus: expected,
    expectedEvidenceChunkIds: last?.evidenceChunkIds ?? [],
    // Kept distinct because they are not equally trustworthy. A user
    // correction is evidence that something was wrong in the real world; a
    // retrospective label is written by someone who already knows the
    // outcome, and averaging the two hides which kind of error is being
    // fixed.
    source: sourceOf(opts.source),
    note: opts.note ?? null,
  });

  console.log(`\n  labelled: ${a.statement.slice(0, 60)}`);
  console.log(`  expected: ${expected}`);
  if (last && last.status !== expected) {
    console.log(`  (the system said ${last.status} — this is now a counted error)\n`);
  } else {
    console.log();
  }
  await closeDb();
}
