import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { getDb } from "./client";
import { assumptions, chunks, events, projects, runs, sources, verdicts } from "./schema";

export interface DashboardAssumption {
  id: string;
  statement: string;
  component: string;
  status: "proposed" | "holding" | "broken" | "unverifiable" | "contested";
  suppressed: boolean;
  lastConfirmedAt: Date | null;
  rationale: string | null;
  reason: string | null;
  evidence: { content: string; url: string; sourceKey: string }[];
}

export async function loadProject(slug: string) {
  const db = getDb();
  const project = await db.query.projects.findFirst({ where: eq(projects.slug, slug) });
  if (!project) return null;

  const rows = await db
    .select()
    .from(assumptions)
    .where(eq(assumptions.projectId, project.id))
    .orderBy(assumptions.component, assumptions.statement);

  const [latest] = await db
    .select()
    .from(runs)
    .where(eq(runs.projectId, project.id))
    .orderBy(desc(runs.startedAt))
    .limit(1);

  /*
   * The dashboard reads verdicts, never calls a model. By the time anyone
   * loads this page every judgement is already a row — which is what makes
   * the page fast, cheap, and identical for every viewer.
   */
  const latestVerdicts = latest
    ? await db.select().from(verdicts).where(eq(verdicts.runId, latest.id))
    : [];

  const evidenceIds = [...new Set(latestVerdicts.flatMap((v) => v.evidenceChunkIds))];
  const evidenceRows = evidenceIds.length
    ? await db
        .select({
          id: chunks.id,
          content: chunks.content,
          url: sources.url,
          sourceKey: sources.key,
        })
        .from(chunks)
        .innerJoin(sources, eq(sources.id, chunks.sourceId))
        .where(inArray(chunks.id, evidenceIds))
    : [];
  const byId = new Map(evidenceRows.map((e) => [e.id, e]));

  const list: DashboardAssumption[] = rows.map((a) => {
    const v = latestVerdicts.find((x) => x.assumptionId === a.id);
    return {
      id: a.id,
      statement: a.statement,
      component: a.component,
      status: a.status,
      suppressed: a.suppressed,
      lastConfirmedAt: a.lastConfirmedAt,
      rationale: v?.rationale ?? null,
      reason: v?.reason ?? null,
      evidence: (v?.evidenceChunkIds ?? [])
        .map((id) => byId.get(id))
        .filter((e): e is NonNullable<typeof e> => !!e)
        .map((e) => ({ content: e.content, url: e.url, sourceKey: e.sourceKey })),
    };
  });

  // Unconfirmed transitions: a change seen once and awaiting a second
  // agreeing run. Shown as "watching" rather than hidden, so the dashboard
  // never looks calm while something is mid-flight.
  const pending = rows.length
    ? await db
        .select({ assumptionId: events.assumptionId, toStatus: events.toStatus })
        .from(events)
        .where(
          and(
            inArray(events.assumptionId, rows.map((r) => r.id)),
            isNull(events.confirmedAt),
          ),
        )
    : [];

  return { project, assumptions: list, latestRun: latest ?? null, pending };
}
