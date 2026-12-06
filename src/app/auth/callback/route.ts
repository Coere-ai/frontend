import { NextResponse, type NextRequest } from "next/server";

import { googleCallback } from "@/lib/auth/google";

// GET /auth/callback?code=: where Google, through Supabase, sends a person
// back after Continue with Google (docs/accounts.md 3.1.6). It trades the code
// for the session cookies and goes on to `next`, to Request access filled
// with the Google name and email, or back to sign in with a line on why.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const code = request.nextUrl.searchParams.get("code");
  const outcome = await googleCallback(code, request.headers);
  const to = (path: string) => {
    const response = NextResponse.redirect(new URL(path, request.url), 303);
    response.headers.set("cache-control", "no-store");
    return response;
  };
  if (outcome.kind === "signed_in") return to(outcome.next);
  if (outcome.kind === "request_access") return to(`/sign-up?${new URLSearchParams({ name: outcome.name, email: outcome.email, google: "1" })}`);
  // With Allow new users to sign up off, Supabase makes no user for a new Google email and names no one: Request access, empty.
  if (!code && /signups? not allowed/i.test(request.nextUrl.searchParams.get("error_description") ?? "")) return to("/sign-up?google=1");
  // A person who pressed Cancel at Google comes back with no code: plain sign in.
  return to(code ? `/sign-in?google=${outcome.reason}` : "/sign-in");
}
