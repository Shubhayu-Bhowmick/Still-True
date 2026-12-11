import type { DashboardAssumption } from "@/lib/db/queries";
import { StatusLabel, type Status } from "../../ui";

export interface DashboardData {
  project: { name: string; description: string; stack: string[] };
  assumptions: DashboardAssumption[];
  latestRun: {
    startedAt: Date;
    status: string;
    coverage: number | null;
  } | null;
  pending: { assumptionId: string }[];
}

const EXPLAIN: Record<string, string> = {
  no_evidence: "Nothing in the documentation speaks to this.",
  fetch_failed:
    "The documentation could not be searched on the last run. This says nothing about the statement.",
  provider_unavailable:
    "The check itself failed on the last run. This says nothing about the statement.",
  conflicting_sources: "Two sources disagree and neither replaces the other.",
};

// Worst first. A list sorted alphabetically makes you hunt for the one row
// that needs you, which is the only thing the page was built to surface.
const ORDER: Status[] = [
  "broken",
  "contested",
  "unverifiable",
  "proposed",
  "holding",
];

/**
 * A statement is stored as holding from the moment it is approved, before any
 * run has looked at it. Showing that as "Holding" would claim a check that
 * never happened, so a row with no verdict yet is shown as not checked.
 */
const shown = (a: DashboardAssumption): Status =>
  a.status === "holding" && a.reason === null ? "proposed" : a.status;

export function Dashboard({ data }: { data: DashboardData }) {
  const { project, assumptions, latestRun, pending } = data;
  const pendingIds = new Set(pending.map((p) => p.assumptionId));

  const rows = assumptions
    .map((a) => ({ a, status: shown(a) }))
    .sort(
      (x, y) =>
        ORDER.indexOf(x.status) - ORDER.indexOf(y.status) ||
        x.a.component.localeCompare(y.a.component) ||
        x.a.statement.localeCompare(y.a.statement),
    );

  const count = (s: Status) => rows.filter((r) => r.status === s).length;
  const total = rows.length;
  const needsYou = count("broken") + count("contested");
  const changing = rows.filter((r) => pendingIds.has(r.a.id)).length;

  const headline = !latestRun
    ? "Not checked yet"
    : needsYou > 0
      ? `${needsYou} of ${total} ${needsYou === 1 ? "needs" : "need"} a look`
      : count("holding") === total
        ? `All ${total} still true`
        : `${count("holding")} of ${total} still true`;

  const summary = !latestRun
    ? "These statements are saved. They are first checked on the next nightly run."
    : [
        `Last checked ${fmt(latestRun.startedAt)}.`,
        count("unverifiable") > 0 &&
          `${count("unverifiable")} could not be confirmed from the documentation.`,
        changing > 0 &&
          `${changing} changed on the last run and will be confirmed by the next one.`,
        latestRun.status === "degraded" &&
          `Only ${pct(latestRun.coverage)} of checks completed, so treat this run with caution.`,
      ]
        .filter(Boolean)
        .join(" ");

  return (
    <>
      <section className="border-b border-rule bg-surface">
        <div className="mx-auto w-full max-w-5xl px-6 py-12 sm:px-10 sm:py-16">
          <p className="max-w-2xl leading-relaxed text-ink-2">
            {project.description || project.name}
          </p>
          <h1 className="mt-4 font-serif text-4xl font-medium leading-tight tracking-tight sm:text-5xl">
            {headline}
          </h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-ink-2">
            {summary}
          </p>
        </div>
      </section>

      <section className="mx-auto w-full max-w-5xl px-6 py-10 sm:px-10">
        <ul className="overflow-hidden rounded-lg border border-rule bg-surface">
          {rows.map(({ a, status }) => (
            <Row
              key={a.id}
              a={a}
              status={status}
              changing={pendingIds.has(a.id)}
            />
          ))}
        </ul>

        <p className="mt-8 max-w-2xl text-sm leading-relaxed text-ink-3">
          This link is the only key to this watch list. Anyone who has it can
          read this page, so share it the way you would share a document link.
        </p>
      </section>
    </>
  );
}

function Row({
  a,
  status,
  changing,
}: {
  a: DashboardAssumption;
  status: Status;
  changing: boolean;
}) {
  return (
    <li className="grid gap-x-6 gap-y-2 border-b border-rule px-5 py-5 last:border-b-0 sm:grid-cols-[9.5rem_1fr_auto] sm:items-baseline sm:px-7">
      <StatusLabel status={status} />

      <div className="min-w-0">
        <p className={`statement ${status === "broken" ? "struck" : ""}`}>
          {a.statement}
        </p>

        {changing && (
          <p className="mt-2 text-sm font-medium text-watch">
            Changed on the last run. The next run confirms it or clears it.
          </p>
        )}
        {status !== "proposed" && (
          <p className="mt-2 max-w-2xl leading-relaxed text-ink-2">
            {reasonFor(a)}
          </p>
        )}

        {/* The passages that produced the verdict. Without them a wrong
            verdict looks exactly like a right one. */}
        {a.evidence.length > 0 && (
          <details className="mt-3">
            <summary className="link cursor-pointer text-sm">
              Show the{" "}
              {a.evidence.length === 1
                ? "passage"
                : `${a.evidence.length} passages`}{" "}
              it read
            </summary>
            <div className="mt-3 space-y-3">
              {a.evidence.map((e, i) => (
                <figure key={i} className="rounded-md bg-wash px-4 py-3">
                  <blockquote className="whitespace-pre-wrap break-words font-mono text-[0.8rem] leading-relaxed text-ink-2">
                    {e.content.slice(0, 700)}
                    {e.content.length > 700 ? "…" : ""}
                  </blockquote>
                  <figcaption className="mt-2 text-sm">
                    <a
                      href={e.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="link break-all"
                    >
                      {e.url.replace(/^https?:\/\//, "")}
                    </a>
                  </figcaption>
                </figure>
              ))}
            </div>
          </details>
        )}
      </div>

      <span className="chip justify-self-start">{a.component}</span>
    </li>
  );
}

/**
 * When the check itself failed, say so in plain words. The stored rationale
 * for those rows is an error string, which is for the log and not the page.
 */
function reasonFor(a: DashboardAssumption): string {
  if (a.reason === "fetch_failed" || a.reason === "provider_unavailable")
    return EXPLAIN[a.reason];
  return a.rationale || (a.reason ? (EXPLAIN[a.reason] ?? "") : "");
}

const fmt = (d: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(d) + " UTC";

const pct = (n: number | null) =>
  n === null ? "some" : `${Math.round(n * 100)}%`;
