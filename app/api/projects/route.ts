import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/client";
import { assumptions, projects } from "@/lib/db/schema";
import { newSlug } from "@/lib/slug";

export const maxDuration = 30;

interface Incoming {
  name?: unknown;
  stack?: unknown;
  description?: unknown;
  assumptions?: unknown;
}

/**
 * Create a project from the assumptions the user kept.
 *
 * Only approved statements are stored, and they arrive as `holding` rather
 * than `proposed` — the approval already happened in the browser, and the
 * first run is what will actually test them.
 */
export async function POST(request: Request) {
  let body: Incoming;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "The request was not valid JSON." }, { status: 400 });
  }

  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : "Untitled project";
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 2000) : "";
  const stack = Array.isArray(body.stack)
    ? body.stack.filter((s): s is string => typeof s === "string").slice(0, 60)
    : [];

  const approved = Array.isArray(body.assumptions)
    ? (body.assumptions as { statement?: unknown; component?: unknown }[])
        .filter((a) => typeof a?.statement === "string" && a.statement.trim().length > 0)
        .map((a) => ({
          statement: String(a.statement).trim().slice(0, 400),
          component: typeof a.component === "string" ? a.component.trim().slice(0, 60) : "unknown",
        }))
        .slice(0, 40)
    : [];

  if (approved.length === 0) {
    return NextResponse.json({ error: "Keep at least one statement to watch." }, { status: 400 });
  }

  const slug = newSlug();

  try {
    const db = getDb();
    const [project] = await db
      .insert(projects)
      .values({ slug, name, stack, description })
      .returning();

    await db.insert(assumptions).values(
      approved.map((a) => ({
        projectId: project.id,
        statement: a.statement,
        component: a.component,
        origin: "planner" as const,
        status: "holding" as const,
      })),
    );

    return NextResponse.json({ slug }, { status: 201 });
  } catch (err) {
    console.error("project create failed", err);
    return NextResponse.json({ error: "The watch list could not be saved right now. Try again in a minute." }, { status: 503 });
  }
}
