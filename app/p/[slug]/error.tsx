"use client";

import Link from "next/link";
import { SiteHeader } from "../../ui";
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
    <>
      <SiteHeader />
      <section className="mx-auto w-full max-w-5xl px-6 py-16 sm:px-10">
        <h1 className="font-serif text-4xl font-medium tracking-tight">
          This page could not load its verdicts
        </h1>
        <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-2">
          The page failed, not your stack. The last run&rsquo;s results are
          still saved, and nothing here says anything you depend on has changed.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-5">
          <button onClick={reset} className="btn">
            Load it again
          </button>
          <Link href="/" className="link text-sm">
            Back to the home page
          </Link>
        </div>
        {error.digest && (
          <p className="mt-8 text-sm text-ink-3">Reference {error.digest}</p>
        )}
      </section>
    </>
  );
}
