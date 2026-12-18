import { NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { validId } from "@/lib/access";
import {
  ownedAvailability,
  submitAvailability,
} from "@/lib/availability-service";
import { failure, handleError, sameOrigin } from "@/lib/api";
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  const id = Number((await params).id);
  if (!validId(id)) return failure(400, "Ongeldig id");
  try {
    return NextResponse.json(await ownedAvailability(actor, id));
  } catch (e) {
    return handleError(e);
  }
}
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  const id = Number((await params).id);
  if (!validId(id)) return failure(400, "Ongeldig id");
  let body;
  try {
    body = await req.json();
  } catch {
    return failure(400, "Ongeldige invoer");
  }
  try {
    return NextResponse.json(
      await submitAvailability(actor, id, body?.entries),
    );
  } catch (e) {
    return handleError(e);
  }
}
