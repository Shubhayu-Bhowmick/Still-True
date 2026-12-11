/**
 * The fusion arithmetic, pulled out so it can be tested without a database.
 * Everything in the search path that can be wrong without erroring lives here.
 */

export const RRF_K = 60;
export const rrf = (rank: number) => 1 / (RRF_K + rank);

export interface Ranked {
  id: string;
  vectorRank: number | null;
  keywordRank: number | null;
}

export interface Fused extends Ranked {
  score: number;
}

export function fuse(items: Ranked[]): Fused[] {
  return items
    .map((i) => ({
      ...i,
      score:
        (i.vectorRank === null ? 0 : rrf(i.vectorRank)) +
        (i.keywordRank === null ? 0 : rrf(i.keywordRank)),
    }))
    // Deterministic tie-break. Equal scores must order the same way every run.
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
