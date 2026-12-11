import {
  hashKey, modeFromEnv, readCall, writeCall,
  type CallKey, type Mode,
} from "../replay/store";

/**
 * One model client, for every agent.
 *
 * Groq speaks the OpenAI chat-completions shape, as do most providers worth
 * swapping to, so this is a base URL and an environment variable rather than
 * an SDK per vendor.
 */

export const PROVIDER = "groq";
export const BASE_URL = "https://api.groq.com/openai/v1";
export const DEFAULT_MODEL = "openai/gpt-oss-120b";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Exponential with jitter, so concurrent verifiers do not retry in lockstep. */
function backoffMs(attempt: number, retryAfter: string | null, patient: boolean): number {
  const cap = patient ? 65_000 : 8_000;
  const header = retryAfter ? Number(retryAfter) : NaN;
  // A little past what the provider asked for: a per-minute token window that
  // reopens in 12.4s is still shut at 12.0s.
  if (Number.isFinite(header) && header >= 0) return Math.min(header * 1000 + 750, cap);
  return Math.min(2 ** attempt * (patient ? 4_000 : 500), cap) + Math.random() * 400;
}

export class ModelError extends Error {
  constructor(
    message: string,
    readonly kind: "auth" | "rate_limited" | "not_found" | "server" | "network" | "malformed",
  ) {
    super(message);
  }
}

export interface CallResult {
  content: string;
  modelResolved: string;
  latencyMs: number;
  /** True when served from a fixture. Surfaced so a run can say so. */
  replayed: boolean;
}

export interface CallOptions {
  prompt: string;
  context?: string[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  /** A JSON schema the response must satisfy. */
  schema?: Record<string, unknown>;
  mode?: Mode;
  /**
   * Wait out per-minute limits instead of giving up after a few seconds.
   * For batch work with nobody waiting on the response. A free tier that
   * allows a few thousand tokens a minute fits about two verifications in
   * that minute, so a run of nine is mostly waiting, and a client that will
   * not wait reports the tail of every run as unavailable.
   */
  patient?: boolean;
}

export async function call(opts: CallOptions): Promise<CallResult> {
  const model = opts.model ?? DEFAULT_MODEL;
  const mode = opts.mode ?? modeFromEnv();
  const params = {
    temperature: opts.temperature ?? 0,
    max_tokens: opts.maxTokens ?? 1500,
    ...(opts.schema ? { response_format: "json_schema" } : {}),
  };

  const key: CallKey = {
    provider: PROVIDER,
    model,
    params,
    prompt: opts.prompt,
    context: opts.context ?? [],
  };
  const hash = hashKey(key);

  if (mode === "replay") {
    const stored = await readCall(hash);
    if (!stored) {
      // Loud on purpose. A replay that silently falls through to the network
      // is not a replay, and the determinism test would pass while testing
      // nothing.
      throw new ModelError(
        `no fixture for ${hash.slice(0, 12)} — record it first`,
        "not_found",
      );
    }
    return {
      content: stored.content,
      modelResolved: stored.modelResolved,
      latencyMs: 0,
      replayed: true,
    };
  }

  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) throw new ModelError("GROQ_API_KEY is not set", "auth");

  const started = Date.now();

  /*
   * Retry rate limits and server errors.
   *
   * The classification below has always called a 429 "worth waiting for" and
   * then not waited — so a run with several verifiers in flight burned its
   * whole free-tier allowance in the first second and reported every
   * assumption as provider_unavailable. That looks on the dashboard exactly
   * like documentation we could not read, which is a different and much more
   * alarming thing.
   *
   * Only 429 and 5xx are retried. An auth failure or a missing model will
   * fail identically every time, and retrying them just makes a broken
   * configuration take longer to report.
   */
  const patient = opts.patient ?? false;
  const MAX_ATTEMPTS = patient ? 7 : 4;
  let res!: Response;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      res = await fetchOnce();
    } catch (err) {
      if (attempt === MAX_ATTEMPTS - 1) {
        throw new ModelError(err instanceof Error ? err.message : String(err), "network");
      }
      await sleep(backoffMs(attempt, null, patient));
      continue;
    }

    if (res.status !== 429 && res.status < 500) break;
    if (attempt === MAX_ATTEMPTS - 1) break;

    // Providers say how long to wait. Guessing when told is how a retry
    // storm starts.
    await sleep(backoffMs(attempt, res.headers.get("retry-after"), patient));
  }

  async function fetchOnce(): Promise<Response> {
    return fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: opts.prompt }],
        temperature: params.temperature,
        max_tokens: params.max_tokens,
        ...(opts.schema
          ? {
              response_format: {
                type: "json_schema",
                json_schema: { name: "result", strict: true, schema: opts.schema },
              },
            }
          : {}),
      }),
    });
  }

  if (!res.ok) {
    const body = (await res.text()).slice(0, 300);
    // Classified, because the caller treats these differently: a 404 stops a
    // target dead, a 429 is worth waiting for, and only one of them says
    // anything about the world.
    const kind =
      res.status === 401 || res.status === 403
        ? "auth"
        : res.status === 404
          ? "not_found"
          : res.status === 429
            ? "rate_limited"
            : "server";
    throw new ModelError(`HTTP ${res.status}: ${body}`, kind);
  }

  const body = (await res.json()) as {
    model?: string;
    choices?: { message?: { content?: string } }[];
  };
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== "string") {
    throw new ModelError("response carried no content", "malformed");
  }

  const result: CallResult = {
    content,
    // What the provider resolved to, not what we asked for.
    modelResolved: body.model ?? model,
    latencyMs: Date.now() - started,
    replayed: false,
  };

  if (mode === "record") {
    await writeCall({
      key: hash,
      modelResolved: result.modelResolved,
      content: result.content,
      recordedAt: new Date().toISOString(),
    });
  }

  return result;
}

/** Parse a structured response, treating malformed JSON as our problem. */
export function parseJson<T>(content: string): T {
  const trimmed = content.trim().replace(/^```(?:json)?\n?/, "").replace(/\n?```$/, "");
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new ModelError(`response was not JSON: ${trimmed.slice(0, 160)}`, "malformed");
  }
}
