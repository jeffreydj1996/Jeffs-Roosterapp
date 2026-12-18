import { NextResponse } from "next/server";
import { ApiError } from "./transaction";
export const failure = (status: number, error: string) =>
  NextResponse.json({ error }, { status });
export function handleError(error: unknown) {
  if (error instanceof ApiError) return failure(error.status, error.message);
  // Avoid logging personnel records or raw request bodies.
  console.error(
    "Roster operation failed",
    error instanceof Error ? error.name : "UnknownError",
  );
  return failure(500, "Er is iets misgegaan. Probeer opnieuw.");
}
export function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  try {
    return origin === new URL(process.env.NEXTAUTH_URL || req.url).origin;
  } catch {
    return false;
  }
}
