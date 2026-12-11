import Link from "next/link";
import { Mark, REPO, SiteHeader, StatusLabel, type Status } from "./ui";

const EXAMPLE: { status: Status; statement: string; component: string }[] = [
  {
    status: "holding",
    statement: "Groq returns HTTP 429 when a rate limit is exceeded.",
    component: "groq",
  },
  {
    status: "holding",
    statement: "Gemini's free tier has no spend-based rate limit.",
    component: "gemini",
  },
  {
    status: "holding",
    statement:
      "Drizzle has native support for PostgreSQL through the node-postgres driver.",
    component: "drizzle",
  },
];

const OUTCOMES: { status: Status; line: string }[] = [
  {
    status: "holding",
    line: "The documentation was read, and it still says this.",
  },
  {
    status: "broken",
    line: "The documentation was read, and it now says something else.",
  },
  {
    status: "unverifiable",
    line: "Nothing contradicts it, but the passage that supported it is gone.",
  },
  {
    status: "contested",
    line: "Two sources for the same product disagree, and neither replaces the other.",
  },
];

const STEPS = [
  {
    h: "Describe your stack",
    p: "A sentence or two about what you are building and which services it runs on.",
  },
  {
    h: "It reads the documentation",
    p: "Still True reads the current docs for those services and writes down the specific facts your project leans on, with the figures copied from the page.",
  },
  {
    h: "Keep what you rely on",
    p: "You see every proposed statement and drop the ones that do not matter to you. Nothing is watched that you did not agree to.",
  },
  {
    h: "Each one is re-checked every night",
    p: "Each statement is verified on its own, against its own product's pages. A change is recorded once a second run agrees with the first.",
  },
];

export default function Home() {
  return (
    <>
      <SiteHeader />

      <main className="mx-auto w-full max-w-5xl flex-1 px-6 sm:px-10">
        <section className="pt-16 sm:pt-24">
          <h1 className="max-w-4xl font-serif text-[clamp(2.5rem,5.6vw,4.4rem)] font-medium leading-[1.05] tracking-[-0.02em]">
            You already believe things about your stack that stopped being true.
          </h1>
          <p className="mt-7 max-w-2xl text-lg leading-relaxed text-ink-2">
            A free tier gets cut. A default changes. A page moves. None of it
            throws an error when it happens. Still True keeps a list of the
            documented facts your project depends on, re-reads the documentation
            every night, and shows you which ones no longer hold.
          </p>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <Link href="/start" className="btn">
              Describe your stack
            </Link>
            <a href={REPO} className="btn-quiet">
              Read the source
            </a>
          </div>
        </section>

        <section className="pt-16 pb-24 sm:pt-20" aria-labelledby="example">
          <div className="overflow-hidden rounded-lg border border-rule bg-surface">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule bg-wash px-5 py-3 sm:px-7">
              <h2 id="example" className="text-sm font-medium text-ink-2">
                A watch list, after one night
              </h2>
              <p className="text-sm text-ink-3">Example rows</p>
            </div>

            <ul>
              {EXAMPLE.map((row) => (
                <li
                  key={row.statement}
                  className="grid gap-x-6 gap-y-2 border-b border-rule px-5 py-5 sm:grid-cols-[9.5rem_1fr_auto] sm:items-baseline sm:px-7"
                >
                  <StatusLabel status={row.status} />
                  <p className="statement">{row.statement}</p>
                  <span className="chip justify-self-start">
                    {row.component}
                  </span>
                </li>
              ))}

              <li className="grid gap-x-6 gap-y-2 px-5 py-5 sm:grid-cols-[9.5rem_1fr_auto] sm:items-baseline sm:px-7">
                <StatusLabel status="moved" />
                <div>
                  <p className="statement">
                    <span className="strike-draw">
                      Gemini&rsquo;s rate limits are published at
                      ai.google.dev/gemini-api/docs/rate-limits.
                    </span>
                  </p>
                  <p className="mt-3 max-w-2xl leading-relaxed text-ink-2">
                    That address now redirects to{" "}
                    <span className="font-mono text-[0.9em] text-ink">
                      aistudio.google.com/docs/rate-limits.md
                    </span>
                    . The request still ends in 200 OK, so nothing that only
                    checks the status code would notice.
                  </p>
                </div>
                <span className="chip justify-self-start">gemini</span>
              </li>
            </ul>
          </div>

          <p className="mt-5 max-w-2xl leading-relaxed text-ink-2">
            The last row happened. On 11 December 2026, while this project was
            being built, one of its own four sources moved to a different site.
            The old address redirected quietly, and the first run reported the
            page as read. It had read an empty app shell.
          </p>
        </section>

        <section className="rule py-20" aria-labelledby="outcomes">
          <h2
            id="outcomes"
            className="font-serif text-3xl font-medium tracking-tight"
          >
            Four outcomes
          </h2>
          <dl className="mt-10 grid gap-x-14 gap-y-9 sm:grid-cols-2">
            {OUTCOMES.map((o) => (
              <div key={o.status}>
                <dt>
                  <StatusLabel status={o.status} />
                </dt>
                <dd className="mt-2 text-lg leading-relaxed text-ink-2">
                  {o.line}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-12 max-w-2xl text-lg leading-relaxed">
            <span className="font-semibold">
              Unverifiable is not a softer kind of broken.
            </span>{" "}
            Broken means a source now says otherwise. Unverifiable means the
            ground the belief stood on is gone. It may still be true, but there
            is no longer a reason to think so, and a monitor that only reports
            contradictions would call that all clear.
          </p>
        </section>

        <section
          id="how"
          className="rule scroll-mt-8 py-20"
          aria-labelledby="how-title"
        >
          <h2
            id="how-title"
            className="font-serif text-3xl font-medium tracking-tight"
          >
            How it works
          </h2>
          <ol className="mt-10 grid gap-x-14 gap-y-10 sm:grid-cols-2">
            {STEPS.map((step, i) => (
              <li key={step.h} className="grid grid-cols-[2.25rem_1fr] gap-x-2">
                <span
                  className="font-serif text-2xl leading-7 text-ink-3"
                  aria-hidden
                >
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-lg font-semibold leading-7">{step.h}</h3>
                  <p className="mt-2 leading-relaxed text-ink-2">{step.p}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="rule py-20" aria-labelledby="limits">
          <h2
            id="limits"
            className="font-serif text-3xl font-medium tracking-tight"
          >
            What it will not do
          </h2>
          <div className="mt-8 max-w-2xl space-y-6 text-lg leading-relaxed text-ink-2">
            <p>
              <span className="font-semibold text-ink">It does not guess.</span>{" "}
              If nothing in the documentation speaks to a statement, the answer
              is unverifiable and the reason is recorded. The model is never
              asked to judge a claim against pages that do not cover it.
            </p>
            <p>
              <span className="font-semibold text-ink">
                It does not judge one product by another&rsquo;s pages.
              </span>{" "}
              A statement about Groq is checked against Groq&rsquo;s
              documentation only. Another vendor&rsquo;s limits are not weak
              evidence; they are the wrong evidence.
            </p>
            <p>
              <span className="font-semibold text-ink">
                It does not hide its working.
              </span>{" "}
              Every verdict keeps the passages it read and a link to the page
              they came from, so a wrong verdict can be seen to be wrong.
            </p>
          </div>

          <div className="mt-12 flex flex-wrap items-center gap-3">
            <Link href="/start" className="btn">
              Describe your stack
            </Link>
            <span className="text-ink-3">
              No account. You get a private link to your list.
            </span>
          </div>
        </section>
      </main>

      <footer className="border-t border-rule">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-ink-3 sm:px-10">
          <span className="inline-flex items-center gap-2">
            <span className="text-holding">
              <Mark status="holding" />
            </span>
            Still True, MIT licensed
          </span>
          <a href={REPO} className="hover:text-ink">
            github.com/Shubhayu-Bhowmick/Still-True
          </a>
        </div>
      </footer>
    </>
  );
}
