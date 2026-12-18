import { NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { validId } from "@/lib/access";
import { copyAvailability } from "@/lib/availability-service";
import { failure, handleError, sameOrigin } from "@/lib/api";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  const id = Number((await params).id);
  if (!validId(id)) return failure(400, "Ongeldig id");
  try {
    return NextResponse.json(await copyAvailability(actor, id));
  } catch (e) {
    return handleError(e);
  }
}
