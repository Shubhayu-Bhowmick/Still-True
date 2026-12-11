import { normalise, type Normalised } from "./normalise";

/**
 * Fetching, with the failure modes kept apart.
 *
 * A page that is GONE and a page we could not REACH look identical to a naive
 * fetcher and mean opposite things. A 404 on a documentation page is itself a
 * finding — the section may have been removed, which is exactly the silent
 * change this project exists to catch. A 503 is our problem, or the network's,
 * and says nothing about the world.
 */

export type FetchOutcome =
  // `raw` is kept alongside the normalised form for diagnostics only. When a
  // page normalises to nothing, the normalised value cannot say why, and the
  // answer is almost always visible in the first few hundred bytes of what
  // the server actually sent.
  | { kind: "ok"; normalised: Normalised; raw: string; status: number; contentType: string }
  // A redirect to another origin is a finding, not a success. The Gemini rate
  // limit docs began answering 200 with the AI Studio single-page app, which
  // normalises to nothing — and a monitor that follows that silently reports
  // a healthy fetch of a page it never read. Whether the content moved or
  // vanished, the answer to "is this still true?" is no longer on this URL.
  | { kind: "moved"; to: string }
  | { kind: "gone"; status: number }
  | { kind: "unreachable"; detail: string };

function originOf(u: string): string {
  try {
    return new URL(u).origin;
  } catch {
    return u;
  }
}

const UA =
  "still-true/0.1 (+https://github.com/Shubhayu-Bhowmick/Still-True) documentation monitor";

export async function fetchSource(
  url: string,
  opts: { timeoutMs?: number; retries?: number } = {},
): Promise<FetchOutcome> {
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const retries = opts.retries ?? 2;

  let lastDetail = "";

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml" },
        redirect: "follow",
      });

      // Gone is a finding, not an error. Never retried — the page is not
      // coming back in four seconds, and the attempts are better spent on
      // the 429s that will.
      if (res.status === 404 || res.status === 410) {
        return { kind: "gone", status: res.status };
      }

      if (res.status === 429 || res.status >= 500) {
        lastDetail = `HTTP ${res.status}`;
        await backoff(attempt, res.headers.get("retry-after"));
        continue;
      }

      if (!res.ok) {
        return { kind: "unreachable", detail: `HTTP ${res.status}` };
      }

      // fetch() follows redirects transparently, so the only evidence a page
      // moved is that the final URL is somewhere else.
      if (originOf(res.url) !== originOf(url)) {
        return { kind: "moved", to: res.url };
      }

      const raw = await res.text();
      const contentType = res.headers.get("content-type") ?? "";
      return { kind: "ok", normalised: normalise(raw), raw, status: res.status, contentType };
    } catch (err) {
      lastDetail =
        err instanceof Error && err.name === "AbortError"
          ? `timed out after ${timeoutMs}ms`
          : err instanceof Error
            ? err.message
            : String(err);
      await backoff(attempt, null);
    } finally {
      clearTimeout(timer);
    }
  }

  return { kind: "unreachable", detail: lastDetail || "no response" };
}

function backoff(attempt: number, retryAfter: string | null): Promise<void> {
  const header = retryAfter ? Number(retryAfter) * 1000 : NaN;
  const ms = Number.isFinite(header) ? Math.min(header, 30_000) : 500 * 2 ** attempt;
  return new Promise((r) => setTimeout(r, ms));
}
