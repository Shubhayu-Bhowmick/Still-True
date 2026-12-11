import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import { loadProject } from "@/lib/db/queries";
import { SiteHeader } from "../../ui";
import { Dashboard } from "./dashboard";

export const metadata: Metadata = {
  title: "Watch list",
  // The slug is the only credential. Keeping these pages out of indexes is
  // the difference between an unguessable link and a published one.
  robots: { index: false, follow: false },
};

/**
 * The shell prerenders; the verdicts stream in behind a Suspense boundary.
 *
 * Under Cache Components an uncached read already runs at request time, so
 * there is no `force-dynamic` to set. The boundary is what lets the page
 * paint before the database answers.
 */
export default function ProjectPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <Suspense fallback={<Loading />}>
          <Body params={params} />
        </Suspense>
      </main>
    </>
  );
}

function Loading() {
  return (
    <section className="border-b border-rule bg-surface" role="status">
      <div className="mx-auto w-full max-w-5xl px-6 py-12 sm:px-10 sm:py-16">
        <p className="text-lg text-ink-2">
          Loading the last run&rsquo;s verdicts
        </p>
      </div>
    </section>
  );
}

async function Body({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await loadProject(slug);
  if (!data) notFound();
  return <Dashboard data={data} />;
}
