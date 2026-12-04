import { readGrowthRange } from "@/lib/admin/growth-range";
import { json, PRIVATE } from "@/lib/admin/http";
import { adminRoute } from "@/lib/admin/route";
import { exportFileName, readExportFormat, readExportScope } from "@/lib/admin/export/report";

// GET /api/admin/export?format=pdf|xlsx&page=growth|retention|statistics|all&range=30d:
// every metric of those pages as a downloaded PDF or spreadsheet
// (docs/admin.md 7). Aggregates only, never a row per person and never an
// email. The two libraries load here alone, on demand. Without the admin
// session this answers 404, like every admin route.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TYPE = { pdf: "application/pdf", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } as const;

export async function GET(req: Request): Promise<Response> {
  return adminRoute("export", async () => {
    const q = new URL(req.url).searchParams;
    const format = readExportFormat(q.get("format"));
    if (!format) return json(400, { error: "Pick pdf or xlsx." });
    const scope = readExportScope(q.get("page"));
    const range = readGrowthRange(q.get("range"));
    const { loadReport } = await import("@/lib/admin/export/load");
    const report = await loadReport(scope, range);
    const body = format === "pdf" ? await (await import("@/lib/admin/export/pdf")).reportToPdf(report) : await (await import("@/lib/admin/export/xlsx")).reportToXlsx(report);
    return new Response(new Uint8Array(body), {
      status: 200,
      headers: {
        ...PRIVATE,
        "content-type": TYPE[format],
        "content-disposition": `attachment; filename="${exportFileName(scope, range, report.generatedAt, format)}"`,
        "content-length": String(body.length),
      },
    });
  });
}
