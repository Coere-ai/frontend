import { NextResponse, type NextRequest } from "next/server";

import { codeFromPath } from "@/lib/growth/codes";
import { GROWTH_COOKIE, growthCookieOptions, nextGrowthCookie } from "@/lib/growth/cookie";
import { mayCountOpen } from "@/lib/growth/open-guard";
import { readUtm } from "@/lib/growth/utm";
import { supabase } from "@/lib/supabase";
import { isMissingFunction } from "@/lib/v1/events";

// GET /r/<code> (docs/accounts.md 17)
//
// A friend's referral link. A code that names an account is kept in the
// growth cookie, so it is there when the person makes their account, and
// the open is counted for the referrer. Then home, or /install with
// ?to=install. A bad or malformed code, a bot, or an address past its
// limit goes home with nothing written.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ code: string }> }): Promise<Response> {
  const { code: raw } = await params;
  const to = req.nextUrl.searchParams.get("to") === "install" ? "/install" : "/";
  const res = NextResponse.redirect(new URL(to, req.url), 307);
  res.headers.set("cache-control", "no-store");
  res.headers.set("x-robots-tag", "noindex");
  // A malformed escape (a lone %) reads as an unknown code and goes home like one.
  const typed = codeFromPath(raw);
  if (typed?.kind !== "referral") {
    res.headers.set("location", new URL("/", req.url).toString());
    return res;
  }
  if (!(await mayCountOpen(req.headers))) return res;
  try {
    const { data, error } = await supabase().rpc("growth_referral_open", { p_code: typed.code });
    if (error) {
      if (!isMissingFunction(error)) console.error("growth_referral_open failed", error.code);
      return res;
    }
    if (data === true) {
      const value = nextGrowthCookie(req.cookies.get(GROWTH_COOKIE)?.value, { ref: typed.code, utm: readUtm((n) => req.nextUrl.searchParams.get(n)) });
      if (value) res.cookies.set(GROWTH_COOKIE, value, growthCookieOptions);
    }
  } catch {
    console.error("growth_referral_open failed");
  }
  return res;
}
