import { createHash } from "node:crypto";

/**
 * Normalisation before hashing, and this is the part that decides whether
 * change detection is useful or noise.
 *
 * Documentation pages carry things that change on every single fetch and mean
 * nothing: build ids in asset URLs, CSRF tokens, "last updated" stamps,
 * rotating nav highlights, copyright years. Hash the raw response and every
 * page looks changed every time, so the real edits — the ones that move a
 * number from 250 to 20 — are buried under hundreds of false ones.
 *
 * The normaliser is therefore not a tidy-up step. It is the signal-to-noise
 * ratio of the entire change-detection feature.
 */

const STRIP_BLOCKS = [
  /<script\b[\s\S]*?<\/script>/gi,
  /<style\b[\s\S]*?<\/style>/gi,
  /<noscript\b[\s\S]*?<\/noscript>/gi,
  /<svg\b[\s\S]*?<\/svg>/gi,
  /<!--[\s\S]*?-->/g,
];

const VOLATILE = [
  /*
   * Volatile meta tags. Caught by a test: a CSRF token is written as
   * <meta name="csrf-token" content="..."> rather than csrf-token="...",
   * so an attribute-name rule never matches it and the rotating value
   * survives into the hash. One such tag is enough to make every page look
   * changed on every fetch.
   */
  /<meta\b[^>]*\b(?:name|property|http-equiv)="[^"]*(?:csrf|token|nonce|build|version|hash|time|date)[^"]*"[^>]*>/gi,
  // Asset fingerprints: /_next/static/chunks/main-8f3c21ae.js
  /\b[-._][0-9a-f]{8,40}\.(js|css|woff2?|png|svg|jpg)\b/gi,
  // Cache-busting query strings
  /\?(v|ver|version|t|ts|hash|build)=[^"'\s&]+/gi,
  // Integrity attributes, nonces, CSRF tokens
  /\b(integrity|nonce|csrf[-_]?token)="[^"]*"/gi,
  // ISO timestamps and common "last updated" dates
  /\b\d{4}-\d{2}-\d{2}T[\d:.]+Z?\b/g,
  // Long hex or base64-ish runs that are almost always ids
  /\b[0-9a-f]{32,}\b/gi,
];

export interface Normalised {
  html: string;
  hash: string;
}

export function normalise(raw: string): Normalised {
  let html = raw;
  for (const re of STRIP_BLOCKS) html = html.replace(re, "");
  for (const re of VOLATILE) html = html.replace(re, "");

  html = html
    .replace(/\r\n/g, "\n")
    .replace(/>\s+</g, "><")
    .replace(/[ \t]+/g, " ")
    .trim();

  return {
    html,
    hash: createHash("sha256").update(html).digest("hex"),
  };
}
