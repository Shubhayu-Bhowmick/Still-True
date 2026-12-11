import { search } from "../lib/retrieval/search";
import { closeDb } from "../lib/db/client.node";

/**
 * Run one retrieval and show what comes back.
 *
 * Without this, a verdict of "no evidence" is ambiguous in the worst way: it
 * could mean the corpus genuinely does not cover the statement, or that
 * retrieval failed to surface a page sitting right there in the index. Those
 * need opposite fixes, and nothing else in the system distinguishes them.
 */
export async function ask(query: string, opts: { limit?: number }) {
  const limit = opts.limit ?? 8;
  console.log(`\nask · ${query}\n`);

  const hits = await search(query, { limit });

  if (hits.length === 0) {
    console.log("  nothing retrieved — the corpus has no chunk that matches at all\n");
    await closeDb();
    return;
  }

  for (const [i, h] of hits.entries()) {
    const first = h.content.split("\n").find((l) => l.trim().length > 0) ?? "";
    console.log(`  [${i}] ${h.sourceKey.padEnd(20)} ${first.slice(0, 70)}`);
    const body = h.content.split("\n").slice(1).join(" ").replace(/\s+/g, " ").trim();
    console.log(`      ${body.slice(0, 150)}${body.length > 150 ? "…" : ""}\n`);
  }

  console.log(`  ${hits.length} chunks retrieved\n`);
  await closeDb();
}
