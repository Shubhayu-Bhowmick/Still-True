import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { parse } from "yaml";

export interface SourceConfig {
  key: string;
  url: string;
  component: string;
}

export async function loadSources(path = "config/sources.yaml"): Promise<SourceConfig[]> {
  const doc = parse(await readFile(path, "utf8")) as { sources?: SourceConfig[] };
  const sources = doc.sources ?? [];

  const seen = new Set<string>();
  for (const s of sources) {
    if (!s.key || !s.url || !s.component) {
      throw new Error(`source is missing key, url or component: ${JSON.stringify(s)}`);
    }
    if (seen.has(s.key)) throw new Error(`duplicate source key: ${s.key}`);
    seen.add(s.key);
  }
  return sources;
}

/**
 * A fingerprint of the chunk set, not of the git commit.
 *
 * It goes on every run, and verdicts are never compared across two different
 * values of it. Using a commit SHA here would fragment the history on every
 * push that touched an unrelated file, while missing the case that actually
 * matters: the corpus changing because a page upstream did.
 */
export function corpusVersion(chunkHashes: string[]): string {
  const d = createHash("sha256");
  for (const h of [...chunkHashes].sort()) d.update(h);
  return d.digest("hex").slice(0, 16);
}

export const chunkHash = (sourceKey: string, ordinal: number, content: string) =>
  createHash("sha256").update(`${sourceKey}\u0000${ordinal}\u0000${content}`).digest("hex");
