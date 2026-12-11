import Link from "next/link";
import type { CSSProperties } from "react";

const REPO = "https://github.com/Shubhayu-Bhowmick/Still-True";

const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

const STATES = [
  {
    name: "holding",
    colour: "text-holding",
    line: "Evidence retrieved, and it supports the statement.",
  },
  {
    name: "broken",
    colour: "text-broken",
    line: "Evidence retrieved, and it contradicts the statement. You have been told something.",
  },
  {
    name: "unverifiable",
    colour: "text-watch",
    line: "Nothing contradicts it. The sentence that supported it is simply gone, and nothing replaced it.",
  },
  {
    name: "contested",
    colour: "text-watch",
    line: "Two sources disagree and neither supersedes the other. Picking a winner would be guessing.",
  },
];

export default function Home() {
  return (
    <>
      <header className="mx-auto w-full max-w-5xl px-6 pt-8 sm:px-10">
        <nav className="flex items-center justify-between">
          <span className="font-mono text-sm tracking-tight">still&#8202;true</span>
          <a
            href={REPO}
            className="font-mono text-sm text-ink-2 underline decoration-rule underline-offset-4 transition hover:text-ink hover:decoration-ink"
          >
            GitHub
          </a>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 sm:px-10">
        <section className="pt-20 pb-24 sm:pt-28">
          <p className="eyebrow rise">A standing sanity check</p>
          <h1
            className="rise mt-6 max-w-3xl text-[clamp(2.4rem,5.4vw,4.2rem)] font-extrabold leading-[1.04] tracking-[-0.03em]"
            style={delay(60)}
          >
            You already believe things about your stack that stopped being true.
          </h1>
          <p
            className="rise mt-7 max-w-xl text-lg leading-relaxed text-ink-2"
            style={delay(140)}
          >
            A free tier gets cut. A default changes. A sentence is quietly deleted from a
            documentation page with no changelog entry. None of it throws at the moment it
            happens — you find out days later from a 429, a timeout, or a number that was
            wrong all along.
          </p>
          <p
            className="rise mt-5 max-w-xl text-lg leading-relaxed text-ink-2"
            style={delay(200)}
          >
            Still True holds the list of things your project assumes, re-checks each one
            against live sources, and tells you the moment one stops holding.
          </p>

          <div className="rise mt-10 flex flex-wrap items-center gap-4" style={delay(280)}>
            <Link
              href="/start"
              className="rounded-full bg-ink px-6 py-3 text-sm font-semibold text-paper transition hover:opacity-90"
            >
              Describe your stack
            </Link>
            <a
              href={REPO}
              className="rounded-full border border-rule px-6 py-3 text-sm font-semibold transition hover:border-ink/40"
            >
              Read the source
            </a>
            <a
              href="#how"
              className="text-sm font-semibold text-ink-2 underline underline-offset-4 transition hover:text-ink"
            >
              How it works
            </a>
          </div>
        </section>

        <section className="rise pb-28" style={delay(360)}>
          <p className="eyebrow">What it looks like when it catches one</p>
          <div className="mt-6 overflow-hidden rounded-2xl border border-rule bg-surface">
            <div className="flex flex-wrap items-center gap-3 border-b border-rule px-6 py-4 sm:px-8">
              <span className="chip text-broken">broken</span>
              <span className="font-mono text-sm text-ink-2">gemini-3.8-flash</span>
              <span className="ml-auto font-mono text-xs text-ink-3">
                held since 3 Oct &middot; broke 10 Dec
              </span>
            </div>
            <div className="px-6 py-7 sm:px-8">
              <p className="text-xl leading-snug sm:text-2xl">
                Gemini&rsquo;s free tier allows at least 100 requests per day
              </p>
              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                <div className="rounded-xl bg-paper px-5 py-4">
                  <p className="font-mono text-xs text-ink-3">the documentation says</p>
                  <p className="mt-2 text-3xl font-semibold tabular-nums">250</p>
                  <p className="mt-1 font-mono text-xs text-ink-3">unchanged since 3 Oct</p>
                </div>
                <div className="rounded-xl bg-paper px-5 py-4">
                  <p className="font-mono text-xs text-ink-3">a 429 response says</p>
                  <p className="mt-2 text-3xl font-semibold tabular-nums text-broken">20</p>
                  <p className="mt-1 font-mono text-xs text-ink-3">observed 10 Dec</p>
                </div>
              </div>
              <p className="mt-6 text-sm leading-relaxed text-ink-2">
                Both sources are live. Neither is lying. A table has to pick one and be
                wrong half the time — so this shows you both, with their dates, and says
                plainly that they disagree.
              </p>
            </div>
          </div>
        </section>

        <section className="rule py-20">
          <p className="eyebrow">Four states, and the fourth is the point</p>
          <div className="mt-10 grid gap-x-12 gap-y-9 sm:grid-cols-2">
            {STATES.map((s) => (
              <div key={s.name}>
                <span className={`chip ${s.colour}`}>{s.name}</span>
                <p className="mt-4 leading-relaxed text-ink-2">{s.line}</p>
              </div>
            ))}
          </div>
          <p className="mt-12 max-w-2xl text-lg leading-relaxed">
            <span className="font-semibold">
              Unverifiable is not a softer kind of broken.
            </span>{" "}
            Broken means a source now says otherwise. Unverifiable means the ground your
            belief stood on is gone — it may still be true, but there is no longer any
            reason to think so. A monitor that reports only contradictions calls that
            all clear.
          </p>
        </section>

        <section id="how" className="rule py-20">
          <p className="eyebrow">How it works</p>
          <ol className="mt-10 grid gap-10 sm:grid-cols-3">
            {[
              {
                n: "01",
                h: "Declare your stack",
                p: "Your dependencies, and a sentence about what the project does. The second part matters more — a lockfile says what you use, not what you are relying on.",
              },
              {
                n: "02",
                h: "An agent proposes what to watch",
                p: "It turns your stack into falsifiable statements. You keep, edit or discard each one, because an alert about something nobody endorsed is how a channel gets muted.",
              },
              {
                n: "03",
                h: "Each one is re-checked, alone",
                p: "One verifier per statement, each doing its own retrieval and seeing nothing of the others, so they cannot anchor on each other&rsquo;s conclusions.",
              },
            ].map((step) => (
              <li key={step.n}>
                <span className="font-mono text-xs text-ink-3">{step.n}</span>
                <h3 className="mt-3 text-lg font-semibold">{step.h}</h3>
                <p
                  className="mt-3 leading-relaxed text-ink-2"
                  dangerouslySetInnerHTML={{ __html: step.p }}
                />
              </li>
            ))}
          </ol>
        </section>

        <section className="rule py-20">
          <p className="eyebrow">What it will not do</p>
          <div className="mt-8 max-w-2xl space-y-5 text-lg leading-relaxed text-ink-2">
            <p>
              <span className="font-semibold text-ink">It does not guess.</span> If
              retrieval finds nothing that speaks to a statement, the answer is
              unverifiable and the reason is recorded. It will not hand thin context to a
              model and let it improvise a confident verdict.
            </p>
            <p>
              <span className="font-semibold text-ink">It does not alert twice.</span> A
              statement broken for nine days produces no alert on day nine. It produced
              one on day one. Notifications are for transitions; the dashboard is for
              state.
            </p>
            <p>
              <span className="font-semibold text-ink">It does not trust itself.</span>{" "}
              Every verdict records what was retrieved and which model answered, and the
              whole run replays byte-identically from stored inputs. A verdict that cannot
              be reproduced cannot be debugged, and an alert you cannot debug is one you
              eventually ignore.
            </p>
          </div>
        </section>
      </main>

      <footer className="rule mx-auto mt-12 w-full max-w-5xl px-6 py-10 sm:px-10">
        <div className="flex flex-wrap items-center justify-between gap-4 font-mono text-xs text-ink-3">
          <span>still true &middot; MIT</span>
          <a href={REPO} className="transition hover:text-ink">
            github.com/Shubhayu-Bhowmick/Still-True
          </a>
        </div>
      </footer>
    </>
  );
}
