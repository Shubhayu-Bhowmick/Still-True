import type { VerdictStatus } from "./verifier";

/**
 * What to do when a state changes, kept pure so it can be tested without a
 * database or a model.
 *
 * The rule the whole notification design rests on: notify on a TRANSITION,
 * never on a state. An assumption broken for nine days produces no alert on
 * day nine — it produced one on day one. A monitor that alerts on state
 * teaches people to mute it inside a week, and a muted monitor is worse than
 * none, because somebody still believes they are covered.
 */

export type Urgency = "immediate" | "digest" | "none";

/**
 * What the database can hold, which is wider than what a verifier can return.
 * `proposed` is a real stored state — an assumption awaiting approval — but no
 * verdict can ever produce it, and the two types staying distinct is what
 * stops an unapproved assumption being treated as a finding.
 */
export type StoredStatus = VerdictStatus | "proposed";

export function urgencyOf(from: VerdictStatus, to: VerdictStatus): Urgency {
  if (from === to) return "none";

  // Something you relied on is now contradicted, or two sources disagree and
  // you are probably trusting the wrong one. Both are actionable now.
  if (to === "broken" || to === "contested") return "immediate";

  // The supporting sentence is gone. Usually a silent upstream edit rather
  // than an emergency — and it is also the state a transient fetch failure
  // produces, which is another reason not to page anyone for it.
  if (to === "unverifiable") return "digest";

  // Recovery. Good news keeps; a system that pages to say something is fine
  // again has misunderstood what a page is for.
  return "digest";
}

/**
 * A transition is held for one further run before it is sent.
 *
 * This costs a cycle of latency and removes most false alarms, because the
 * dominant cause of a one-run flip is a transient failure or a model wobble
 * rather than a real change.
 */
export function shouldConfirm(
  pending: { toStatus: StoredStatus } | null,
  current: VerdictStatus,
): "open" | "confirm" | "flap" | "nothing" {
  if (!pending) return "open";
  if (pending.toStatus === current) return "confirm";
  return "flap";
}
