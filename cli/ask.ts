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
export async function ask(query: string, opts: { limit?: number; component?: string }) {
  const limit = opts.limit ?? 8;
  const component = opts.component ?? null;
  console.log(`\nask · ${query}${component ? `  [${component} only]` : ""}\n`);

  const hits = await search(query, { limit, component });

  if (hits.length === 0) {
    console.log("  nothing retrieved — the corpus has no chunk that matches at all\n");
    await closeDb();
    return;
  }

  // Which arm found it, not just that something did. A hybrid search whose
  // keyword arm never fires looks exactly like one that works, until a query
  // turns on an exact token and silently gets semantic neighbours instead.
  const arms = { both: 0, vectorOnly: 0, keywordOnly: 0 };

  for (const [i, h] of hits.entries()) {
    const arm =
      h.vectorRank !== null && h.keywordRank !== null
        ? `both v${h.vectorRank}/k${h.keywordRank}`
        : h.vectorRank !== null
          ? `vector v${h.vectorRank}`
          : `keyword k${h.keywordRank}`;
    if (h.vectorRank !== null && h.keywordRank !== null) arms.both++;
    else if (h.vectorRank !== null) arms.vectorOnly++;
    else arms.keywordOnly++;

    const first = h.content.split("\n").find((l) => l.trim().length > 0) ?? "";
    console.log(`  [${i}] ${h.sourceKey.padEnd(20)} ${arm.padEnd(16)} ${first.slice(0, 52)}`);
    const body = h.content.split("\n").slice(1).join(" ").replace(/\s+/g, " ").trim();
    console.log(`      ${body.slice(0, 150)}${body.length > 150 ? "…" : ""}\n`);
  }

  console.log(
    `  ${hits.length} chunks · ${arms.both} found by both arms · ` +
      `${arms.vectorOnly} vector only · ${arms.keywordOnly} keyword only`,
  );
  if (arms.both === 0 && arms.keywordOnly === 0) {
    console.log("  the keyword arm contributed nothing — it may be matching no lexemes");
  }
  console.log();
  await closeDb();
}
