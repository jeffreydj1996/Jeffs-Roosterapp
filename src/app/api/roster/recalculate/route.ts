import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { canPlan, validId } from "@/lib/access";
import { failure, handleError, sameOrigin } from "@/lib/api";
import { recalculateWeek, undoRecalculation } from "@/lib/roster-review";
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  if (!canPlan(actor)) return failure(403, "Onvoldoende rechten");
  const weekId = Number(req.nextUrl.searchParams.get("weekId"));
  if (!validId(weekId)) return failure(400, "Ongeldige week");
  try {
    const b = await req.json();
    if (b?.action === "undo")
      return NextResponse.json(await undoRecalculation(actor, weekId));
    if (
      b?.action !== "preview" &&
      !(
        b?.action === "apply" &&
        typeof b.token === "string" &&
        /^[a-f0-9]{64}$/.test(b.token)
      )
    )
      return failure(400, "Ongeldige actie");
    return NextResponse.json(
      await recalculateWeek(
        actor,
        weekId,
        b.action === "apply" ? b.token : undefined,
      ),
    );
  } catch (e) {
    return handleError(e);
  }
}
