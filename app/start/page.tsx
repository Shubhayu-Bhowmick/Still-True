"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SiteHeader } from "../ui";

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
      setError(
        "Write a sentence or two about the project and the services it uses.",
      );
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
      if (!res.ok)
        throw new Error(
          data.error ?? "The watch list could not be proposed. Try again.",
        );
      const list: Proposed[] = data.assumptions ?? [];
      if (list.length === 0)
        throw new Error(
          "Nothing to watch was found for that. Name the services you use, such as Groq, Gemini, Neon or Drizzle.",
        );
      setProposed(list);
      setKept(new Set(list.map((_, i) => i)));
      setPhase("reviewing");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong. Try again.",
      );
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
      if (!res.ok)
        throw new Error(
          data.error ?? "The watch list could not be saved. Try again.",
        );
      router.push(`/p/${data.slug}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Something went wrong. Try again.",
      );
      setPhase("reviewing");
    }
  }

  return (
    <>
      <SiteHeader action={false} />
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-14 sm:px-10 sm:py-20">
        {phase === "asking" && (
          <div>
            <h1 className="font-serif text-4xl font-medium leading-tight tracking-tight sm:text-5xl">
              What are you building?
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-2">
              Name the services your project runs on. Still True reads their
              current documentation and proposes the facts worth watching.
            </p>

            <label
              htmlFor="stack"
              className="mt-10 block text-sm font-medium text-ink-2"
            >
              Your project and its stack
            </label>
            <textarea
              id="stack"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) propose();
              }}
              rows={5}
              autoFocus
              placeholder="Inference through Groq and Gemini on the free tier, Neon Postgres with Drizzle."
              className="mt-2 w-full resize-none rounded-md border border-rule bg-surface px-4 py-3 text-lg leading-relaxed text-ink placeholder:text-ink-3 focus:border-pen focus:outline-none"
            />

            <div className="mt-5 flex flex-wrap items-center gap-4">
              <button onClick={propose} className="btn">
                Propose a watch list
              </button>
              <span className="text-sm text-ink-3">
                or press Ctrl / ⌘ + Enter
              </span>
            </div>

            <p className="mt-10 max-w-xl text-sm leading-relaxed text-ink-3">
              Documentation is currently loaded for Groq, Gemini, Neon and
              Drizzle. Statements about anything else cannot be checked yet, so
              none are proposed.
            </p>
          </div>
        )}

        {phase !== "asking" && (
          <div className="mb-10 border-l-2 border-pen pl-4">
            <p className="text-sm font-medium text-ink-3">Your project</p>
            <p className="mt-1 leading-relaxed text-ink-2">{description}</p>
          </div>
        )}

        {phase === "thinking" && (
          <div role="status">
            <h1 className="font-serif text-3xl font-medium tracking-tight">
              Reading the documentation
            </h1>
            <p className="mt-3 max-w-xl text-lg leading-relaxed text-ink-2">
              Finding the documented facts your project depends on. This takes a
              few seconds.
            </p>
          </div>
        )}

        {(phase === "reviewing" || phase === "saving") && (
          <div>
            <h1 className="font-serif text-3xl font-medium tracking-tight sm:text-4xl">
              Keep the ones you rely on
            </h1>
            <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-2">
              Each statement below is something the documentation says today.
              Untick anything your project does not depend on.
            </p>

            <ul className="mt-9 border-y border-rule">
              {proposed.map((a, i) => {
                const on = kept.has(i);
                return (
                  <li key={i} className="border-b border-rule last:border-b-0">
                    <label className="flex cursor-pointer items-start gap-4 py-5">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const next = new Set(kept);
                          if (on) next.delete(i);
                          else next.add(i);
                          setKept(next);
                        }}
                        className="mt-2 h-4 w-4 shrink-0 accent-pen"
                      />
                      <span className={on ? "" : "opacity-45"}>
                        <span className="statement block">{a.statement}</span>
                        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="chip">{a.component}</span>
                          <span className="text-sm leading-relaxed text-ink-3">
                            {a.why}
                          </span>
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>

            <div className="mt-8 flex flex-wrap items-center gap-5">
              <button
                onClick={save}
                disabled={kept.size === 0 || phase === "saving"}
                className="btn"
              >
                {phase === "saving"
                  ? "Saving your watch list"
                  : `Watch ${kept.size} ${kept.size === 1 ? "statement" : "statements"}`}
              </button>
              <button
                onClick={() => {
                  setPhase("asking");
                  setProposed([]);
                }}
                className="link text-sm"
              >
                Describe it differently
              </button>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-6 text-broken">
            {error}
          </p>
        )}
      </main>
    </>
  );
}

/**
 * A cheap first pass at the stack, used only to give the planner a hint.
 * Deliberately not a parser — the description is the real input, and anything
 * missed here the model still sees in full.
 */
function extractStack(text: string): string[] {
  const matches =
    text.match(/[A-Za-z][A-Za-z0-9.+-]*\s*v?\d+(?:\.\d+)*/g) ?? [];
  return [...new Set(matches.map((m) => m.trim()))].slice(0, 30);
}
