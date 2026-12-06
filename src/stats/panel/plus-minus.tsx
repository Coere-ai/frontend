/**
 * The open and close mark of every row and fold that opens in place: a plus
 * while closed, a minus while open. The upright stroke turns flat as it
 * opens. Clearer than a chevron for "open this".
 */
export function PlusMinus({ open, size = 14 }: { open: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true" className="inline-block shrink-0">
      <line x1="2.5" y1="7" x2="11.5" y2="7" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <line
        x1="7"
        y1="2.5"
        x2="7"
        y2="11.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        className="motion-safe:transition-transform motion-safe:duration-300"
        style={{ transformBox: "view-box", transformOrigin: "center", transform: open ? "rotate(90deg)" : "rotate(0deg)" }}
      />
    </svg>
  );
}
