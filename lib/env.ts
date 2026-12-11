import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Load .env.local for anything that runs outside Next.
 *
 * Next loads .env.local itself, which is easy to mistake for the file being
 * loaded generally. drizzle-kit and the CLI are plain Node processes and see
 * none of it, so without this they read an unset variable and fall back to a
 * default — which is how `url: ''` reached the user as the error instead of
 * "your env file was never read".
 *
 * Existing variables always win, so CI and `DATABASE_URL=… npm run …` keep
 * working.
 */
const FILES = [".env.local", ".env"];

function parse(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).replace(/^export\s+/, "").trim();
    let value = line.slice(eq + 1).trim();
    // Postgres URLs routinely contain # in the password, so only strip a
    // comment when the value was never quoted.
    const quoted = /^(["']).*\1$/.test(value);
    if (quoted) value = value.slice(1, -1);
    else value = value.split(" #")[0].trim();
    if (key) out[key] = value;
  }
  return out;
}

let loaded = false;

export function loadEnv(cwd = process.cwd()): void {
  if (loaded) return;
  loaded = true;
  for (const name of FILES) {
    const path = resolve(cwd, name);
    if (!existsSync(path)) continue;
    for (const [k, v] of Object.entries(parse(readFileSync(path, "utf8")))) {
      if (process.env[k] === undefined) process.env[k] = v;
    }
  }
}

/**
 * Fail with the thing the person has to do, not with the symptom.
 */
export function requireEnv(name: string, hint: string): string {
  loadEnv();
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set.\n\n  ${hint}\n\n` +
        `  Checked ${FILES.join(" and ")} in ${process.cwd()} and the process environment.`,
    );
  }
  return value;
}
