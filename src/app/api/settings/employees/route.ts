import { NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { validId } from "@/lib/access";
import { saveProfile } from "@/lib/profile-service";
import { sameOrigin, failure, handleError } from "@/lib/api";
export async function POST(req: Request) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  let body;
  try {
    body = await req.json();
  } catch {
    return failure(400, "Ongeldige invoer");
  }
  const id = body?.id ?? null;
  if (id !== null && (typeof id !== "number" || !validId(id)))
    return failure(400, "Ongeldig id");
  try {
    return NextResponse.json(await saveProfile(actor, id, body));
  } catch (e) {
    return handleError(e);
  }
}
