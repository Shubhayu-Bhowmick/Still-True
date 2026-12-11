import { NextResponse } from "next/server";
import { plan } from "@/lib/agents/planner";

export const maxDuration = 60;

/**
 * Propose assumptions for a stack. Writes nothing — the user has not approved
 * anything yet, and storing unapproved statements would mean later alerting
 * on something nobody endorsed.
 */
export async function POST(request: Request) {
  let body: { stack?: unknown; description?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "expected JSON" }, { status: 400 });
  }

  const stack = Array.isArray(body.stack)
    ? body.stack.filter((s): s is string => typeof s === "string").slice(0, 60)
    : [];
  const description = typeof body.description === "string" ? body.description.trim() : "";

  if (stack.length === 0 && description.length < 10) {
    return NextResponse.json(
      { error: "tell me what you are building, or list some dependencies" },
      { status: 400 },
    );
  }
  if (description.length > 2000) {
    return NextResponse.json({ error: "description is too long" }, { status: 400 });
  }

  try {
    const result = await plan({ stack, description });
    return NextResponse.json({
      assumptions: result.assumptions,
      model: result.modelResolved,
    });
  } catch (err) {
    // Never leak the provider's error body — it can echo the request, and the
    // request contains whatever the user typed.
    console.error("plan failed", err);
    return NextResponse.json(
      { error: "could not propose assumptions just now" },
      { status: 503 },
    );
  }
}
