import { db, closeDb } from "../lib/db/client.node";
import { goldExamples } from "../lib/db/schema";
import { verify } from "../lib/agents/verifier";
import { formatReport, score, type Label, type Scored } from "../lib/eval/score";
import { modeFromEnv } from "../lib/replay/store";

/**
 * Measure the verifier against hand-labelled examples.
 *
 * Runs under replay by default. An accuracy number taken against live
 * documentation measures two things at once — the verifier and whatever the
 * pages happened to say that morning — and then cannot tell you which one
 * moved. Pinning the corpus is what makes a prompt change attributable.
 */
export async function evaluate(opts: { live?: boolean }) {
  if (!opts.live && modeFromEnv() !== "replay") {
    process.env.REPLAY_MODE = "replay";
  }

  const gold = await db.select().from(goldExamples);
  if (gold.length === 0) {
    console.log(
      "\n  No labelled examples yet.\n\n" +
        "  Label some with `st label` before this number means anything. An\n" +
        "  accuracy figure over an empty set is worse than none, because it\n" +
        "  looks like evidence.\n",
    );
    await closeDb();
    return;
  }

  console.log(`\nst eval · ${gold.length} examples · ${opts.live ? "LIVE" : "replay"}\n`);

  const rows: Scored[] = [];
  // Sequential on purpose. This is a measurement, not a workload, and the
  // ordering keeps the per-example output readable when one disagrees.
  for (const g of gold) {
    const v = await verify(g.statement);
    const actual = v.status as Label;
    const expected = g.expectedStatus as Label;
    const agreed = actual === expected;
    if (!agreed) {
      console.log(`  ✗ expected ${expected.padEnd(13)}got ${actual.padEnd(13)}${g.statement.slice(0, 48)}`);
    }
    rows.push({
      statement: g.statement,
      expected,
      actual,
      expectedEvidence: g.expectedEvidenceChunkIds,
      actualEvidence: v.evidenceChunkIds,
    });
  }

  console.log(formatReport(score(rows)));
  await closeDb();
}
