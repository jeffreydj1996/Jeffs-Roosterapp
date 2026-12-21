import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { validId } from "@/lib/access";
import { saveWeekTemplate, applyTemplate } from "@/lib/templates";
import { sameOrigin, failure, handleError } from "@/lib/api";
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  const weekId = Number(req.nextUrl.searchParams.get("weekId"));
  if (!validId(weekId)) return failure(400, "Ongeldige week");
  let body;
  try {
    body = await req.json();
  } catch {
    return failure(400, "Ongeldige invoer");
  }
  try {
    if (body?.action === "save")
      return NextResponse.json(
        await saveWeekTemplate(actor, weekId, body.name),
      );
    if (body?.action === "preview" || body?.action === "apply")
      return NextResponse.json(
        await applyTemplate(actor, weekId, body, body.action === "apply"),
      );
    return failure(400, "Onbekende actie");
  } catch (e) {
    return handleError(e);
  }
}
