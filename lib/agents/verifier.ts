import { call, ModelError, parseJson } from "../model/client";
import { search, type Hit } from "../retrieval/search";

/**
 * One verifier per assumption, each seeing only its own statement and its own
 * retrieved evidence.
 *
 * The isolation is the mechanism, not an optimisation. Verifiers that shared a
 * context would anchor on each other's conclusions — and on whatever the
 * planner originally believed — which is exactly the independence the verdict
 * is supposed to provide. It also contains failure: one verifier hitting a
 * dead source marks one assumption unverifiable, where in a single long
 * conversation that same failure contaminates every judgement after it.
 */

export const VERIFIER_PROMPT_VERSION = "verifier-v2";

export type VerdictStatus = "holding" | "broken" | "unverifiable" | "contested";
export type VerdictReason =
  | "supported"
  | "contradicted"
  | "conflicting_sources"
  | "no_evidence"
  | "fetch_failed"
  | "provider_unavailable";

export interface Verdict {
  status: VerdictStatus;
  reason: VerdictReason;
  rationale: string;
  evidenceChunkIds: string[];
  modelResolved: string | null;
  promptVersion: string;
  latencyMs: number;
  /** How many chunks retrieval handed over. Zero means the model was never asked. */
  retrieved: number;
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["verdict", "rationale", "citedChunks"],
  properties: {
    verdict: { type: "string", enum: ["supported", "contradicted", "conflicting", "no_evidence"] },
    rationale: { type: "string" },
    citedChunks: { type: "array", items: { type: "integer" } },
  },
} as const;

function buildPrompt(statement: string, hits: Hit[]): string {
  const evidence = hits
    .map((h, i) => `[${i}] ${h.sourceKey} — ${h.url}\n${h.content}`)
    .join("\n\n---\n\n");

  return `Decide whether the evidence below supports or contradicts one statement.

STATEMENT
${statement}

EVIDENCE
${evidence}

Answer with exactly one verdict:

- "supported"    — the evidence states this, or something that entails it.
- "contradicted" — the evidence states something incompatible with it.
- "conflicting"  — two pieces of evidence give different answers and neither
                   supersedes the other. Say this rather than picking a side.
- "no_evidence"  — nothing above actually speaks to the statement.

Rules that matter more than being helpful:

- Judge ONLY from the evidence shown. You may know things about these products.
  Ignore them. A verdict from memory is worthless here, because the whole point
  is to detect when the documented world has changed.
- "no_evidence" is a correct and useful answer. Evidence that is merely about
  the same product is not evidence about this statement. Reaching for a verdict
  from loosely related text is the failure mode this system exists to avoid.
- A different documented value is a contradiction, not an absence. If the
  statement says a limit is 60 and the evidence documents that same limit as
  30, the verdict is "contradicted". "no_evidence" is only for when the
  evidence does not cover the quantity at all.
- If the statement makes a blanket claim and the evidence shows the value
  differs by model or plan, judge the claim as written: it is "contradicted"
  when the documented values make it false for the models or plans it covers.
- Thresholds are directional. "at least 1000 per day" is SUPPORTED by a
  documented limit of 1000 or more, CONTRADICTED by one below it.
- citedChunks are the indices you actually used. If you cite nothing, the
  verdict must be "no_evidence".

Return JSON matching the schema.`;
}

export async function verify(
  statement: string,
  opts: { component?: string | null } = {},
): Promise<Verdict> {
  const started = Date.now();
  const base = {
    modelResolved: null as string | null,
    promptVersion: VERIFIER_PROMPT_VERSION,
    evidenceChunkIds: [] as string[],
    retrieved: 0,
  };

  let hits: Hit[];
  try {
    // Scoped to the assumption's own component. Another vendor's limits are
    // not weak evidence about this one; they are a way to answer the right
    // question from the wrong product.
    hits = await search(statement, { component: opts.component ?? null });

    // A component with no sources at all is a gap in the corpus, not a
    // statement about the world. Falling back to an unscoped search here
    // would be worse than returning nothing: it finds confident-looking
    // evidence from whatever vendor happens to use similar words.

  } catch (err) {
    // Our retrieval broke. That is a statement about us, never about the world.
    return {
      ...base,
      status: "unverifiable",
      reason: "fetch_failed",
      rationale: `retrieval failed: ${err instanceof Error ? err.message : String(err)}`,
      latencyMs: Date.now() - started,
    };
  }

  /*
   * Nothing relevant came back, so the model is never asked. This is the
   * single most important branch in the file: handed thin context, a model
   * will usually produce a confident verdict anyway, and that verdict is
   * indistinguishable from a real one on the dashboard.
   */
  if (hits.length === 0) {
    return {
      ...base,
      status: "unverifiable",
      reason: "no_evidence",
      rationale: "retrieval returned nothing relevant to this statement",
      latencyMs: Date.now() - started,
    };
  }

  base.retrieved = hits.length;

  let res;
  try {
    res = await call({
      prompt: buildPrompt(statement, hits),
      context: hits.map((h) => h.content),
      schema: SCHEMA as unknown as Record<string, unknown>,
      maxTokens: 1200,
      // Verification is batch work; nobody is waiting on this response.
      patient: true,
    });
  } catch (err) {
    const kind = err instanceof ModelError ? err.kind : "network";
    const detail = err instanceof Error ? err.message.slice(0, 160) : "";
    return {
      ...base,
      status: "unverifiable",
      reason: "provider_unavailable",
      rationale: `model call failed (${kind}) ${detail}`.trim(),
      latencyMs: Date.now() - started,
    };
  }

  let parsed;
  try {
    parsed = parseJson<{ verdict: string; rationale: string; citedChunks: number[] }>(res.content);
  } catch {
    return {
      ...base,
      modelResolved: res.modelResolved,
      status: "unverifiable",
      reason: "provider_unavailable",
      rationale: "model returned malformed JSON",
      latencyMs: Date.now() - started,
    };
  }

  const cited = (parsed.citedChunks ?? [])
    .filter((i) => Number.isInteger(i) && i >= 0 && i < hits.length)
    .map((i) => hits[i].chunkId);

  // A verdict that cites nothing is not a verdict. Claiming support without
  // pointing at the text is the exact behaviour the citation requirement is
  // there to prevent, so it is downgraded rather than trusted.
  if (cited.length === 0 && parsed.verdict !== "no_evidence") {
    return {
      ...base,
      modelResolved: res.modelResolved,
      status: "unverifiable",
      reason: "no_evidence",
      rationale: "verdict cited no evidence",
      latencyMs: Date.now() - started,
    };
  }

  const map: Record<string, { status: VerdictStatus; reason: VerdictReason }> = {
    supported: { status: "holding", reason: "supported" },
    contradicted: { status: "broken", reason: "contradicted" },
    conflicting: { status: "contested", reason: "conflicting_sources" },
    no_evidence: { status: "unverifiable", reason: "no_evidence" },
  };
  const mapped = map[parsed.verdict] ?? { status: "unverifiable", reason: "no_evidence" };

  return {
    status: mapped.status,
    reason: mapped.reason,
    rationale: (parsed.rationale ?? "").trim().slice(0, 600),
    evidenceChunkIds: cited,
    retrieved: hits.length,
    modelResolved: res.modelResolved,
    promptVersion: VERIFIER_PROMPT_VERSION,
    latencyMs: Date.now() - started,
  };
}
