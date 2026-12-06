import { after } from "next/server";

import { httpLine, serverErrors } from "@/lib/dev-errors/server";
import { cloudDoor, doorFaultLine, type DoorFault } from "@/lib/v1/cloud/door";
import { liveDoorDeps } from "@/lib/v1/cloud/live";

// /api/v1/cloud/* (coere-v2 docs/design/v4-thin.md 7.1, 13.1)
//
// Thin v4's cloud routes. This is their front door: it checks the caller,
// the limits, the rules' switches and the minimum version, answers the
// rules and the frame sign in itself, and passes every other call to
// coere-v2's apps/cloud signed with the service credential. See
// src/lib/v1/cloud/door.ts. A build page's call can take as long as an
// engine step's answer, so the route asks for 300 seconds, the most
// Vercel's Hobby plan allows. An answer of 5xx is also written to the
// admin Dev page with source 'server', with the door's reason when it has
// one (src/lib/dev-errors/server.ts).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(req: Request): Promise<Response> {
  const deps = liveDoorDeps();
  let reason: string | null = null;
  const fault = (kind: DoorFault, detail?: string) => {
    reason = doorFaultLine(kind, detail).replace(/^cloud front door: /, "");
    deps.fault?.(kind, detail);
  };
  // A throw past the door is written by onRequestError (src/instrumentation.ts).
  const res = await cloudDoor(req, { ...deps, fault });
  if (res.status >= 500) {
    const path = new URL(req.url).pathname;
    const code = reason ?? (await problemCode(res));
    after(() => serverErrors.record({ route: path, message: httpLine(req.method, path, res.status, code) }));
  }
  return res;
}

/** The problem code of a 5xx answer from apps/cloud or the door, when its body is a small JSON problem. */
async function problemCode(res: Response): Promise<string | null> {
  if (!/json/.test(res.headers.get("content-type") ?? "")) return null;
  try {
    const body: unknown = await res.clone().json();
    const code = typeof body === "object" && body !== null ? (body as { code?: unknown }).code : null;
    return typeof code === "string" && /^[a-z_]{1,40}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

export const GET = handle;
export const POST = handle;
