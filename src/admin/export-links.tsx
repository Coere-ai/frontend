"use client";

/**
 * Export PDF and Export spreadsheet for one page and its range: links to
 * GET /api/admin/export, which answers the file as a download (docs/admin.md
 * 7). The terminal's `export` makes the same files for every page at once.
 */
export function ExportLinks({ page, range }: { page: "growth" | "retention" | "statistics" | "all"; range: string }) {
  const href = (format: "pdf" | "xlsx") => `/api/admin/export?format=${format}&page=${page}&range=${encodeURIComponent(range)}`;
  const cls = "rounded-lg border px-3 py-1.5 text-[13px] whitespace-nowrap transition-colors hover:bg-[color:var(--color-raised)]";
  const style = { borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" };
  return (
    <>
      <a className={cls} style={style} href={href("pdf")} download>
        Export PDF
      </a>
      <a className={cls} style={style} href={href("xlsx")} download>
        Export spreadsheet
      </a>
    </>
  );
}
