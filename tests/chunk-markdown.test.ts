import { chunkMarkdown } from "../lib/ingest/chunk-markdown";

let failures = 0;
const show = (label: string, pass: boolean, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? " ok " : "FAIL"}  ${label.padEnd(56)} ${detail}`);
};

// Shaped like the page that caused this: headings, a tier table, a fence.
const DOC = `# Rate limits

Rate limits regulate the number of requests you can make.

## How rate limits work

Rate limits are measured across three dimensions: RPM, TPM and RPD.

## Usage tiers

| Usage tier | Qualification | Cap |
|---|---|---|
| Free | Active project | N/A |
| Tier 1 | Billing account linked | $250 |
| Tier 2 | Paid $100 | $2,000 |

### Spend-based limits

| Tier | Spend limit |
|---|---|
| Free | N/A |
| Tier 1 | $10 |

## Example

\`\`\`python
client.models.generate_content(model="gemini-3.8-flash")
\`\`\`
`;

console.log("\nmarkdown chunking\n");

const chunks = chunkMarkdown(DOC);
show("produces chunks at all", chunks.length > 0, `${chunks.length}`);

const table = chunks.find((c) => c.kind === "table" && c.content.includes("Tier 1"));
show("tables are kept whole", !!table && table.content.includes("Free") && table.content.includes("Tier 2"));
show("a table carries its heading path", !!table && table.headingPath.includes("Usage tiers"));
// The whole point: a bare row is meaningless without what it is a row of.
show("the heading chain is embedded in the content",
  !!table && table.content.startsWith("Rate limits > Usage tiers"));

const nested = chunks.find((c) => c.headingPath.includes("Spend-based limits"));
show("nested headings build a path, not a flat label",
  !!nested && nested.headingPath.length === 3, nested?.headingPath.join(" > "));

const code = chunks.find((c) => c.kind === "code");
show("fenced code is one chunk, never split",
  !!code && code.content.includes("generate_content") && code.content.includes("```"));

show("ordinals are contiguous from zero",
  chunks.every((c, i) => c.ordinal === i));

console.log("\noversized tables\n");

const many = ["| Model | Limit |", "|---|---|",
  ...Array.from({ length: 150 }, (_, i) => `| gemini-model-number-${i} | ${i * 1000} |`)];
const big = chunkMarkdown(`## Limits\n\n${many.join("\n")}\n`, { maxChars: 400 });
const parts = big.filter((c) => c.kind === "table");
show("a long table is split rather than dropped", parts.length > 1, `${parts.length} parts`);
show("every part repeats the header",
  parts.every((p) => p.content.includes("| Model | Limit |")));
show("no row is lost in the split",
  parts.some((p) => p.content.includes("gemini-model-number-149")));
show("no part exceeds the ceiling by much",
  parts.every((p) => p.content.length < 700), `max ${Math.max(...parts.map((p) => p.content.length))}`);

console.log("\nedge cases\n");
show("empty input yields no chunks", chunkMarkdown("").length === 0);
show("headings with no body produce nothing", chunkMarkdown("# A\n\n## B\n").length === 0);

console.log();
if (failures > 0) { console.error(`  ${failures} check(s) failed.\n`); process.exit(1); }
console.log("  all checks passed\n");
