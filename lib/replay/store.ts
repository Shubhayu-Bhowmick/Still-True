import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * Content-addressed record and replay.
 *
 * Hosted inference is not reproducible by default: identical requests at
 * temperature 0 can return different text, because a request's logits depend
 * on which other requests happened to share its batch on the GPU. The
 * nondeterminism is in the serving stack, not the sampler.
 *
 * That matters more here than in most systems. If a verdict can flip on its
 * own, the monitor cannot tell a real change from model noise — which is the
 * only thing it exists to do. Every alert becomes suspect, every fix becomes
 * unfalsifiable, and people stop trusting the dashboard without being able to
 * say why.
 *
 * So every model call is stored under a hash of its FULL input, and a run in
 * replay mode makes no network calls at all. The side effects are worth as
 * much as the determinism: CI runs with no keys and no network, and a past run
 * can be reproduced months later to answer "why did it say that?".
 */

export type Mode = "live" | "record" | "replay";

export interface CallKey {
  /** Everything that could change the answer belongs in the key. A caching
   *  library keyed on a URL and a body would quietly make the claim false. */
  provider: string;
  model: string;
  params: Record<string, unknown>;
  prompt: string;
  /** Retrieved chunks are part of the input, so they are part of the key. */
  context: string[];
}

export function hashKey(key: CallKey): string {
  const d = createHash("sha256");
  d.update(key.provider);
  d.update("\u0000");
  d.update(key.model);
  d.update("\u0000");
  // Sorted, so a different property order is not a different key.
  for (const k of Object.keys(key.params).sort()) {
    d.update(`${k}=${JSON.stringify(key.params[k])};`);
  }
  d.update("\u0000");
  d.update(key.prompt);
  d.update("\u0000");
  for (const c of key.context) {
    d.update(c);
    d.update("\u0001");
  }
  return d.digest("hex");
}

export interface RecordedCall {
  key: string;
  /** The model string the provider RESOLVED to, which is where a silent swap
   *  shows up first. Never the one we asked for. */
  modelResolved: string;
  content: string;
  recordedAt: string;
}

const root = () => process.env.ST_FIXTURES ?? "fixtures/calls";
const pathFor = (hash: string) => join(root(), hash.slice(0, 2), `${hash}.json`);

export async function readCall(hash: string): Promise<RecordedCall | null> {
  try {
    return JSON.parse(await readFile(pathFor(hash), "utf8")) as RecordedCall;
  } catch {
    return null;
  }
}

export async function writeCall(call: RecordedCall): Promise<void> {
  const file = pathFor(call.key);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(call, null, 2)}\n`, "utf8");
}

export function modeFromEnv(): Mode {
  const m = process.env.ST_MODE;
  return m === "record" || m === "replay" || m === "live" ? m : "live";
}
