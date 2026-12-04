import { handleAssistant } from "@/lib/admin/assistant/handler";

// POST /api/admin/assistant: one turn of the admin panel's AI assistant
// (docs/admin.md, the assistant). The body is the conversation, which only
// the browser keeps; the answer streams back one JSON event a line. Admin
// session only: without it this answers 404, like every admin route.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request): Promise<Response> {
  return handleAssistant(req);
}
