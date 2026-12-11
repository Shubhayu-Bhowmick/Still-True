"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "next/link";

interface Proposed {
  statement: string;
  component: string;
  why: string;
}

type Phase = "asking" | "thinking" | "reviewing" | "saving";

export default function Start() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("asking");
  const [input, setInput] = useState("");
  const [description, setDescription] = useState("");
  const [proposed, setProposed] = useState<Proposed[]>([]);
  const [kept, setKept] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  async function propose() {
    const text = input.trim();
    if (text.length < 10) {
      setError("A sentence or two about the project, with the versions you are on.");
      return;
    }
    setError(null);
    setPhase("thinking");
    setDescription(text);

    try {
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ description: text, stack: extractStack(text) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "could not plan");
      const list: Proposed[] = data.assumptions ?? [];
      if (list.length === 0) throw new Error("nothing falsifiable found in that — try naming the services and versions");
      setProposed(list);
      setKept(new Set(list.map((_, i) => i)));
      setPhase("reviewing");
    } catch (err) {
      setError(err instanceof Error ? err.message : "something went wrong");
      setPhase("asking");
    }
  }

  async function save() {
    setPhase("saving");
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: description.split(/[.\n]/)[0].slice(0, 80),
          description,
          stack: extractStack(description),
          assumptions: proposed.filter((_, i) => kept.has(i)),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "could not save");
      router.push(`/p/${data.slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "something went wrong");
      setPhase("reviewing");
    }
  }

  return (
    <main className="min-h-screen bg-paper text-ink">
      <header className="border-b border-rule">
        <div className="mx-auto flex max-w-3xl items-baseline justify-between px-6 py-5">
          <Link href="/" className="font-medium tracking-tight">Still True</Link>
          <span className="eyebrow text-ink-3">new project</span>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-6 py-14">
        {/* The turn the user has just taken, kept on screen so the review
            stage reads as a reply rather than a form appearing from nowhere. */}
        {description && (
          <div className="mb-10 rise">
            <p className="eyebrow mb-2 text-ink-3">you said</p>
            <p className="border-l-2 border-rule pl-4 text-[15px] leading-relaxed text-ink-2">
              {description}
            </p>
          </div>
        )}

        {phase === "asking" && (
          <div className="rise">
            <h1 className="text-3xl leading-tight tracking-tight sm:text-4xl">
              What are you building?
            </h1>
            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink-2">
              Name the services and the versions you are on. The more specific you are,
              the more falsifiable the statements will be — and a statement that cannot
              be proved wrong cannot be watched.
            </p>

            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) propose();
              }}
              rows={5}
              autoFocus
              placeholder="A Next.js 16 app on Vercel. Neon Postgres with pgvector, Drizzle for the schema. Inference through Groq on the free tier, and I send mail with Resend."
              className="mt-8 w-full resize-none rounded-sm border border-rule bg-white px-4 py-3 text-[15px] leading-relaxed text-ink outline-none placeholder:text-ink-3 focus:border-ink-3"
            />

            <div className="mt-4 flex items-center gap-4">
              <button
                onClick={propose}
                className="rounded-sm bg-ink px-5 py-2.5 text-sm text-paper transition-opacity hover:opacity-85"
              >
                Propose what to watch
              </button>
              <span className="text-xs text-ink-3">⌘↵</span>
            </div>
          </div>
        )}

        {phase === "thinking" && (
          <div className="rise">
            <p className="eyebrow text-ink-3">reading your stack</p>
            <p className="mt-3 text-[15px] text-ink-2">
              Working out which claims are worth watching, and which cannot be checked.
            </p>
          </div>
        )}

        {(phase === "reviewing" || phase === "saving") && (
          <div className="rise">
            <p className="eyebrow text-ink-3">proposed</p>
            <h2 className="mt-2 text-2xl leading-tight tracking-tight">
              {kept.size} of {proposed.length} will be watched
            </h2>
            <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-2">
              Drop anything you do not actually depend on. A watch list you did not
              agree with is one you will mute, and a muted monitor is worse than none —
              somebody still believes they are covered.
            </p>

            <ul className="mt-9 divide-y divide-rule border-y border-rule">
              {proposed.map((a, i) => {
                const on = kept.has(i);
                return (
                  <li key={i} className="py-5">
                    <label className="flex cursor-pointer items-start gap-4">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const next = new Set(kept);
                          if (on) next.delete(i);
                          else next.add(i);
                          setKept(next);
                        }}
                        className="mt-1.5 h-4 w-4 shrink-0 accent-ink"
                      />
                      <span className={on ? "" : "opacity-40"}>
                        <span className="block text-[15px] leading-relaxed">{a.statement}</span>
                        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="chip">{a.component}</span>
                          <span className="text-[13px] leading-relaxed text-ink-3">{a.why}</span>
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                onClick={save}
                disabled={kept.size === 0 || phase === "saving"}
                className="rounded-sm bg-ink px-5 py-2.5 text-sm text-paper transition-opacity hover:opacity-85 disabled:opacity-35"
              >
                {phase === "saving" ? "Saving…" : `Watch these ${kept.size}`}
              </button>
              <button
                onClick={() => { setPhase("asking"); setProposed([]); }}
                className="text-sm text-ink-2 underline underline-offset-4 hover:text-ink"
              >
                Describe it differently
              </button>
            </div>
          </div>
        )}

        {error && (
          <p className="mt-6 text-[14px] text-broken">{error}</p>
        )}
      </div>
    </main>
  );
}

/**
 * A cheap first pass at the stack, used only to give the planner a hint.
 * Deliberately not a parser — the description is the real input, and anything
 * missed here the model still sees in full.
 */
function extractStack(text: string): string[] {
  const matches = text.match(/[A-Za-z][A-Za-z0-9.+-]*\s*v?\d+(?:\.\d+)*/g) ?? [];
  return [...new Set(matches.map((m) => m.trim()))].slice(0, 30);
}
