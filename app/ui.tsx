import Link from "next/link";

export const REPO = "https://github.com/Shubhayu-Bhowmick/Still-True";

export type Status =
  "holding" | "broken" | "unverifiable" | "contested" | "proposed" | "moved";

const WORD: Record<Status, string> = {
  holding: "Holding",
  broken: "Broken",
  unverifiable: "Unverifiable",
  contested: "Contested",
  proposed: "Not checked yet",
  moved: "Moved",
};

const TONE: Record<Status, string> = {
  holding: "text-holding",
  broken: "text-broken",
  unverifiable: "text-ink-3",
  contested: "text-watch",
  proposed: "text-ink-3",
  moved: "text-broken",
};

/**
 * Each state has its own shape as well as its own colour, so the list still
 * reads in greyscale and for anyone who cannot tell the red from the green.
 */
export function Mark({ status }: { status: Status }) {
  const common = {
    width: 14,
    height: 14,
    viewBox: "0 0 14 14",
    "aria-hidden": true,
  } as const;
  if (status === "holding") {
    return (
      <svg {...common}>
        <circle cx="7" cy="7" r="6" fill="currentColor" />
        <path
          d="M4 7.2l2.1 2.1L10 5.2"
          fill="none"
          stroke="#fff"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (status === "broken" || status === "moved") {
    return (
      <svg {...common}>
        <rect x="1" y="1" width="12" height="12" rx="2" fill="currentColor" />
        <path
          d="M4.3 4.3l5.4 5.4M9.7 4.3l-5.4 5.4"
          stroke="#fff"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (status === "contested") {
    return (
      <svg {...common}>
        <circle
          cx="7"
          cy="7"
          r="5.2"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        />
        <path d="M7 1.8a5.2 5.2 0 010 10.4z" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle
        cx="7"
        cy="7"
        r="5.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeDasharray="2.6 2.2"
      />
    </svg>
  );
}

export function StatusLabel({
  status,
  note,
}: {
  status: Status;
  note?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-2 text-sm font-medium ${TONE[status]}`}
    >
      <Mark status={status} />
      {WORD[status]}
      {note && <span className="font-normal text-ink-3">{note}</span>}
    </span>
  );
}

export function SiteHeader({ action = true }: { action?: boolean }) {
  return (
    <header className="border-b border-rule bg-surface">
      <div className="mx-auto flex w-full max-w-5xl items-center justify-between px-6 py-4 sm:px-10">
        <Link
          href="/"
          className="font-serif text-xl font-semibold tracking-tight"
        >
          Still True
        </Link>
        <nav className="flex items-center gap-6 text-sm text-ink-2">
          <Link href="/#how" className="hidden hover:text-ink sm:inline">
            How it works
          </Link>
          <a href={REPO} className="hover:text-ink">
            GitHub
          </a>
          {action && (
            <Link href="/start" className="btn px-3.5 py-2 text-sm">
              Start a watch list
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
