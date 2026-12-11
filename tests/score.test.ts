import { score, type Scored } from "../lib/eval/score";

let failures = 0;
const show = (label: string, pass: boolean, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? " ok " : "FAIL"}  ${label.padEnd(56)} ${detail}`);
};
const row = (expected: Scored["expected"], actual: Scored["actual"], ee: string[] = [], ae: string[] = []): Scored =>
  ({ statement: `${expected}->${actual}`, expected, actual, expectedEvidence: ee, actualEvidence: ae });

console.log("\naccuracy scoring\n");

const perfect = score([row("holding", "holding"), row("broken", "broken")]);
show("all agreeing scores 1.0", perfect.accuracy === 1);
show("and logs no asymmetric errors", perfect.falseBroken === 0 && perfect.missedBroken === 0);

const mixed = score([
  row("holding", "broken"),      // false broken: alerts about nothing
  row("broken", "holding"),      // missed broken: silent
  row("holding", "holding"),
  row("contested", "contested"),
]);
show("exact match counts only exact matches", mixed.accuracy === 0.5, `${mixed.accuracy}`);
show("a false broken is counted as such", mixed.falseBroken === 1);
show("a missed broken is counted separately", mixed.missedBroken === 1);
show("the two are never conflated", mixed.falseBroken !== mixed.missedBroken + 1);

show("confusion rows are expected, columns actual",
  mixed.confusion.holding.broken === 1 && mixed.confusion.broken.holding === 1);

// unverifiable → broken is a false broken even though neither is 'holding'.
const u = score([row("unverifiable", "broken")]);
show("unverifiable mistaken for broken still alerts falsely", u.falseBroken === 1);
show("and is also a miss of nothing", u.missedBroken === 0);

console.log("\nempty classes and empty sets\n");

const sparse = score([row("holding", "holding")]);
show("a class with no examples reads 0, not NaN",
  sparse.perClass.broken.recall === 0 && !Number.isNaN(sparse.perClass.broken.recall));
show("and reports its n so the gap is visible", sparse.perClass.broken.n === 0);
show("an empty set scores 0, never NaN",
  score([]).accuracy === 0 && !Number.isNaN(score([]).accuracy));

console.log("\ngroundedness\n");

const lucky = score([row("holding", "holding", ["chunk-a"], ["chunk-z"])]);
show("a right verdict from the wrong passage is not grounded", lucky.groundedness === 0);
const sound = score([row("holding", "holding", ["chunk-a"], ["chunk-a", "chunk-b"])]);
show("citing the right passage among others counts", sound.groundedness === 1);
const wrongAnyway = score([row("broken", "holding", ["chunk-a"], ["chunk-a"])]);
show("groundedness ignores wrong verdicts entirely", wrongAnyway.groundedness === 0, "no correct rows");

console.log();
if (failures > 0) { console.error(`  ${failures} check(s) failed.\n`); process.exit(1); }
console.log("  all checks passed\n");
