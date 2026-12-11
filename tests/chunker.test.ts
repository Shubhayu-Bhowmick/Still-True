import { chunkHtml } from "../lib/ingest/chunker";

/*
 * The chunker decides what retrieval can ever find. A bug here does not throw
 * — it produces chunks that look fine and cannot answer anything, and every
 * stage downstream inherits the ceiling. Hence tests before anything is built
 * on top of it.
 */

let failures = 0;
const show = (label: string, pass: boolean, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? " ok " : "FAIL"}  ${label.padEnd(54)} ${detail}`);
};

const page = `
<html><body>
<nav><a href="/">Home</a><a href="/docs">Docs</a></nav>
<h1>Gemini API</h1>
<p>Rate limits are applied per project, not per API key.</p>
<h2>Rate limits</h2>
<h3>Free tier</h3>
<p>Quotas reset at midnight Pacific time.</p>
<table>
  <thead><tr><th>Model</th><th>RPM</th><th>TPM</th><th>RPD</th></tr></thead>
  <tbody>
    <tr><td>gemini-2.5-flash</td><td>10</td><td>250,000</td><td>250</td></tr>
    <tr><td>gemini-3.8-flash</td><td>10</td><td>250,000</td><td>20</td></tr>
  </tbody>
</table>
<h2>Authentication</h2>
<pre><code>curl -H "Authorization: Bearer $KEY" https://example.com</code></pre>
<ul><li>Keys are per project</li><li>Rotate them regularly</li></ul>
<script>console.log("tracking")</script>
</body></html>`;

const chunks = chunkHtml(page);
const table = chunks.find((c) => c.kind === "table");
const code = chunks.find((c) => c.kind === "code");
const list = chunks.find((c) => c.kind === "list");

console.log(`\nchunker · ${chunks.length} chunks\n`);
console.log("  structure\n");

show("a table becomes exactly one chunk", chunks.filter((c) => c.kind === "table").length === 1);
show("the table is not split from its numbers",
  !!table && table.content.includes("gemini-3.8-flash") && table.content.includes("20"));
show("the table keeps its column names",
  !!table && table.content.includes("RPD") && table.content.includes("RPM"));

// The whole point. A table that has lost its heading chain is a grid of
// numbers attached to nothing.
show("the table carries its heading chain",
  !!table && table.headingPath.join(" > ") === "Gemini API > Rate limits > Free tier",
  table?.headingPath.join(" > ") ?? "none");
show("the chain is embedded in the content, not only metadata",
  !!table && table.content.startsWith("Gemini API > Rate limits > Free tier"));

console.log("\n  heading state\n");
show("a sibling h2 pops the deeper h3",
  !!code && code.headingPath.join(" > ") === "Gemini API > Authentication",
  code?.headingPath.join(" > ") ?? "none");
show("prose under h1 has a one-level path",
  chunks.some((c) => c.kind === "prose" && c.headingPath.length === 1));

console.log("\n  what must not appear\n");
show("nav is dropped", !chunks.some((c) => c.content.includes("Home")));
show("script contents are dropped", !chunks.some((c) => c.content.includes("tracking")));
show("no empty chunks", chunks.every((c) => c.content.trim().length > 0));

console.log("\n  code and lists stay whole\n");
show("a code block is one chunk", chunks.filter((c) => c.kind === "code").length === 1);
show("the code block is intact", !!code && code.content.includes("Authorization: Bearer"));
show("list items are kept together", !!list && list.content.includes("Rotate them regularly"));

console.log("\n  oversized tables split by row, never by character\n");
{
  const rows = Array.from({ length: 80 }, (_, i) =>
    `<tr><td>model-${i}</td><td>${i * 10}</td><td>a reasonably long description cell ${i}</td></tr>`).join("");
  const big = chunkHtml(
    `<html><body><h1>Limits</h1><table><thead><tr><th>Model</th><th>RPD</th><th>Notes</th></tr></thead><tbody>${rows}</tbody></table></body></html>`,
  );
  const parts = big.filter((c) => c.kind === "table");
  show("it was split", parts.length > 1, `${parts.length} parts`);
  show("every part repeats the header row",
    parts.every((p) => p.content.includes("| Model | RPD | Notes |")));
  show("every part keeps the heading chain",
    parts.every((p) => p.headingPath.join(" > ") === "Limits"));
  const joined = parts.map((p) => p.content).join("\n");
  show("no row is lost",
    joined.includes("model-79") && joined.includes("model-0"),
    `${joined.split("\n").filter((l) => l.startsWith("| model-")).length} of 80 rows`);
  // A row that has lost half its cells retrieves fine and answers nothing.
  show("no part is split mid-row",
    parts.every((p) => p.content.split("\n").filter((l) => l.startsWith("|")).every((l) => l.endsWith("|"))));
}

console.log("\n  determinism and edges\n");
{
  const a = chunkHtml(page), b = chunkHtml(page);
  show("same input, same chunks", JSON.stringify(a) === JSON.stringify(b));
  show("ordinals are dense and ordered", a.every((c, i) => c.ordinal === i));

  for (const [label, html] of [
    ["empty document", "<html><body></body></html>"],
    ["headings with no body", "<html><body><h1>A</h1><h2>B</h2></body></html>"],
    ["table with no header row", "<html><body><table><tr><td>x</td></tr></table></body></html>"],
    ["unclosed tags", "<html><body><h1>A<p>text<table><tr><td>1"],
  ] as const) {
    let threw = false;
    try { chunkHtml(html); } catch { threw = true; }
    show(`${label} → handled, not thrown`, !threw);
  }
}


console.log("\nskipped heading levels\n");
{
  const html = `<html><body><h1>Rate limits</h1><h2>Batch</h2>
<h4>Tier 1</h4><p>The enqueued token ceiling for this tier is five million.</p>
<h4>Tier 2</h4><p>The enqueued token ceiling for this tier is five hundred million.</p>
<h2>Elsewhere</h2><p>This paragraph must not inherit any tier at all.</p>
</body></html>`;
  const cs = chunkHtml(html);
  const t1 = cs.find((c) => c.content.includes("five million"))!;
  const t2 = cs.find((c) => c.content.includes("five hundred million"))!;
  const after = cs.find((c) => c.content.includes("must not inherit"))!;

  // h2 → h4 is ordinary in real docs. The skipped level used to leave a hole
  // in the array, which reached Postgres as NULL in a NOT NULL text[].
  show("no empty or null entries in the path",
    cs.every((c) => c.headingPath.every((p) => typeof p === "string" && p.length > 0)),
    JSON.stringify(t1.headingPath));
  show("no empty segment in the embedded prefix",
    cs.every((c) => !c.content.includes(" >  > ")));
  show("a skipped level does not drop the real heading",
    t1.headingPath.includes("Tier 1") && t1.headingPath.includes("Batch"));
  show("a sibling at the same level replaces, never appends",
    t2.headingPath.includes("Tier 2") && !t2.headingPath.includes("Tier 1"));
  show("returning to a shallower level clears the deeper ones",
    !after.headingPath.includes("Tier 2") && after.headingPath.includes("Elsewhere"),
    JSON.stringify(after.headingPath));
}

console.log();
if (failures > 0) {
  console.error(`  ${failures} check(s) failed.\n`);
  process.exit(1);
}
console.log("  all checks passed\n");
