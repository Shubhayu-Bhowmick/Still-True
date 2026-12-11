CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."assumption_origin" AS ENUM('planner', 'pinned', 'manual');--> statement-breakpoint
CREATE TYPE "public"."assumption_status" AS ENUM('proposed', 'holding', 'broken', 'unverifiable', 'contested');--> statement-breakpoint
CREATE TYPE "public"."label_source" AS ENUM('curated', 'user_correction', 'retrospective');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('running', 'complete', 'degraded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."verdict_reason" AS ENUM('supported', 'contradicted', 'conflicting_sources', 'no_evidence', 'fetch_failed', 'provider_unavailable');--> statement-breakpoint
CREATE TABLE "assumptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"component" text NOT NULL,
	"origin" "assumption_origin" NOT NULL,
	"status" "assumption_status" DEFAULT 'proposed' NOT NULL,
	"suppressed" boolean DEFAULT false NOT NULL,
	"first_confirmed_at" timestamp with time zone,
	"last_confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chunks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"heading_path" text[] DEFAULT '{}'::text[] NOT NULL,
	"kind" text NOT NULL,
	"content" text NOT NULL,
	"token_count" integer DEFAULT 0 NOT NULL,
	"embedding" vector(384),
	"embedding_model" text
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assumption_id" uuid NOT NULL,
	"from_status" "assumption_status" NOT NULL,
	"to_status" "assumption_status" NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"confirmed_at" timestamp with time zone,
	"notified_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "gold_examples" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"statement" text NOT NULL,
	"fixture_id" text NOT NULL,
	"expected_status" "assumption_status" NOT NULL,
	"expected_evidence_chunk_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"source" "label_source" NOT NULL,
	"note" text,
	"labelled_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"stack" jsonb NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" "run_status" DEFAULT 'running' NOT NULL,
	"coverage" real,
	"corpus_version" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"url" text NOT NULL,
	"normalised_hash" text,
	"last_fetched_at" timestamp with time zone,
	"last_changed_at" timestamp with time zone,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "verdicts" (
	"run_id" uuid NOT NULL,
	"assumption_id" uuid NOT NULL,
	"status" "assumption_status" NOT NULL,
	"reason" "verdict_reason" NOT NULL,
	"evidence_chunk_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"rationale" text,
	"model_resolved" text,
	"prompt_version" text NOT NULL,
	"latency_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assumptions" ADD CONSTRAINT "assumptions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chunks" ADD CONSTRAINT "chunks_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_assumption_id_assumptions_id_fk" FOREIGN KEY ("assumption_id") REFERENCES "public"."assumptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verdicts" ADD CONSTRAINT "verdicts_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verdicts" ADD CONSTRAINT "verdicts_assumption_id_assumptions_id_fk" FOREIGN KEY ("assumption_id") REFERENCES "public"."assumptions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assumptions_project_idx" ON "assumptions" USING btree ("project_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "chunks_natural_key" ON "chunks" USING btree ("source_id","ordinal");--> statement-breakpoint
CREATE INDEX "chunks_source_idx" ON "chunks" USING btree ("source_id");--> statement-breakpoint
CREATE INDEX "events_assumption_idx" ON "events" USING btree ("assumption_id","opened_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sources_url_key" ON "sources" USING btree ("url");--> statement-breakpoint
CREATE UNIQUE INDEX "verdicts_natural_key" ON "verdicts" USING btree ("run_id","assumption_id");--> statement-breakpoint
-- Vector index. Built after the table exists; HNSW over cosine distance,
-- which is what normalised embeddings want.
CREATE INDEX IF NOT EXISTS "chunks_embedding_idx" ON "chunks"
  USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
-- Keyword arm of hybrid retrieval. Assumptions hinge on exact tokens --
-- gemini-3.8-flash, neon-http, 0.29, 1000 -- which embeddings rank badly
-- and which a full-text index finds reliably. Both arms, one database.
CREATE INDEX IF NOT EXISTS "chunks_fts_idx" ON "chunks"
  USING gin (to_tsvector('english', "content"));
