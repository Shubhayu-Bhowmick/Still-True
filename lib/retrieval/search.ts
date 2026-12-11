import { sql } from "drizzle-orm";
import { db } from "../db/client.node";
import { embedQuery } from "../ingest/embed";

/**
 * Hybrid retrieval.
 *
 * There are two retrieval problems in this system and this is the harder one.
 * Answering takes a question and finds passages about it. VERIFYING takes a
 * statement and looks for evidence that supports or contradicts it — the query
 * is an assertion, and it is full of exact tokens: gemini-3.8-flash,
 * neon-http, 0.29, 1000.
 *
 * Embeddings are poor at exact match on identifiers and numbers, which is
 * precisely what these checks hinge on. So the keyword arm finds the row
 * containing a specific model id, the vector arm finds the paragraph that
 * discusses the concept without naming it, and both are needed.
 */

export interface Hit {
  chunkId: string;
  sourceId: string;
  sourceKey: string;
  url: string;
  headingPath: string[];
  content: string;
  /** Where it placed in each arm, for debugging a bad retrieval later. */
  vectorRank: number | null;
  keywordRank: number | null;
  score: number;
}

export interface SearchOptions {
  /** Restrict to sources for this component. Omit to search everything. */
  component?: string | null;
  /** Candidates pulled from each arm before fusion. */
  perArm?: number;
  limit?: number;
  /** Below this fused score, nothing is returned at all — see `no evidence`. */
  minScore?: number;
}

/**
 * Reciprocal rank fusion.
 *
 * Chosen over a weighted score blend because the two arms produce scores on
 * incomparable scales — cosine distance and ts_rank cannot be added without
 * inventing a weighting, and a weighting would need its own evaluation to
 * justify. RRF uses only the ORDER each arm produced, needs no tuning, and
 * degrades gracefully when one arm returns nothing.
 */
const RRF_K = 60;
const rrf = (rank: number) => 1 / (RRF_K + rank);

/**
 * Scope retrieval to one component when the caller knows which one it means.
 *
 * This is a hard filter rather than a boost, and the reason is correctness
 * rather than precision. Gemini's documented "20 RPM" is not weak evidence
 * about Groq's rate limits — it is not evidence at all, and a model handed
 * both pages can read a number off the wrong vendor and be confident about
 * it. Asking for Groq's free tier previously returned six Gemini chunks out
 * of eight, every one of them a chance to answer the right question from the
 * wrong product.
 *
 * It also makes "contested" mean something: two sources disagreeing about
 * one component, rather than two vendors having different limits.
 */
export async function search(query: string, opts: SearchOptions = {}): Promise<Hit[]> {
  const perArm = opts.perArm ?? 20;
  const limit = opts.limit ?? 8;
  const minScore = opts.minScore ?? rrf(perArm) * 1.0001;

  // embedQuery, not embed: the instruction prefix belongs on the query only.
  const component = opts.component ?? null;
  const vector = await embedQuery(query);
  const literal = `[${vector.join(",")}]`;

  const rows = await db.execute<{
    chunk_id: string;
    source_id: string;
    source_key: string;
    url: string;
    heading_path: string[];
    content: string;
    vector_rank: number | null;
    keyword_rank: number | null;
  }>(sql`
    with v as (
      select c.id, row_number() over (order by c.embedding <=> ${literal}::vector) as rank
      from chunks c
      join sources s2 on s2.id = c.source_id
      where c.embedding is not null
        and (${component}::text is null or lower(s2.component) = lower(${component}))
      order by c.embedding <=> ${literal}::vector
      limit ${perArm}
    ),
    /*
     * The keyword arm ORs its terms. plainto_tsquery ANDs them, which means a
     * statement like "Groq free tier requests per day limit" only matches a
     * chunk containing all seven lexemes — essentially nothing. The arm
     * returned empty on every realistic query, the left join dropped it, and
     * the hybrid search quietly degraded to vector-only for months of
     * imagined use. A keyword arm that never fires is worse than none,
     * because its presence is what justifies not tuning the vector side.
     *
     * plainto_tsquery still does the parsing, stemming and sanitising; only
     * the operator is rewritten, so the query text is never interpolated and
     * ts_rank still ranks by how much of the query a chunk actually matched.
     */
    k as (
      select c.id,
             row_number() over (
               order by ts_rank(to_tsvector('english', c.content), q.tsq) desc, c.id
             ) as rank
      from chunks c
           join sources s3 on s3.id = c.source_id,
           lateral (
             select replace(plainto_tsquery('english', ${query})::text, '&', '|')::tsquery as tsq
           ) q
      where q.tsq is not null
        and (${component}::text is null or lower(s3.component) = lower(${component}))
        and to_tsvector('english', c.content) @@ q.tsq
      limit ${perArm}
    )
    select c.id as chunk_id, c.source_id, s.key as source_key, s.url,
           c.heading_path, c.content,
           v.rank as vector_rank, k.rank as keyword_rank
    from chunks c
      join sources s on s.id = c.source_id
      left join v on v.id = c.id
      left join k on k.id = c.id
    where v.id is not null or k.id is not null
  `);

  const hits: Hit[] = rows.rows.map((r) => ({
    chunkId: r.chunk_id,
    sourceId: r.source_id,
    sourceKey: r.source_key,
    url: r.url,
    headingPath: r.heading_path ?? [],
    content: r.content,
    vectorRank: r.vector_rank === null ? null : Number(r.vector_rank),
    keywordRank: r.keyword_rank === null ? null : Number(r.keyword_rank),
    score:
      (r.vector_rank === null ? 0 : rrf(Number(r.vector_rank))) +
      (r.keyword_rank === null ? 0 : rrf(Number(r.keyword_rank))),
  }));

  return hits
    .filter((h) => h.score > minScore)
    /*
     * Ties broken by chunk id, never left to the database's row order. Two
     * chunks with identical fused scores must come back in the same order on
     * every run, or the determinism claim is false in a way no test that only
     * checks the model would catch.
     */
    .sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId))
    .slice(0, limit);
}
