import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import { loadProject, type DashboardAssumption } from "@/lib/db/queries";

export const metadata: Metadata = {
  title: "Project · Still True",
  // The slug is the only credential. Keeping these pages out of indexes is
  // the difference between an unguessable link and a published one.
  robots: { index: false, follow: false },
};

const LABEL: Record<string, string> = {
  holding: "holding",
  broken: "broken",
  unverifiable: "unverifiable",
  contested: "contested",
  proposed: "awaiting approval",
};

const TONE: Record<string, string> = {
  holding: "text-holding",
  broken: "text-broken",
  unverifiable: "text-ink-3",
  contested: "text-watch",
  proposed: "text-ink-3",
};

const EXPLAIN: Record<string, string> = {
  no_evidence: "Nothing in the documentation speaks to this any more.",
  fetch_failed: "The page could not be read on the last run.",
  provider_unavailable: "The check itself failed, not the claim.",
  conflicting_sources: "Two sources disagree and neither supersedes the other.",
};

/**
 * The shell prerenders; the verdicts stream in behind a Suspense boundary.
 *
 * Under Cache Components an uncached read already runs at request time, so
 * there is no `force-dynamic` to set — the boundary is what lets the page
 * paint before the database answers, instead of holding a blank response
 * until every row is in hand.
 */
export default function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="border-b border-rule">
        <div className="mx-auto flex max-w-4xl items-baseline justify-between px-6 py-5">
          <Link href="/" className="font-medium tracking-tight">Still True</Link>
        </div>
      </header>
      <Suspense fallback={<Skeleton />}>
        <Body params={params} />
      </Suspense>
    </main>
  );
}

function Skeleton() {
  return (
    <section className="border-b border-rule">
      <div className="mx-auto max-w-4xl px-6 py-14">
        <p className="eyebrow text-ink-3">watching</p>
        <p className="mt-5 text-[15px] text-ink-2">Reading the last run&rsquo;s verdicts&hellip;</p>
      </div>
    </section>
  );
}

async function Body({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await loadProject(slug);
  if (!data) notFound();

  const { project, assumptions, latestRun, pending } = data;
  const pendingIds = new Set(pending.map((p) => p.assumptionId));

  // Worst first. A dashboard sorted alphabetically makes you hunt for the one
  // thing that needs you, which is the only thing it was built to surface.
  const order = ["broken", "contested", "unverifiable", "proposed", "holding"];
  const sorted = [...assumptions].sort(
    (a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.statement.localeCompare(b.statement),
  );
  const count = (s: string) => assumptions.filter((a) => a.status === s).length;
  const needsYou = count("broken") + count("contested");

  return (
    <>
      <section className="border-b border-rule">
        <div className="mx-auto max-w-4xl px-6 py-14">
          <p className="eyebrow text-ink-3">watching</p>
          <h1 className="mt-3 max-w-2xl text-3xl leading-tight tracking-tight sm:text-[2.6rem]">
            {needsYou > 0
              ? `${needsYou} ${needsYou === 1 ? "thing needs" : "things need"} your attention`
              : assumptions.length > 0 && latestRun
                ? "Everything checked is still true"
                : "Nothing checked yet"}
          </h1>
          <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-ink-2">
            {latestRun
              ? `Last checked ${fmt(latestRun.startedAt)}${
                  latestRun.status === "degraded"
                    ? ` · ${pct(latestRun.coverage)} coverage, so notifications were held`
                    : ""
                }.`
              : "The first run has not happened yet. These statements are recorded, not yet verified."}
          </p>

          <dl className="mt-10 flex flex-wrap gap-x-10 gap-y-4">
            {order.map((s) =>
              count(s) > 0 ? (
                <div key={s}>
                  <dt className="eyebrow text-ink-3">{LABEL[s]}</dt>
                  <dd className={`mt-1 text-2xl tabular-nums ${TONE[s]}`}>{count(s)}</dd>
                </div>
              ) : null,
            )}
          </dl>
        </div>
      </section>

      <section className="mx-auto max-w-4xl px-6 py-12">
        <ul className="divide-y divide-rule border-y border-rule">
          {sorted.map((a) => (
            <Row key={a.id} a={a} watching={pendingIds.has(a.id)} />
          ))}
        </ul>

        <p className="mt-10 max-w-xl text-[13px] leading-relaxed text-ink-3">
          Every verdict above was written by a run, not by this page. Nothing is being
          asked of a model while you read — which is why two people opening this link
          see the same thing, and why it is honest to show the evidence underneath.
        </p>
      </section>

      <footer className="border-t border-rule">
        <div className="mx-auto max-w-4xl px-6 py-8">
          <p className="text-[13px] text-ink-3">
            {project.stack.length} declared &middot; this link is the only key to this
            project. Anyone with it can read this page.
          </p>
        </div>
      </footer>
    </>
  );
}

function Row({ a, watching }: { a: DashboardAssumption; watching: boolean }) {
  return (
    <li className="py-6">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
        <span className={`eyebrow ${TONE[a.status]}`}>{LABEL[a.status]}</span>
        {watching && <span className="eyebrow text-watch">· change seen once, confirming</span>}
        <span className="chip ml-auto">{a.component}</span>
      </div>

      <p className="mt-3 text-[15px] leading-relaxed">{a.statement}</p>

      {a.rationale && (
        <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{a.rationale}</p>
      )}
      {a.reason && EXPLAIN[a.reason] && (
        <p className="mt-2 text-[13px] text-ink-3">{EXPLAIN[a.reason]}</p>
      )}

      {/* The quoted documentation that produced the verdict. Without this a
          wrong verdict is indistinguishable from a right one, and the whole
          page becomes something you either believe or ignore. */}
      {a.evidence.length > 0 && (
        <details className="mt-3 group">
          <summary className="cursor-pointer list-none text-[13px] text-ink-3 underline underline-offset-4 hover:text-ink-2">
            {a.evidence.length} passage{a.evidence.length === 1 ? "" : "s"} it read
          </summary>
          <div className="mt-3 space-y-3">
            {a.evidence.map((e, i) => (
              <blockquote key={i} className="border-l-2 border-rule pl-4">
                <a
                  href={e.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="eyebrow text-ink-3 underline underline-offset-4 hover:text-ink-2"
                >
                  {e.sourceKey}
                </a>
                <p className="mt-1.5 whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-ink-2">
                  {e.content.slice(0, 600)}
                  {e.content.length > 600 ? "…" : ""}
                </p>
              </blockquote>
            ))}
          </div>
        </details>
      )}
    </li>
  );
}

const fmt = (d: Date | null) =>
  d
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
      }).format(d) + " UTC"
    : "never";

const pct = (n: number | null) => (n === null ? "unknown" : `${Math.round(n * 100)}%`);
