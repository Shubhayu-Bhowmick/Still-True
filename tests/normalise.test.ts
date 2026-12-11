import { normalise } from "../lib/ingest/normalise";

/*
 * The normaliser is not tidying. It is the signal-to-noise ratio of change
 * detection: hash the raw response and every documentation page looks changed
 * on every fetch, so the one edit that moves a number from 250 to 20 is buried
 * under hundreds of false ones and nobody reads the alerts any more.
 */

let failures = 0;
const show = (label: string, pass: boolean, detail = "") => {
  if (!pass) failures++;
  console.log(`  ${pass ? " ok " : "FAIL"}  ${label.padEnd(52)} ${detail}`);
};

const page = (build: string, stamp: string, rpd: string) => `
<html><head>
  <script src="/_next/static/chunks/main-${build}.js"></script>
  <link rel="stylesheet" href="/css/site.css?v=${build}">
  <meta name="csrf-token" content="${build}${build}">
</head><body>
  <script>window.__BUILD__="${build}"</script>
  <style>.a{color:red}</style>
  <h1>Rate limits</h1>
  <p>Last updated ${stamp}</p>
  <table><tr><th>Model</th><th>RPD</th></tr><tr><td>flash</td><td>${rpd}</td></tr></table>
</body></html>`;

console.log("\nnormaliser\n");
console.log("  noise must not register as change\n");

const a = normalise(page("8f3c21ae9b", "2026-12-10T09:14:22Z", "250"));
const b = normalise(page("c04ddea117", "2026-12-11T03:02:51Z", "250"));

show("different build hash and timestamp → same hash", a.hash === b.hash,
  `${a.hash.slice(0, 8)} vs ${b.hash.slice(0, 8)}`);
show("asset fingerprints are gone", !a.html.includes("8f3c21ae9b"));
show("cache-busting query strings are gone", !a.html.includes("?v="));
show("csrf tokens are gone", !a.html.includes("csrf-token"));
show("ISO timestamps are gone", !a.html.includes("2026-12-10T"));
show("inline scripts are gone", !a.html.includes("__BUILD__"));
show("style blocks are gone", !a.html.includes("color:red"));

console.log("\n  real change must register\n");

const changed = normalise(page("8f3c21ae9b", "2026-12-10T09:14:22Z", "20"));
show("a changed number → different hash", a.hash !== changed.hash,
  `${a.hash.slice(0, 8)} vs ${changed.hash.slice(0, 8)}`);
show("the number itself survives normalisation", changed.html.includes(">20<"));
show("content a verifier needs survives", a.html.includes("Rate limits") && a.html.includes("Model"));

console.log("\n  properties\n");
show("normalising is idempotent", normalise(a.html).html === a.html);
show("same input, same hash", normalise(page("x", "y", "1")).hash === normalise(page("x", "y", "1")).hash);
show("empty input does not throw", normalise("").hash.length === 64);

console.log();
if (failures > 0) {
  console.error(`  ${failures} check(s) failed.\n`);
  process.exit(1);
}
console.log("  all checks passed\n");
