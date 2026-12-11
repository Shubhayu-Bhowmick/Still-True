"use client";

import Link from "next/link";
import { useEffect } from "react";

/**
 * A failure here is ours, not a verdict.
 *
 * The distinction matters more on this page than on most: everything else on
 * it is a claim about whether something is true, and an error rendered in the
 * same frame reads as 'your stack is broken' unless it says plainly that the
 * check itself failed. Saying nothing would be worse — a blank page where a
 * dashboard was is indistinguishable from a calm one.
 */
export default function ProjectError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("project page failed", error);
  }, [error]);

  return (
    <section className="mx-auto max-w-4xl px-6 py-16">
      <p className="eyebrow text-watch">the check failed, not your stack</p>
      <h1 className="mt-3 max-w-xl text-2xl leading-tight tracking-tight">
        This page could not read its own verdicts.
      </h1>
      <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-ink-2">
        Nothing above should be read as a finding. The last run&rsquo;s results are
        still recorded — this is the page failing to fetch them, which says nothing
        about whether anything you depend on has changed.
      </p>

      <div className="mt-8 flex flex-wrap items-center gap-4">
        <button
          onClick={reset}
          className="rounded-sm bg-ink px-5 py-2.5 text-sm text-paper transition-opacity hover:opacity-85"
        >
          Try again
        </button>
        <Link href="/" className="text-sm text-ink-2 underline underline-offset-4 hover:text-ink">
          Back to the start
        </Link>
      </div>

      {error.digest && (
        <p className="mt-8 font-mono text-[12px] text-ink-3">reference {error.digest}</p>
      )}
    </section>
  );
}
