import {
  boolean, index, integer, jsonb, pgEnum, pgTable, real, text,
  timestamp, uniqueIndex, uuid, vector,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * A verdict is only meaningful relative to what the sources said at the time,
 * so almost everything here is keyed to a corpus state as well as a subject.
 */

export const assumptionStatus = pgEnum("assumption_status", [
  "proposed",
  "holding",
  "broken",
  "unverifiable",
  "contested",
]);

/**
 * Why a verdict came out the way it did. The three unverifiable reasons are
 * kept apart on purpose: `no_evidence` is a statement about the world (the
 * supporting sentence may have been deleted upstream), while the other two
 * are statements about us. Merging them would report an outage and a silent
 * documentation edit identically, and neither would get fixed.
 */
export const verdictReason = pgEnum("verdict_reason", [
  "supported",
  "contradicted",
  "conflicting_sources",
  "no_evidence",
  "fetch_failed",
  "provider_unavailable",
]);

export const assumptionOrigin = pgEnum("assumption_origin", [
  "planner",
  "pinned",
  "manual",
]);

export const runStatus = pgEnum("run_status", [
  "running",
  "complete",
  "degraded",
  "failed",
]);

export const labelSource = pgEnum("label_source", [
  "curated",
  "user_correction",
  "retrospective",
]);

export const projects = pgTable(
  "projects",
  {
  id: uuid("id").primaryKey().defaultRandom(),
  /**
   * The URL. Unguessable rather than access-controlled: anyone with the link
   * sees this project, nobody can enumerate anyone else's. That buys per-user
   * isolation without accounts, OAuth or password resets — and keeps the
   * property that someone can try the thing in five seconds, which a login
   * screen destroys.
   */
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  /** Parsed from package.json and lockfiles, or declared by hand. */
  // Typed at the schema rather than cast at each call site. An untyped jsonb
  // column spreads `unknown` into every page that reads it, and the casts that
  // follow are each a place a shape change goes unnoticed.
  stack: jsonb("stack").$type<string[]>().notNull(),
  /** Prose. What the project does decides which facts are load-bearing. */
  description: text("description").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("projects_slug_key").on(t.slug)],
);

export const sources = pgTable(
  "sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    url: text("url").notNull(),
    /**
     * Which part of the stack this source documents. It lives in
     * config/sources.yaml and belongs here too, because retrieval scopes by
     * it — an assumption about Groq must never be judged against Gemini's
     * pages. Keeping it only in the config file meant the database could not
     * answer the one question retrieval needed to ask.
     */
    component: text("component").notNull().default("unknown"),
    /**
     * Hash of the NORMALISED text, not the raw response. Documentation pages
     * carry rotating build ids, nav menus and "last updated" stamps that
     * change on every fetch; hashing those would mark every page as changed
     * every time and drown the real edits.
     */
    normalisedHash: text("normalised_hash"),
    lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }),
    lastChangedAt: timestamp("last_changed_at", { withTimezone: true }),
    lastError: text("last_error"),
  },
  (t) => [uniqueIndex("sources_url_key").on(t.url)],
);

export const chunks = pgTable(
  "chunks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sourceId: uuid("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
    ordinal: integer("ordinal").notNull(),
    /**
     * The heading chain above this chunk, outermost first. A rate-limit table
     * separated from "Gemini 2.5 Flash > Free tier" is a grid of numbers
     * attached to nothing, so the chain travels with the content and is
     * embedded alongside it.
     */
    headingPath: text("heading_path").array().notNull().default(sql`'{}'::text[]`),
    kind: text("kind").notNull(),
    content: text("content").notNull(),
    tokenCount: integer("token_count").notNull().default(0),
    embedding: vector("embedding", { dimensions: 384 }),
    /** Which embedding model produced the vector. A change invalidates them all. */
    embeddingModel: text("embedding_model"),
  },
  (t) => [
    uniqueIndex("chunks_natural_key").on(t.sourceId, t.ordinal),
    index("chunks_source_idx").on(t.sourceId),
  ],
);

export const assumptions = pgTable(
  "assumptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    /** One falsifiable sentence. "Groq is generous" is not an assumption. */
    statement: text("statement").notNull(),
    component: text("component").notNull(),
    origin: assumptionOrigin("origin").notNull(),
    status: assumptionStatus("status").notNull().default("proposed"),
    /**
     * Suppressed checks keep running and keep recording verdicts; they only
     * stop notifying. Silencing is a claim about the operator's attention,
     * resolving would be a claim about the world.
     */
    suppressed: boolean("suppressed").notNull().default(false),
    firstConfirmedAt: timestamp("first_confirmed_at", { withTimezone: true }),
    lastConfirmedAt: timestamp("last_confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assumptions_project_idx").on(t.projectId, t.status)],
);

export const runs = pgTable("runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: runStatus("status").notNull().default("running"),
  /** Fraction of assumptions actually reached. A partial run is a run. */
  coverage: real("coverage"),
  /** Hash over the chunk set. Verdicts are never compared across versions. */
  corpusVersion: text("corpus_version").notNull(),
});

export const verdicts = pgTable(
  "verdicts",
  {
    runId: uuid("run_id").notNull().references(() => runs.id, { onDelete: "cascade" }),
    assumptionId: uuid("assumption_id").notNull().references(() => assumptions.id, { onDelete: "cascade" }),
    status: assumptionStatus("status").notNull(),
    reason: verdictReason("reason").notNull(),
    /** What the verifier actually saw. Lets a wrong verdict be traced to
     *  bad retrieval or bad judgement — two different bugs. */
    evidenceChunkIds: uuid("evidence_chunk_ids").array().notNull().default(sql`'{}'::uuid[]`),
    rationale: text("rationale"),
    /** The model string the provider RESOLVED to, not the one we asked for. */
    modelResolved: text("model_resolved"),
    promptVersion: text("prompt_version").notNull(),
    latencyMs: integer("latency_ms"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    /** Makes a resumed run idempotent: a retry after a timeout that actually
     *  succeeded updates one row rather than writing a second. */
    uniqueIndex("verdicts_natural_key").on(t.runId, t.assumptionId),
  ],
);

/**
 * Transitions, kept apart from verdicts because a notification is about a
 * CHANGE and needs its own history and its own confirmation timestamps.
 */
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    assumptionId: uuid("assumption_id").notNull().references(() => assumptions.id, { onDelete: "cascade" }),
    fromStatus: assumptionStatus("from_status").notNull(),
    toStatus: assumptionStatus("to_status").notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    /** Set once a second run agrees. Unconfirmed transitions never notify. */
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
  },
  (t) => [index("events_assumption_idx").on(t.assumptionId, t.openedAt)],
);

/**
 * Internal only, never shown to users. A verification system that cannot say
 * how often it is right is asking for trust it has not earned.
 */
export const goldExamples = pgTable("gold_examples", {
  id: uuid("id").primaryKey().defaultRandom(),
  statement: text("statement").notNull(),
  /** The replay fixture pinning the corpus state this label is true against. */
  fixtureId: text("fixture_id").notNull(),
  expectedStatus: assumptionStatus("expected_status").notNull(),
  expectedEvidenceChunkIds: uuid("expected_evidence_chunk_ids").array().notNull().default(sql`'{}'::uuid[]`),
  source: labelSource("source").notNull(),
  note: text("note"),
  labelledAt: timestamp("labelled_at", { withTimezone: true }).notNull().defaultNow(),
});
