import { memoryFileResponse } from "@/lib/account/export";
import { getUser } from "@/lib/auth/user";
import { userMemoryPath } from "@/lib/memory/index-types";
import { signedDownload } from "@/lib/memory/storage";
import { accountLimiter } from "@/lib/security/limit";
import { supabase, supabaseConfigured } from "@/lib/supabase";

// GET /api/account/memory-file (docs/accounts.md 7)
//
// Download memory file on /account: a redirect to a link for the stored
// .coere file that lives 60 seconds, as GET /api/v1/memory gives a device
// token. The web session only, so the copy can be downloaded from any
// browser when the laptop is lost. Twenty an hour per account, in the shared limiter. With
// ?link=1, the account page's button, the link comes back as JSON so the
// page can say why when there is none.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function link(userId: string, seconds: number): Promise<string | null> {
  const { data, error } = await supabase().from("memory_files").select("user_id").eq("user_id", userId).maybeSingle();
  if (error || !data) return null;
  return signedDownload(userMemoryPath(userId), seconds, "memory.coere");
}

export async function GET(request: Request): Promise<Response> {
  if (!supabaseConfigured()) return Response.json({ error: "unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
  const json = new URL(request.url).searchParams.get("link") === "1";
  return memoryFileResponse({ user: getUser, link, limiter: accountLimiter("memory_file.user"), json });
}
