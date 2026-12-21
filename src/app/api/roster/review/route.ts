import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { validId } from "@/lib/access";
import { failure, handleError, sameOrigin } from "@/lib/api";
import { requestReview } from "@/lib/roster-review";
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  const weekId = Number(req.nextUrl.searchParams.get("weekId"));
  if (!validId(weekId)) return failure(400, "Ongeldige week");
  try {
    const result = await requestReview(actor, weekId);
    return NextResponse.json(result, { status: result.ok ? 200 : 409 });
  } catch (e) {
    return handleError(e);
  }
}
