import { shouldConfirm, urgencyOf } from "../lib/agents/transitions";

let failures = 0;
const show = (label: string, pass: boolean, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? " ok " : "FAIL"}  ${label.padEnd(54)} ${detail}`);
};

console.log("\nnotification rules\n");

show("a state that did not change sends nothing", urgencyOf("broken", "broken") === "none");
show("broken for nine days still sends nothing", urgencyOf("broken", "broken") === "none");
show("holding → broken alerts now", urgencyOf("holding", "broken") === "immediate");
show("holding → contested alerts now", urgencyOf("holding", "contested") === "immediate");
// A silent upstream edit, and also what a transient fetch failure produces.
show("holding → unverifiable goes to the digest", urgencyOf("holding", "unverifiable") === "digest");
show("recovery goes to the digest, never a page", urgencyOf("broken", "holding") === "digest");

console.log("\nconfirmation gate\n");

show("a first sighting opens, it does not send", shouldConfirm(null, "broken") === "open");
show("a second run agreeing confirms",
  shouldConfirm({ toStatus: "broken" }, "broken") === "confirm");
// The dominant cause of a one-run flip is a transient failure, not a change.
show("a second run disagreeing is a flap",
  shouldConfirm({ toStatus: "broken" }, "holding") === "flap");
show("a flap to a third state is still a flap",
  shouldConfirm({ toStatus: "broken" }, "unverifiable") === "flap");
show("an unapproved assumption never counts as agreement",
  shouldConfirm({ toStatus: "proposed" }, "holding") === "flap");

console.log();
if (failures > 0) {
  console.error(`  ${failures} check(s) failed.\n`);
  process.exit(1);
}
console.log("  all checks passed\n");
