import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { validId } from "@/lib/access";
import { createShift } from "@/lib/rules";
import { failure, handleError, sameOrigin } from "@/lib/api";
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
    return NextResponse.json(await createShift(actor, weekId, body), {
      status: 201,
    });
  } catch (e) {
    return handleError(e);
  }
}
