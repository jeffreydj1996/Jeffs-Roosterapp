import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { validId } from "@/lib/access";
import { autoFillWeek } from "@/lib/rules";
import { failure, handleError, sameOrigin } from "@/lib/api";
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  const weekId = Number(req.nextUrl.searchParams.get("weekId"));
  if (!validId(weekId)) return failure(400, "Ongeldige week");
  try {
    const result = await autoFillWeek(actor, weekId);
    return NextResponse.json(result, {
      status: ["invalid-existing", "invalid-result", "too-large"].includes(
        result.status,
      )
        ? 409
        : 200,
    });
  } catch (e) {
    return handleError(e);
  }
}
