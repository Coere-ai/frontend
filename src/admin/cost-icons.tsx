// The marks beside a cost or a payment, so each figure says at a glance
// what it pays for: the Claude mark beside AI cost, a storage drum beside
// what the buckets cost, and an upward arrow beside money coming in. The
// Claude mark is the real file in public/, the rest are line icons in the
// colour of the text around them.

export type CostVendor = "claude" | "storage" | "revenue";

export function CostIcon({ vendor, size = 16 }: { vendor: CostVendor; size?: number }) {
  if (vendor === "claude") {
    // A plain img: the mark is a small static file, and next/image adds nothing at this size.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src="/claude-color.svg" alt="" aria-hidden width={size} height={size} className="inline-block shrink-0" />;
  }
  if (vendor === "storage") {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="inline-block shrink-0">
        <ellipse cx="12" cy="5" rx="9" ry="3" />
        <path d="M3 5v14a9 3 0 0 0 18 0V5" />
        <path d="M3 12a9 3 0 0 0 18 0" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block shrink-0">
      <path d="M12 19V6" />
      <path d="m6 12 6-6 6 6" />
    </svg>
  );
}

/** A label with its mark before it, for a tile or a column head. */
export function CostLabel({ vendor, children }: { vendor: CostVendor; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <CostIcon vendor={vendor} size={13} />
      {children}
    </span>
  );
}
