import { unified } from "unified";
import rehypeParse from "rehype-parse";
import { toString } from "hast-util-to-string";

/**
 * Structural chunking.
 *
 * The usual approach — slide a fixed character window over the text — is
 * catastrophic for documentation, because documentation is mostly tables. Cut
 * a rate-limit table away from the heading above it and you are left with a
 * grid of numbers attached to nothing: retrieve that chunk and a verifier sees
 * `250` with no indication of which model, which tier, or what unit.
 *
 * So chunks are built from the HTML tree instead of the string. A table stays
 * whole, a code block stays whole, and everything carries the chain of
 * headings above it.
 */

export type ChunkKind = "prose" | "table" | "code" | "list";

export interface Chunk {
  ordinal: number;
  headingPath: string[];
  kind: ChunkKind;
  /** Heading chain plus body. Embedded as one string, deliberately. */
  content: string;
}

export interface ChunkOptions {
  /** Soft ceiling in characters. bge-small truncates past ~512 tokens, and
   *  four characters per token is close enough for prose and tables. */
  maxChars?: number;
}

const DEFAULT_MAX = 1600;

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  children?: HastNode[];
  properties?: Record<string, unknown>;
}

const HEADINGS: Record<string, number> = { h1: 1, h2: 2, h3: 3, h4: 4, h5: 5, h6: 6 };
const SKIP = new Set(["script", "style", "nav", "noscript", "svg", "footer", "head"]);

const squash = (s: string) => s.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

/** Heading chain, outermost first, prefixed to the body before embedding. */
const compact = (path: string[]): string[] => path.filter((p) => p && p.length > 0);

function withPath(path: string[], body: string): string {
  const parts = compact(path);
  return parts.length > 0 ? `${parts.join(" > ")}\n\n${body}` : body;
}

/** A hast table rendered as pipe rows: compact, and the shape a model reads. */
function tableToRows(node: HastNode): { header: string | null; rows: string[] } {
  const rows: string[] = [];
  let header: string | null = null;

  const walkRows = (n: HastNode) => {
    if (n.tagName === "tr") {
      const cells: string[] = [];
      let isHeader = false;
      for (const c of n.children ?? []) {
        if (c.tagName === "th" || c.tagName === "td") {
          if (c.tagName === "th") isHeader = true;
          cells.push(squash(toString(c as never)).replace(/\|/g, "\\|"));
        }
      }
      if (cells.length === 0) return;
      const line = `| ${cells.join(" | ")} |`;
      if (isHeader && header === null) header = line;
      else rows.push(line);
      return;
    }
    for (const c of n.children ?? []) walkRows(c);
  };

  walkRows(node);
  return { header, rows };
}

export function chunkHtml(html: string, opts: ChunkOptions = {}): Chunk[] {
  const maxChars = opts.maxChars ?? DEFAULT_MAX;
  const tree = unified().use(rehypeParse, { fragment: false }).parse(html) as unknown as HastNode;

  const chunks: Chunk[] = [];
  const path: string[] = [];
  let buffer: string[] = [];
  let bufferPath: string[] = [];

  const push = (kind: ChunkKind, body: string, forPath: string[]) => {
    const text = squash(body);
    if (!text) return;
    chunks.push({
      ordinal: chunks.length,
      headingPath: compact(forPath),
      kind,
      content: withPath(forPath, text),
    });
  };

  /** Prose accumulates under its heading and is only cut when it overflows. */
  const flushProse = () => {
    if (buffer.length === 0) return;
    push("prose", buffer.join("\n\n"), bufferPath);
    buffer = [];
  };

  const addProse = (text: string) => {
    const t = squash(text);
    if (!t) return;
    if (buffer.length === 0) bufferPath = [...path];
    const projected = buffer.join("\n\n").length + t.length + 2;
    if (projected > maxChars) flushProse();
    if (buffer.length === 0) bufferPath = [...path];
    buffer.push(t);
  };

  const emitTable = (node: HastNode) => {
    const forPath = [...path];
    const { header, rows } = tableToRows(node);
    const whole = [header, ...rows].filter(Boolean).join("\n");

    if (whole.length <= maxChars) {
      push("table", whole, forPath);
      return;
    }

    /*
     * Too large to keep intact. Split by rows rather than by characters, and
     * repeat the header on every piece — a row that has lost its column names
     * is as useless as a table that has lost its heading.
     */
    let group: string[] = [];
    const flushGroup = () => {
      if (group.length === 0) return;
      push("table", [header, ...group].filter(Boolean).join("\n"), forPath);
      group = [];
    };
    for (const row of rows) {
      const projected = (header?.length ?? 0) + group.join("\n").length + row.length + 2;
      if (group.length > 0 && projected > maxChars) flushGroup();
      group.push(row);
    }
    flushGroup();
  };

  const walk = (node: HastNode) => {
    if (node.type === "comment") return;
    if (node.type === "text") {
      addProse(node.value ?? "");
      return;
    }
    const tag = node.tagName;
    if (tag && SKIP.has(tag)) return;

    if (tag && HEADINGS[tag]) {
      flushProse();
      const level = HEADINGS[tag];
      const text = squash(toString(node as never));
      /*
       * Truncate, then fill, then set. The order matters: assigning
       * `path.length = level - 1` on a shorter array EXTENDS it with holes,
       * which made the while-loop below dead code and left `undefined` at the
       * skipped index. Those reached Postgres as NULL elements in a NOT NULL
       * text[], and reached the embedding as "Rate limits > Batch >  > Tier 1".
       *
       * Docs skip heading levels constantly — an h2 followed by an h4 is
       * ordinary — so this was not an edge case.
       */
      path.length = Math.min(path.length, level - 1);
      while (path.length < level - 1) path.push("");
      path[level - 1] = text;
      return;
    }

    if (tag === "table") {
      flushProse();
      emitTable(node);
      return;
    }

    if (tag === "pre") {
      // Never split. Half a code block is noise that retrieves well and
      // teaches nothing.
      flushProse();
      push("code", toString(node as never), [...path]);
      return;
    }

    if (tag === "ul" || tag === "ol") {
      flushProse();
      const items = (node.children ?? [])
        .filter((c) => c.tagName === "li")
        .map((c) => `- ${squash(toString(c as never))}`)
        .filter((l) => l.length > 2);
      if (items.length > 0) push("list", items.join("\n"), [...path]);
      return;
    }

    for (const child of node.children ?? []) walk(child);
  };

  walk(tree);
  flushProse();

  return chunks.map((c, i) => ({ ...c, ordinal: i }));
}
