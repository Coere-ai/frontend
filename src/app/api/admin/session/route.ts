import { cookies, headers } from "next/headers";

import { adminRoute } from "@/lib/admin/route";
import { SESSION_COOKIE } from "@/lib/auth/session-token";
import { addressOf } from "@/lib/security/events";
import { parseIp } from "@/lib/security/ip";

// GET /api/admin/session: the terminal's whoami. When this session ends and
// the address it is reaching the site from. Never the configured username,
// which is half of the sign in. Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  return adminRoute("session", async () => {
    const [jar, head] = await Promise.all([cookies(), headers()]);
    // adminRoute has verified the cookie's signature, so its payload is the server's own.
    const value = jar.get(SESSION_COOKIE)?.value ?? "";
    let expiresAt: string | null = null;
    try {
      const exp = (JSON.parse(Buffer.from(value.slice(0, value.lastIndexOf(".")), "base64url").toString("utf8")) as { exp?: unknown }).exp;
      if (typeof exp === "number") expiresAt = new Date(exp * 1000).toISOString();
    } catch {
      expiresAt = null;
    }
    return { role: "admin", expiresAt, address: parseIp(addressOf(head))?.text ?? null };
  });
}
