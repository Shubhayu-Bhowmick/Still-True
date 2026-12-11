import { fuse, rrf, RRF_K } from "../lib/retrieval/fuse";
import { hashKey } from "../lib/replay/store";

let failures = 0;
const show = (label: string, pass: boolean, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? " ok " : "FAIL"}  ${label.padEnd(54)} ${detail}`);
};

console.log("\nreciprocal rank fusion\n");

{
  // Agreement should beat a single strong showing. This is the whole reason
  // for fusing rather than picking an arm.
  const r = fuse([
    { id: "both", vectorRank: 3, keywordRank: 3 },
    { id: "vector-only", vectorRank: 1, keywordRank: null },
    { id: "keyword-only", vectorRank: null, keywordRank: 1 },
  ]);
  show("agreement beats one strong arm", r[0].id === "both", r.map((x) => x.id).join(" > "));
}

{
  const r = fuse([
    { id: "a", vectorRank: 1, keywordRank: null },
    { id: "b", vectorRank: null, keywordRank: 1 },
  ]);
  show("one arm alone still ranks", r.length === 2 && r[0].score > 0);
  show("equal ranks in either arm score equally", r[0].score === r[1].score);
}

{
  // Equal scores must not be left to insertion or database row order.
  const items = [
    { id: "zzz", vectorRank: 2, keywordRank: null },
    { id: "aaa", vectorRank: 2, keywordRank: null },
    { id: "mmm", vectorRank: 2, keywordRank: null },
  ];
  const a = fuse(items).map((x) => x.id).join(",");
  const b = fuse([...items].reverse()).map((x) => x.id).join(",");
  show("ties break deterministically", a === b && a === "aaa,mmm,zzz", a);
}

{
  const r = fuse([{ id: "x", vectorRank: null, keywordRank: null }]);
  show("an item in neither arm scores zero", r[0].score === 0);
  show("rank 1 outscores rank 2", rrf(1) > rrf(2));
  show("deep ranks still differ from nothing", rrf(100) > 0 && rrf(100) < rrf(1));
  show(`k is ${RRF_K}, so rank 1 is not overwhelming`, rrf(1) / rrf(2) < 1.05,
    `ratio ${(rrf(1) / rrf(2)).toFixed(3)}`);
}

console.log("\ncall key hashing\n");
{
  const base = {
    provider: "groq", model: "m", params: { temperature: 0, max_tokens: 10 },
    prompt: "p", context: ["a", "b"],
  };
  show("same input, same hash", hashKey(base) === hashKey({ ...base }));
  show("property order does not change the hash",
    hashKey(base) === hashKey({ ...base, params: { max_tokens: 10, temperature: 0 } }));

  // Every one of these changes the answer, so every one must change the key.
  // A cache keyed on URL and body would miss the last two entirely.
  const mutations: [string, typeof base][] = [
    ["a different prompt", { ...base, prompt: "q" }],
    ["a different model", { ...base, model: "n" }],
    ["a different temperature", { ...base, params: { temperature: 1, max_tokens: 10 } }],
    ["different retrieved context", { ...base, context: ["a", "c"] }],
    ["context in a different order", { ...base, context: ["b", "a"] }],
  ];
  for (const [label, mutated] of mutations) {
    show(`${label} → different hash`, hashKey(base) !== hashKey(mutated));
  }
}

console.log();
if (failures > 0) {
  console.error(`  ${failures} check(s) failed.\n`);
  process.exit(1);
}
console.log("  all checks passed\n");
