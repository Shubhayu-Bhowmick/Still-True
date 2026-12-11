import { loadSources } from "../lib/ingest/corpus";
import { fetchSource } from "../lib/ingest/fetch";
import { chunkHtml } from "../lib/ingest/chunker";

/**
 * Show what a single source actually produced at each stage.
 *
 * "Parsed to nothing" has at least four causes that look identical from the
 * outside: the server returned a different page to a non-browser client, the
 * content is behind JavaScript, the normaliser stripped too much, or the
 * chunker found no element it recognises. Guessing between them wastes more
 * time than printing the intermediate sizes.
 */
export async function inspect(key: string) {
  const sources = await loadSources();
  const src = sources.find((s) => s.key === key);
  if (!src) {
    console.error(`no source called "${key}". Known: ${sources.map((s) => s.key).join(", ")}`);
    process.exit(1);
  }

  console.log(`\ninspect · ${src.key}\n  ${src.url}\n`);

  const result = await fetchSource(src.url);
  if (result.kind !== "ok") {
    const why =
      result.kind === "gone"
        ? `HTTP ${result.status}`
        : result.kind === "moved"
          ? `redirects to ${result.to} — the content is no longer at this URL`
          : result.detail;
    console.log(`  fetch: ${result.kind} — ${why}\n`);
    return;
  }

  const raw = result.raw;
  const norm = result.normalised;
  const chunks = chunkHtml(norm.html);

  const count = (re: RegExp) => (raw.match(re) ?? []).length;

  console.log(`  raw html          ${raw.length.toLocaleString()} B`);
  console.log(`  after normalise   ${norm.html.length.toLocaleString()} B`);
  console.log(`  chunks            ${chunks.length}`);
  console.log("");
  console.log(`  <table>           ${count(/<table[\s>]/gi)}`);
  console.log(`  <h1>-<h3>         ${count(/<h[1-3][\s>]/gi)}`);
  console.log(`  <p>               ${count(/<p[\s>]/gi)}`);
  console.log(`  <script>          ${count(/<script[\s>]/gi)}`);
  console.log(`  custom elements   ${count(/<[a-z]+-[a-z-]+[\s>]/gi)}`);
  console.log("");

  // The most common cause by far is a server that serves one page to browsers
  // and another to everything else, so show the top of what we were actually
  // given rather than what the URL shows in a browser.
  console.log("  first 400 B of raw html:");
  console.log(`    ${raw.slice(0, 400).replace(/\s+/g, " ")}\n`);

  const base = raw.match(/<base[^>]+href=["']([^"']+)/i)?.[1];
  if (base && !src.url.startsWith(new URL(base, src.url).origin)) {
    console.log(
      `  The document declares <base href="${base}">, so this page is being\n` +
        "  served by a different site than the URL suggests.\n",
    );
  } else if (chunks.length === 0 && count(/<[a-z]+-[a-z-]+[\s>]/gi) > 20) {
    console.log("  No recognised elements, but many custom ones: the body is framework-rendered.\n");
  } else if (chunks.length === 0 && norm.html.length > 2000) {
    console.log("  Content survived normalisation but the chunker recognised no element.\n");
  } else if (norm.html.length < 2000 && raw.length > 20000) {
    console.log("  Normalisation removed almost everything: the body is probably script-driven.\n");
  } else if (raw.length < 5000) {
    console.log("  The server returned very little — likely a shell or a block page.\n");
  } else {
    console.log(`  First chunk:\n    ${chunks[0]?.content.slice(0, 300) ?? "(none)"}\n`);
  }
}
