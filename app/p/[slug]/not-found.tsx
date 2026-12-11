import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-paper px-6 text-ink">
      <div className="max-w-md">
        <p className="eyebrow text-ink-3">no such project</p>
        <h1 className="mt-3 text-2xl leading-tight tracking-tight">
          That link does not point at anything.
        </h1>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-2">
          Project links are unguessable, so a typo anywhere in one lands here rather
          than on somebody else&rsquo;s project.
        </p>
        <Link
          href="/start"
          className="mt-7 inline-block rounded-sm bg-ink px-5 py-2.5 text-sm text-paper hover:opacity-85"
        >
          Start a new one
        </Link>
      </div>
    </main>
  );
}
