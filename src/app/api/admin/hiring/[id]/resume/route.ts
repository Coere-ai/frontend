import { notFound, PRIVATE } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";
import { downloadName } from "@/lib/requests/resume";
import { RESUME_BUCKET } from "@/lib/requests/store";
import { supabase } from "@/lib/supabase";

// GET /api/admin/hiring/<id>/resume: one application's resume, as a redirect
// to a signed address on Storage that works for 60 seconds and downloads the
// file under the applicant's name. The bucket is private and has no policy,
// so this is the only way to it. Without the admin session this answers 404.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RESUME_LINK_SECONDS = 60;

export async function GET(_req: Request, ctx: RouteContext<"/api/admin/hiring/[id]/resume">): Promise<Response> {
  const { id } = await ctx.params;
  return adminRoute("hiring/resume", async () => {
    if (!/^[1-9]\d{0,15}$/.test(id)) return notFound();
    const { data, error } = await supabase().from("job_applications").select("name, resume_path").eq("id", Number(id)).maybeSingle();
    if (error) throw new Error(`job_applications read: ${error.code ?? "unknown"}`);
    if (!data?.resume_path) return notFound();
    const signed = await supabase().storage.from(RESUME_BUCKET).createSignedUrl(String(data.resume_path), RESUME_LINK_SECONDS, { download: downloadName(String(data.name), String(data.resume_path)) });
    if (signed.error || !signed.data?.signedUrl) throw new Error("resume link: not signed");
    return new Response(null, { status: 302, headers: { ...PRIVATE, location: signed.data.signedUrl, "referrer-policy": "no-referrer" } });
  });
}
