import { eq, notInArray } from "drizzle-orm";
import pLimit from "p-limit";
import { db, closeDb } from "../lib/db/client.node";
import { chunks as chunksTable, sources as sourcesTable } from "../lib/db/schema";
import { loadSources } from "../lib/ingest/corpus";
import { fetchSource } from "../lib/ingest/fetch";
import { chunkHtml } from "../lib/ingest/chunker";
import { chunkMarkdown } from "../lib/ingest/chunk-markdown";
import { embed, EMBEDDING_MODEL } from "../lib/ingest/embed";

export async function ingest(opts: { force?: boolean; concurrency?: number }) {
  const sources = await loadSources();
  const limit = pLimit(opts.concurrency ?? 3);
  const started = new Date();

  console.log(`\nstill-true ingest · ${sources.length} sources · ${EMBEDDING_MODEL}\n`);

  const summary = {
    unchanged: 0, updated: 0, gone: 0, moved: 0, unreachable: 0, empty: 0, chunks: 0,
  };

  /*
   * Drop sources that are no longer in config/sources.yaml.
   *
   * Sources are keyed on URL, so repointing one (the Gemini docs moved twice
   * in an afternoon) leaves the old rows behind. They carry no component and
   * whatever chunks they last produced, which would stay searchable for
   * unscoped queries long after the config stopped mentioning them. Chunks
   * go with their source by cascade.
   */
  if (sources.length > 0) {
    const removed = await db
      .delete(sourcesTable)
      .where(notInArray(sourcesTable.url, sources.map((s) => s.url)))
      .returning({ key: sourcesTable.key, url: sourcesTable.url });
    for (const r of removed) console.log(`  removed     ${r.key.padEnd(22)} ${r.url}`);
  }

  await Promise.all(
    sources.map((src) =>
      limit(async () => {
        const [row] = await db
          .insert(sourcesTable)
          .values({ key: src.key, url: src.url, component: src.component })
          // Component is updated on every ingest, not only on insert.
          // config/sources.yaml is the source of truth for it, and a row that
          // kept a stale label would be invisible to scoped retrieval while
          // looking perfectly healthy in the table.
          .onConflictDoUpdate({
            target: sourcesTable.url,
            set: { key: src.key, component: src.component },
          })
          .returning();

        const result = await fetchSource(src.url);

        if (result.kind === "gone") {
          // A finding, not an error: the page the evidence came from has been
          // removed, which is one of the ways an assumption silently loses
          // its ground. Recorded, and the old chunks are deliberately kept so
          // verdicts that cited them stay traceable.
          summary.gone++;
          await db
            .update(sourcesTable)
            .set({ lastFetchedAt: started, lastError: `gone (HTTP ${result.status})` })
            .where(eq(sourcesTable.id, row.id));
          console.log(`  gone        ${src.key.padEnd(22)} HTTP ${result.status}`);
          return;
        }

        if (result.kind === "moved") {
          /*
           * The URL answered, but with a different site. Treated like `gone`
           * rather than an error: whether the content moved or was replaced,
           * the answer to "is this still true?" is no longer at this address,
           * and continuing to embed whatever came back would quietly fill the
           * corpus with a landing page.
           */
          summary.moved++;
          await db
            .update(sourcesTable)
            .set({ lastFetchedAt: started, lastError: `redirects to ${result.to}` })
            .where(eq(sourcesTable.id, row.id));
          console.log(`  moved       ${src.key.padEnd(22)} now redirects to ${result.to}`);
          return;
        }

        if (result.kind === "unreachable") {
          summary.unreachable++;
          await db
            .update(sourcesTable)
            .set({ lastFetchedAt: started, lastError: result.detail })
            .where(eq(sourcesTable.id, row.id));
          console.log(`  unreachable ${src.key.padEnd(22)} ${result.detail}`);
          return;
        }

        if (!opts.force && row.normalisedHash === result.normalised.hash) {
          summary.unchanged++;
          await db
            .update(sourcesTable)
            .set({ lastFetchedAt: started, lastError: null })
            .where(eq(sourcesTable.id, row.id));
          console.log(`  unchanged   ${src.key.padEnd(22)} ${result.normalised.hash.slice(0, 8)}`);
          return;
        }

        // Prefer the markdown representation where a site publishes one: it
        // has no navigation, no banner and no framework shell, and it cannot
        // be served differently to a non-browser client.
        const isMarkdown =
          /text\/(plain|markdown)/i.test(result.contentType) ||
          /\.(md|md\.txt|txt)$/i.test(new URL(src.url).pathname);
        const parsed = isMarkdown
          ? chunkMarkdown(result.raw)
          : chunkHtml(result.normalised.html);
        if (parsed.length === 0) {
          // Counted apart from unreachable on purpose. The page answered; we
          // failed to read it. Calling that "unreachable" sends whoever reads
          // this output to check the network, which is the one thing already
          // known to be working.
          summary.empty++;
          await db
            .update(sourcesTable)
            .set({
              lastFetchedAt: started,
              lastError: `fetched ${result.normalised.html.length}B but produced no chunks`,
            })
            .where(eq(sourcesTable.id, row.id));
          console.log(
            `  empty       ${src.key.padEnd(22)} fetched ${result.normalised.html.length}B, ` +
              `parsed to nothing — run with --inspect ${src.key}`,
          );
          return;
        }

        /*
         * Put the component at the head of every chunk.
         *
         * Documentation almost never names its own product in the body. Groq's
         * rate-limit page is titled "Rate limits" and its headings are
         * "Rate limits > Free tier"; the word "Groq" appears nowhere a chunk
         * would carry it. Gemini's page, by contrast, says "Gemini API rate
         * limits" throughout.
         *
         * The result was that "Groq free tier requests per day" retrieved
         * eight Gemini chunks and zero Groq ones — every arm of the search
         * agreed, because the only token that distinguishes the two sources
         * was absent from one of them. Both the vector and the keyword arm
         * need the component in the text to have any chance.
         *
         * Same reasoning as the heading path: identity that lives only in
         * metadata cannot be matched on.
         */
        const owned = parsed.map((c) => ({
          ...c,
          headingPath: [src.component, ...c.headingPath],
          content: `${src.component}\n${c.content}`,
        }));

        const vectors = await embed(owned.map((c) => c.content));

        /*
         * Replace a source's chunks in one transaction. A half-written source
         * is worse than no source at all, because retrieval would silently be
         * searching an incomplete page and nothing would say so.
         */
        await db.transaction(async (tx) => {
          await tx.delete(chunksTable).where(eq(chunksTable.sourceId, row.id));
          await tx.insert(chunksTable).values(
            owned.map((c, i) => ({
              sourceId: row.id,
              ordinal: c.ordinal,
              headingPath: c.headingPath,
              kind: c.kind,
              content: c.content,
              tokenCount: Math.ceil(c.content.length / 4),
              embedding: vectors[i],
              embeddingModel: EMBEDDING_MODEL,
            })),
          );
          await tx
            .update(sourcesTable)
            .set({
              normalisedHash: result.normalised.hash,
              lastFetchedAt: started,
              lastChangedAt: started,
              lastError: null,
            })
            .where(eq(sourcesTable.id, row.id));
        });

        summary.updated++;
        summary.chunks += parsed.length;
        const tables = parsed.filter((c) => c.kind === "table").length;
        console.log(
          `  updated     ${src.key.padEnd(22)} ${String(parsed.length).padStart(3)} chunks` +
            (tables > 0 ? ` (${tables} tables)` : ""),
        );
      }),
    ),
  );

  console.log(
    `\n  ${summary.updated} updated · ${summary.unchanged} unchanged · ` +
      `${summary.gone} gone · ${summary.moved} moved · ${summary.unreachable} unreachable · ` +
      `${summary.empty} unparsed · ${summary.chunks} chunks written\n`,
  );

  await closeDb();
}
