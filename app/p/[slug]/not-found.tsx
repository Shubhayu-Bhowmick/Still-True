import Link from "next/link";
import { SiteHeader } from "../../ui";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <section className="mx-auto w-full max-w-5xl px-6 py-16 sm:px-10">
        <h1 className="font-serif text-4xl font-medium tracking-tight">
          No watch list at this link
        </h1>
        <p className="mt-4 max-w-xl text-lg leading-relaxed text-ink-2">
          Check the link for a missing or changed character. Watch list links
          cannot be guessed, so a typo lands here and not on someone
          else&rsquo;s list.
        </p>
        <Link href="/start" className="btn mt-8">
          Start a watch list
        </Link>
      </section>
    </>
  );
}
