import { call, parseJson } from "../model/client";
import { asc, eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { chunks, sources as sourcesTable } from "../db/schema";

export const PLANNER_EXCERPT_CHARS = 2600;

/**
 * What each component's documentation currently says, trimmed to fit a prompt.
 *
 * The planner used to write its numbers from memory. It proposed "Groq allows
 * 60 requests per minute" and "Drizzle's default pool size is 10" — tidy,
 * falsifiable, and not something the documentation says in any form, so the
 * verifier could neither confirm nor refute them and eight of nine rows
 * started life unverifiable. A watch list should begin as a record of what
 * the docs say today, so that the interesting event is one of them changing.
 *
 * Tables go first because they hold the limits; prose fills what is left.
 */
async function excerpts(components: string[]): Promise<Record<string, string>> {
  const db = getDb();
  const out: Record<string, string> = {};
  for (const component of components) {
    const rows = await db
      .select({ kind: chunks.kind, content: chunks.content })
      .from(chunks)
      .innerJoin(sourcesTable, eq(sourcesTable.id, chunks.sourceId))
      .where(eq(sourcesTable.component, component))
      .orderBy(asc(chunks.ordinal));
    const ordered = [...rows.filter((r) => r.kind === "table"), ...rows.filter((r) => r.kind !== "table")];
    let text = "";
    for (const r of ordered) {
      if (text.length + r.content.length > PLANNER_EXCERPT_CHARS) {
        if (text.length === 0) text = r.content.slice(0, PLANNER_EXCERPT_CHARS);
        continue;
      }
      text += `${r.content}\n\n`;
    }
    if (text.trim()) out[component] = text.trim();
  }
  return out;
}

/**
 * The planner.
 *
 * An agent rather than a function because its job is judgement under
 * ambiguity: turning "a nightly cron calling hosted models" into a set of
 * falsifiable statements means deciding what matters for THIS project and
 * what does not, and there is no right answer to check against. That is also
 * why its output is reviewed by a human before anything is watched.
 *
 * The hard constraint it has to satisfy is falsifiability. "Groq is generous"
 * cannot be checked by anything; "Groq's free tier allows at least 1000
 * requests per day for openai/gpt-oss-120b" can. Every downstream stage
 * depends on the planner getting that right, so the prompt spends most of its
 * length on it.
 */

export const PLANNER_PROMPT_VERSION = "planner-v2";

export interface ProposedAssumption {
  statement: string;
  component: string;
  why: string;
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["assumptions"],
  properties: {
    assumptions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["statement", "component", "why"],
        properties: {
          statement: { type: "string" },
          component: { type: "string" },
          why: { type: "string" },
        },
      },
    },
  },
} as const;

function buildPrompt(
  stack: string[],
  description: string,
  limit: number,
  corpus: { component: string; url: string }[],
  docs: Record<string, string>,
): string {
  return `You are proposing things to monitor for a software project.

The project's dependencies:
${stack.map((s) => `- ${s}`).join("\n")}

What the project does:
${description}

THE ONLY DOCUMENTATION AVAILABLE TO CHECK AGAINST:
${corpus.map((c) => `- ${c.component}: ${c.url}`).join("\n")}

The "component" field of each assumption MUST be one of these exact labels:
${corpus.map((c) => c.component).join(", ")}
Evidence is retrieved from that component's sources and nowhere else, so a
label outside this list means the assumption can never be checked.

WHAT THAT DOCUMENTATION SAYS TODAY (excerpts):
${Object.entries(docs).map(([c, t]) => `=== ${c} ===\n${t}`).join("\n\n") || "(no excerpts available)"}

Every assumption MUST restate something these excerpts actually say, with the
number, name or behaviour copied from them. Do not supply figures from your
own memory: a value the excerpts do not contain cannot be confirmed or
refuted, however plausible it is. Where a limit differs by model or plan, name
the model or plan the figure belongs to. If the excerpts for a component say
nothing the project relies on, propose nothing for it.

Propose assumptions ONLY about the components in that list. The project
depends on other things, and they matter, but there is no source here that
could confirm or refute a claim about them — so a statement about one can
never be anything but unverifiable. A watch list full of permanently
unverifiable rows teaches its owner to ignore the list, which costs more than
the missing coverage does.

Propose at most ${limit} ASSUMPTIONS this project depends on — facts about the
outside world that, if they changed, would break or degrade it.

Each assumption MUST be a single falsifiable statement that could be checked
against a provider's public documentation. It must be possible to be wrong.

Good:
- "Groq's free tier allows at least 1000 requests per day for openai/gpt-oss-120b."
- "Neon's free tier does not suspend an idle branch in under 5 minutes."
- "GitHub Actions scheduled workflows are not disabled on repositories with recent activity."

Bad, and why:
- "Groq is reliable."            -- not checkable
- "We use Drizzle."              -- about us, not about the world
- "Rate limits may change."      -- cannot be false

Rules:
- Include a specific number, threshold, version or named behaviour wherever one exists.
- One fact per statement. Never join two with "and".
- Only facts a provider publishes. Nothing about this project's own code.
- Weight them by what the description says the project relies on. A nightly cron
  depends on rate limits and scheduler behaviour; it does not depend on streaming
  latency. A dependency list says what is used, not what is relied upon.
- "component" is the dependency the fact belongs to, lowercase.
- "why" is one short clause on what breaks if it stops being true.

Return JSON matching the schema.`;
}

export interface PlanResult {
  assumptions: ProposedAssumption[];
  modelResolved: string;
  promptVersion: string;
}

export async function plan(opts: {
  stack: string[];
  description: string;
  limit?: number;
}): Promise<PlanResult> {
  const limit = opts.limit ?? 10;

  // The planner is told what can actually be checked. Without this it
  // proposes reasonable-sounding statements about anything in the stack, and
  // every one of them lands on the dashboard as unverifiable forever.
  // Read from the database, not config/sources.yaml. This runs inside a
  // serverless route, where a file read at request time may not have been
  // bundled; and the table is what retrieval will actually search.
  const rows = await getDb()
    .select({ component: sourcesTable.component, url: sourcesTable.url })
    .from(sourcesTable);
  const corpus = [...new Map(rows.map((r) => [r.component.toLowerCase(), r])).values()].map(
    (r) => ({ component: r.component.toLowerCase(), url: r.url }),
  );

  // If the excerpts cannot be read the planner still runs, ungrounded; the
  // approval step is the backstop for what it proposes then.
  let docs: Record<string, string> = {};
  try {
    docs = await excerpts(corpus.map((c) => c.component));
  } catch (err) {
    console.error("planner could not read corpus excerpts", err);
  }

  const prompt = buildPrompt(opts.stack, opts.description, limit, corpus, docs);

  const res = await call({ prompt, schema: SCHEMA as unknown as Record<string, unknown>, maxTokens: 2000 });
  const parsed = parseJson<{ assumptions: ProposedAssumption[] }>(res.content);

  const labels = new Set(corpus.map((c) => c.component.toLowerCase()));
  const seen = new Set<string>();
  const assumptions = (parsed.assumptions ?? [])
    .filter((a) => a?.statement && a?.component)
    .map((a) => ({
      statement: a.statement.trim(),
      component: a.component.trim().toLowerCase(),
      why: (a.why ?? "").trim(),
    }))
    // A label the corpus does not use can never be checked: retrieval is
    // scoped to the component, and it would match no source.
    .filter((a) => labels.has(a.component))
    // A duplicate statement would be checked twice, cost twice, and show up
    // twice on the dashboard saying the same thing.
    .filter((a) => {
      const k = a.statement.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);

  return {
    assumptions,
    modelResolved: res.modelResolved,
    promptVersion: PLANNER_PROMPT_VERSION,
  };
}
