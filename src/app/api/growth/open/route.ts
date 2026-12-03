import { NextResponse, type NextRequest } from "next/server";

import { INVITE_CODE } from "@/lib/growth/codes";
import { GROWTH_COOKIE, growthCookieOptions, nextGrowthCookie } from "@/lib/growth/cookie";
import { mayCountOpen } from "@/lib/growth/open-guard";
import { cleanUtm } from "@/lib/growth/utm";
import { supabase } from "@/lib/supabase";
import { isRecord, readJson } from "@/lib/v1/body";
import { isMissingFunction } from "@/lib/v1/events";
import { API_HEADERS } from "@/lib/v1/http";

// POST /api/growth/open (docs/accounts.md 17)
//
// The welcome page's script posts {kind: "invite", code, utm?} once when it
// opens. A live invite is counted and kept in the growth cookie, so it
// survives the trip to the store. Opens are counted only by script and
// never for known bots, so link previews do not count. It always answers
// 204, so it never says whether a code exists.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const answer = () => new NextResponse(null, { status: 204, headers: API_HEADERS });

/** The page sends a 22 character code and at most three 40 character campaign values; 1 KiB leaves room. */
const OPEN_BODY_BYTES = 1024;

export async function POST(req: NextRequest): Promise<Response> {
  const body = await readJson(req, OPEN_BODY_BYTES);
  if (!body.ok || !isRecord(body.value)) return answer();
  const { kind, code, utm } = body.value;
  if (kind !== "invite" || typeof code !== "string" || !INVITE_CODE.test(code)) return answer();
  if (!(await mayCountOpen(req.headers))) return answer();
  const res = answer();
  try {
    const { data, error } = await supabase().rpc("growth_invite_open", { p_code: code, p_started: false });
    if (error) {
      if (!isMissingFunction(error)) console.error("growth_invite_open failed", error.code);
      return res;
    }
    if (data === "live") {
      const value = nextGrowthCookie(req.cookies.get(GROWTH_COOKIE)?.value, { invite: code, utm: cleanUtm(utm) });
      if (value) res.cookies.set(GROWTH_COOKIE, value, growthCookieOptions);
    }
  } catch {
    console.error("growth_invite_open failed");
  }
  return res;
}
