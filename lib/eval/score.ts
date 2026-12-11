/**
 * Scoring for the internal accuracy metric. Pure, so the arithmetic is
 * testable without a database, a model, or a corpus.
 *
 * This number is never shown to a user. It exists so that a prompt change can
 * be judged against something other than whether its output reads well, and a
 * published accuracy figure would invite exactly the pressure that makes such
 * a number dishonest.
 */

export type Label = "holding" | "broken" | "unverifiable" | "contested";

export interface Scored {
  statement: string;
  expected: Label;
  actual: Label;
  expectedEvidence: string[];
  actualEvidence: string[];
}

export interface Report {
  n: number;
  accuracy: number;
  /** Rows are expected, columns are actual. */
  confusion: Record<Label, Record<Label, number>>;
  perClass: Record<Label, { recall: number; precision: number; n: number }>;
  falseBroken: number;
  missedBroken: number;
  /** Of the verdicts that were right, how often the cited evidence was right too. */
  groundedness: number;
}

export const LABELS: Label[] = ["holding", "broken", "unverifiable", "contested"];

const emptyMatrix = () =>
  Object.fromEntries(
    LABELS.map((r) => [r, Object.fromEntries(LABELS.map((c) => [c, 0]))]),
  ) as Report["confusion"];

export function score(rows: Scored[]): Report {
  const confusion = emptyMatrix();
  for (const r of rows) confusion[r.expected][r.actual]++;

  const correct = rows.filter((r) => r.expected === r.actual);

  const perClass = Object.fromEntries(
    LABELS.map((l) => {
      const expectedN = rows.filter((r) => r.expected === l).length;
      const actualN = rows.filter((r) => r.actual === l).length;
      const hit = rows.filter((r) => r.expected === l && r.actual === l).length;
      return [
        l,
        {
          // Guarded rather than NaN: a class with no examples is a gap in the
          // gold set, and it should read as 0 next to its n rather than
          // poisoning every average downstream.
          recall: expectedN === 0 ? 0 : hit / expectedN,
          precision: actualN === 0 ? 0 : hit / actualN,
          n: expectedN,
        },
      ];
    }),
  ) as Report["perClass"];

  /*
   * The two errors are not worth the same, which is why they are counted
   * separately rather than folded into one accuracy figure.
   *
   * A false broken sends an alert about nothing. Do it twice and the alerts
   * get muted, after which every later finding is lost too — so one false
   * positive costs more than one missed detection.
   *
   * A missed broken is the failure the product exists to prevent, and it is
   * silent: nobody can tell from the dashboard that it happened.
   */
  const falseBroken = rows.filter((r) => r.actual === "broken" && r.expected !== "broken").length;
  const missedBroken = rows.filter((r) => r.expected === "broken" && r.actual !== "broken").length;

  // Only measured on correct verdicts. A right answer from the wrong passage
  // is luck, and luck counted as skill will survive a prompt change that
  // breaks it.
  const grounded = correct.filter(
    (r) =>
      r.expectedEvidence.length === 0 ||
      r.expectedEvidence.some((id) => r.actualEvidence.includes(id)),
  ).length;

  return {
    n: rows.length,
    accuracy: rows.length === 0 ? 0 : correct.length / rows.length,
    confusion,
    perClass,
    falseBroken,
    missedBroken,
    groundedness: correct.length === 0 ? 0 : grounded / correct.length,
  };
}

export function formatReport(r: Report): string {
  const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
  const pad = (s: string, n: number) => s.padEnd(n);

  const lines: string[] = [""];
  lines.push(`  ${r.n} labelled examples · ${pct(r.accuracy)} exact match`);
  lines.push("");
  lines.push(`  ${pad("expected \\ actual", 20)}${LABELS.map((l) => pad(l.slice(0, 7), 9)).join("")}`);
  for (const row of LABELS) {
    lines.push(`  ${pad(row, 20)}${LABELS.map((c) => pad(String(r.confusion[row][c]), 9)).join("")}`);
  }
  lines.push("");
  for (const l of LABELS) {
    const c = r.perClass[l];
    lines.push(
      `  ${pad(l, 20)}recall ${pad(pct(c.recall), 9)}precision ${pad(pct(c.precision), 9)}n=${c.n}`,
    );
  }
  lines.push("");
  lines.push(`  false broken   ${r.falseBroken}   (alerts about nothing — these mute the channel)`);
  lines.push(`  missed broken  ${r.missedBroken}   (silent misses — the failure this exists to prevent)`);
  lines.push(`  groundedness   ${pct(r.groundedness)}   (right verdicts that cited the right passage)`);
  lines.push("");
  return lines.join("\n");
}
