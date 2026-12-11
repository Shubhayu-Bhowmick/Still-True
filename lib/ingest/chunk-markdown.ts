import type { Chunk, ChunkOptions } from "./chunker";

/**
 * Chunk a markdown document.
 *
 * This exists because several documentation sites now publish a plain
 * markdown copy of each page beside the HTML one — ai.google.dev serves
 * `<page>.md.txt`, and the llms.txt convention is spreading. Where that copy
 * exists it is strictly the better source: no navigation, no cookie banner,
 * no framework shell, and no chance of being served a different page than a
 * browser would get. Scraping rendered HTML is the fallback, not the default.
 *
 * The rules mirror the HTML chunker, because a verdict should not depend on
 * which representation of a page we happened to read: headings form a path
 * that is prefixed into the content so it is embedded alongside the numbers,
 * and tables stay whole.
 */

const DEFAULT_MAX = 1600;

const isHeading = (line: string) => /^#{1,6}\s+/.test(line);
const headingDepth = (line: string) => (line.match(/^#+/)?.[0].length ?? 1) - 1;
const headingText = (line: string) => line.replace(/^#{1,6}\s+/, "").trim();
const isTableRow = (line: string) => /^\s*\|/.test(line);

export function chunkMarkdown(markdown: string, opts: ChunkOptions = {}): Chunk[] {
  const maxChars = opts.maxChars ?? DEFAULT_MAX;
  const lines = markdown.split("\n");

  const chunks: Chunk[] = [];
  let path: string[] = [];
  let buffer: string[] = [];
  let kind: Chunk["kind"] = "prose";

  const flush = () => {
    const body = buffer.join("\n").trim();
    buffer = [];
    if (!body) return;
    // The heading chain is prefixed into the content rather than kept only as
    // metadata. A row reading "| Free | 20 |" means nothing on its own; with
    // "Gemini API > Rate limits > Free tier" above it, the embedding carries
    // what the number is about.
    const prefix = path.length ? `${path.join(" > ")}\n\n` : "";
    chunks.push({
      ordinal: chunks.length,
      headingPath: [...path],
      kind,
      content: prefix + body,
    });
    kind = "prose";
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (isHeading(line)) {
      flush();
      const depth = headingDepth(line);
      path = [...path.slice(0, depth), headingText(line)];
      continue;
    }

    // A fenced block is opaque: splitting it produces two fragments that are
    // each invalid, and neither retrieves well.
    if (/^\s*```/.test(line)) {
      flush();
      const block = [line];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) block.push(lines[i++]);
      if (i < lines.length) block.push(lines[i]);
      buffer = block;
      kind = "code";
      flush();
      continue;
    }

    if (isTableRow(line)) {
      flush();
      const table: string[] = [];
      while (i < lines.length && isTableRow(lines[i])) table.push(lines[i++]);
      i--;
      kind = "table";
      // Oversized tables split by row with the header repeated, so a chunk
      // from the middle still says which column is which.
      const header = table.slice(0, 2);
      const headerLen = header.join("\n").length;
      if (table.join("\n").length <= maxChars) {
        buffer = table;
        flush();
      } else {
        let batch = [...header];
        for (const row of table.slice(2)) {
          if (batch.join("\n").length + row.length > maxChars && batch.length > header.length) {
            buffer = batch;
            kind = "table";
            flush();
            batch = [...header];
          }
          batch.push(row);
        }
        if (batch.join("\n").length > headerLen) {
          buffer = batch;
          kind = "table";
          flush();
        }
      }
      continue;
    }

    buffer.push(line);
    if (buffer.join("\n").length >= maxChars) {
      // Break at the last blank line so a paragraph is not cut mid-sentence.
      const text = buffer.join("\n");
      const cut = text.lastIndexOf("\n\n");
      if (cut > maxChars / 2) {
        const keep = text.slice(cut + 2);
        buffer = text.slice(0, cut).split("\n");
        flush();
        buffer = keep.split("\n");
      } else {
        flush();
      }
    }
  }
  flush();

  return chunks.map((c, i) => ({ ...c, ordinal: i }));
}
