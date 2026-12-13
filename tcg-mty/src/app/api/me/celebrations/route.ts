import type { NextRequest } from "next/server";
import { authorizeApi } from "@/lib/session";
import { handleApi, readJson } from "@/lib/api";
import { markCelebrated, pendingCelebrations } from "@/lib/xp";

/** Level-ups and badges the signed-in user has not seen celebrated yet. */
export async function GET() {
  return handleApi(async () => {
    const user = await authorizeApi();
    return pendingCelebrations(user.id);
  });
}

/** Acknowledges celebrations so they are shown only once. */
export async function POST(request: NextRequest) {
  return handleApi(async () => {
    const user = await authorizeApi();
    const body = await readJson<{ levels: string[]; badges: string[] }>(request);
    const pick = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 20) : []);
    await markCelebrated(user.id, { levels: pick(body.levels), badges: pick(body.badges) });
    return { ok: true };
  });
}
