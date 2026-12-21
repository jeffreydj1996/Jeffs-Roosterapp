import { NextRequest, NextResponse } from "next/server";
import { currentActor } from "@/lib/actor";
import { canPlan, validId } from "@/lib/access";
import { failure, handleError, sameOrigin } from "@/lib/api";
import {
  importAvailability,
  readAvailabilityFile,
  MAX_IMPORT_BYTES,
} from "@/lib/availability-import";
export const runtime = "nodejs";
export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return failure(403, "Ongeldige herkomst");
  const actor = await currentActor();
  if (!actor) return failure(401, "Niet ingelogd");
  if (!canPlan(actor)) return failure(403, "Onvoldoende rechten");
  const weekId = Number(req.nextUrl.searchParams.get("weekId"));
  if (!validId(weekId)) return failure(400, "Ongeldige week");
  const length = Number(req.headers.get("content-length"));
  if (length > MAX_IMPORT_BYTES + 16000)
    return failure(413, "Bestand te groot");
  try {
    if (
      !req.body ||
      !req.headers.get("content-type")?.startsWith("multipart/form-data;")
    )
      return failure(400, "Upload een bestand.");
    const reader = req.body.getReader(),
      chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_IMPORT_BYTES + 16000) {
        await reader.cancel();
        return failure(413, "Bestand te groot");
      }
      chunks.push(value);
    }
    const form = await new Response(Buffer.concat(chunks), {
      headers: { "content-type": req.headers.get("content-type")! },
    }).formData();
    const file = form.get("file");
    const action = form.get("action"),
      token = form.get("token");
    if (
      !(file instanceof File) ||
      file.size > MAX_IMPORT_BYTES ||
      !["preview", "apply"].includes(String(action)) ||
      (action === "apply" &&
        (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)))
    )
      return failure(400, "Ongeldig importbestand of actie.");
    const parsed = await readAvailabilityFile(
      file.name,
      Buffer.from(await file.arrayBuffer()),
    );
    return NextResponse.json(
      await importAvailability(
        actor,
        weekId,
        parsed,
        action === "apply" ? String(token) : undefined,
        form.get("overwrite") === "yes",
      ),
    );
  } catch (e) {
    return handleError(e);
  }
}
