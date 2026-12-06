import type { Instrumentation } from "next";

// The server half of the admin Dev page (docs/admin.md, Dev): an error a
// route handler, a page's render or a server action threw is written to
// the Dev page's tables with source 'server' and the route as its page,
// scrubbed and folded (src/lib/dev-errors/server.ts). Node only: the edge
// runtime has no service role client.

export const onRequestError: Instrumentation.onRequestError = async (err, request) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { serverErrors } = await import("@/lib/dev-errors/server");
  const e = err instanceof Error ? err : null;
  const digest = typeof err === "object" && err !== null && "digest" in err ? ` (digest ${String((err as { digest: unknown }).digest)})` : "";
  await serverErrors.record({
    route: request.path,
    message: `${request.method} ${request.path.split("?")[0]} threw ${e ? `${e.name}: ${e.message}` : String(err)}${digest}`,
    stack: e?.stack ?? null,
  });
};
