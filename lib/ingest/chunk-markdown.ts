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

/**
 * Documentation sites template their markdown. Google's uses Liquid-style
 * tags: {% table %}, {% button %}, {% tabs %}, {% tab "Tier 1" %}.
 *
 * Most are presentation and are dropped. Tab labels are not: on the rate
 * limits page each tier's table sits inside a {% tab %} whose label is the
 * only thing saying which tier it is. Drop the label and a chunk reads
 * "Gemini 2.5 Pro | 5,000,000" with no tier anywhere in it — retrievable for
 * the wrong question, and confidently wrong when retrieved. Labels are
 * promoted to headings so they join the heading path instead.
 */
export function stripTemplateTags(markdown: string): string {
  // Paired presentation directives go whole, label and all. A button's text
  // is UI, and "View limits" embedded as prose is a sentence the retriever
  // can match on that states no fact.
  const out = markdown.replace(
    /\{%-?\s*(button|link|include)\b[\s\S]*?-?%\}[\s\S]*?\{%-?\s*end\1\s*-?%\}/gi,
    "",
  );

  return out.replace(/\{%-?\s*([\s\S]*?)\s*-?%\}/g, (_match, body: string) => {
    const tab = /^tab\b\s*(?:name\s*=\s*)?["']?([^"'%]+?)["']?\s*$/i.exec(body.trim());
    if (tab && tab[1].trim()) return `\n#### ${tab[1].trim()}\n`;
    return "";
  });
}

const isHeading = (line: string) => /^#{1,6}\s+/.test(line);
const headingDepth = (line: string) => (line.match(/^#+/)?.[0].length ?? 1) - 1;
const headingText = (line: string) => line.replace(/^#{1,6}\s+/, "").trim();
const isTableRow = (line: string) => /^\s*\|/.test(line);

export function chunkMarkdown(markdown: string, opts: ChunkOptions = {}): Chunk[] {
  const maxChars = opts.maxChars ?? DEFAULT_MAX;
  const lines = stripTemplateTags(markdown).split("\n");

  const chunks: Chunk[] = [];
  /*
   * Each entry carries the depth it was declared at, rather than relying on
   * its index in the array.
   *
   * Markdown skips heading levels freely, and the tab labels promoted above
   * land at depth 3 directly beneath a depth-1 heading. Slicing by index then
   * keeps the previous sibling: the second tier's table inherits "Tier 1" as
   * well as "Tier 2", and a chunk claiming both tiers is worse than one
   * claiming neither.
   */
  let stack: { depth: number; text: string }[] = [];
  let buffer: string[] = [];
  let kind: Chunk["kind"] = "prose";

  const path = () => stack.map((e) => e.text);

  const flush = () => {
    const body = buffer.join("\n").trim();
    buffer = [];
    if (!body) return;
    // The heading chain is prefixed into the content rather than kept only as
    // metadata. A row reading "| Free | 20 |" means nothing on its own; with
    // "Gemini API > Rate limits > Free tier" above it, the embedding carries
    // what the number is about.
    const prefix = stack.length ? `${path().join(" > ")}\n\n` : "";
    chunks.push({
      ordinal: chunks.length,
      headingPath: path(),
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
      // Drop every open heading at this depth or deeper, then open this one.
      stack = [...stack.filter((e) => e.depth < depth), { depth, text: headingText(line) }];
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
