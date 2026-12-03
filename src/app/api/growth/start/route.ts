import { NextResponse, type NextRequest } from "next/server";

import { INVITE_CODE } from "@/lib/growth/codes";
import { GROWTH_COOKIE, growthCookieOptions, nextGrowthCookie } from "@/lib/growth/cookie";
import { mayCountOpen } from "@/lib/growth/open-guard";
import { storeAddress } from "@/lib/growth/store";
import { readUtm } from "@/lib/growth/utm";
import { supabase } from "@/lib/supabase";
import { isMissingFunction } from "@/lib/v1/events";

// GET /api/growth/start?invite=<code> (docs/accounts.md 17)
//
// The welcome page's Get started. It counts the press, keeps a live invite
// in the growth cookie again, and sends the person on to the Chrome Web
// Store (COERE_STORE_URL), or to /install until the listing is live. A
// malformed code still goes on, with no cookie.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<Response> {
  const res = NextResponse.redirect(storeAddress(req.url), 303);
  res.headers.set("cache-control", "no-store");
  res.headers.set("x-robots-tag", "noindex");
  const code = req.nextUrl.searchParams.get("invite") ?? "";
  if (!INVITE_CODE.test(code) || !(await mayCountOpen(req.headers))) return res;
  try {
    const { data, error } = await supabase().rpc("growth_invite_open", { p_code: code, p_started: true });
    if (error) {
      if (!isMissingFunction(error)) console.error("growth_invite_open failed", error.code);
      return res;
    }
    if (data === "live") {
      const value = nextGrowthCookie(req.cookies.get(GROWTH_COOKIE)?.value, { invite: code, utm: readUtm((n) => req.nextUrl.searchParams.get(n)) });
      if (value) res.cookies.set(GROWTH_COOKIE, value, growthCookieOptions);
    }
  } catch {
    console.error("growth_invite_open failed");
  }
  return res;
}
