import { NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { publishWeek } from "@/lib/rules";
import { failure, handleError, sameOrigin } from "@/lib/api";
export async function POST(
  req: Request,
  { params }: { params: Promise<{ week: string }> },
) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  const { week } = await params;
  try {
    const result = await publishWeek(actor, week);
    if (!result.ok)
      return NextResponse.json(
        { error: "Rooster is nog niet valide", violations: result.violations },
        { status: 409 },
      );
    return NextResponse.json(result);
  } catch (e) {
    return handleError(e);
  }
}
