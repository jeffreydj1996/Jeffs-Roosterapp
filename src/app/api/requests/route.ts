import { NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { failure, handleError, sameOrigin } from "@/lib/api";
import { leaveRequest, swapRequest } from "@/lib/requests";
export async function POST(req: Request) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  let b;
  try {
    b = await req.json();
  } catch {
    return failure(400, "Ongeldige invoer");
  }
  try {
    if (b?.kind === "leave")
      return NextResponse.json(await leaveRequest(actor, b));
    if (b?.kind === "swap")
      return NextResponse.json(await swapRequest(actor, b));
    return failure(400, "Onbekend verzoek");
  } catch (e) {
    return handleError(e);
  }
}
