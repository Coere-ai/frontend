import { cloudDoor } from "@/lib/v1/cloud/door";
import { liveDoorDeps } from "@/lib/v1/cloud/live";

// /api/v1/cloud/* (coere-v2 docs/design/v4-thin.md 7.1, 13.1)
//
// Thin v4's cloud routes. This is their front door: it checks the caller,
// the limits, the rules' switches and the minimum version, answers the
// rules and the frame sign in itself, and passes every other call to
// coere-v2's apps/cloud signed with the service credential. See
// src/lib/v1/cloud/door.ts. A build page's call can take as long as an
// engine step's answer, so the route asks for 300 seconds, the most
// Vercel's Hobby plan allows.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(req: Request): Promise<Response> {
  return cloudDoor(req, liveDoorDeps());
}

export const GET = handle;
export const POST = handle;
