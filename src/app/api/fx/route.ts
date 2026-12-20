import { NextResponse, type NextRequest } from "next/server";
import { getProfile } from "@/lib/auth";
import { getUsdInr } from "@/lib/fx";

/** GET /api/fx?date=YYYY-MM-DD → { rate, date, source } (signed-in members only). */
export async function GET(req: NextRequest) {
  const profile = await getProfile();
  if (!profile?.active) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const date = req.nextUrl.searchParams.get("date") ?? undefined;
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Bad date" }, { status: 400 });
  try {
    return NextResponse.json(await getUsdInr(date));
  } catch (e) {
    return NextResponse.json({ error: `Couldn't fetch today's rate (${(e as Error).message}). Type the rate yourself.` }, { status: 502 });
  }
}
