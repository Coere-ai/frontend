// The map's small line icons, drawn on a 16 unit grid in the current
// colour, so a card's row reads by shape: a key for the primary key, a link
// for a foreign key, a filled or hollow diamond for not null or nullable, a
// hash for a numeric id. Each says what it means to a screen reader.

type P = { className?: string; title?: string };

function Svg({ className = "h-3.5 w-3.5", title, children }: P & { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

export const KeyIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="4.75" cy="8" r="2.5" />
    <path d="M7.25 8h6.5M11.75 8v2.25M9.75 8v1.5" />
  </Svg>
);

export const LinkIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6.75 9.25a2.5 2.5 0 0 0 3.54 0l2.47-2.47a2.5 2.5 0 0 0-3.54-3.54L8.6 3.86" />
    <path d="M9.25 6.75a2.5 2.5 0 0 0-3.54 0L3.24 9.22a2.5 2.5 0 0 0 3.54 3.54l.62-.62" />
  </Svg>
);

export const HashIcon = (p: P) => (
  <Svg {...p}>
    <path d="M6 2.75 4.75 13.25M11.25 2.75 10 13.25M2.75 6h10.5M2.25 10h10.5" />
  </Svg>
);

export function Diamond({ filled, className = "h-2.5 w-2.5", title }: P & { filled: boolean }) {
  return (
    <svg viewBox="0 0 10 10" className={className} role="img" aria-label={title}>
      {title ? <title>{title}</title> : null}
      <path d="M5 1.2 8.8 5 5 8.8 1.2 5Z" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

export const TableIcon = (p: P) => (
  <Svg {...p}>
    <rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1.75" />
    <path d="M2.25 6.25h11.5M6.25 6.25v7" />
  </Svg>
);

export const LockIcon = (p: P) => (
  <Svg {...p}>
    <rect x="3.25" y="7" width="9.5" height="6.5" rx="1.5" />
    <path d="M5.5 7V5.25a2.5 2.5 0 0 1 5 0V7" />
  </Svg>
);

export const MoreIcon = (p: P) => (
  <svg viewBox="0 0 16 16" className={p.className ?? "h-4 w-4"} fill="currentColor" aria-hidden>
    <circle cx="3.5" cy="8" r="1.25" />
    <circle cx="8" cy="8" r="1.25" />
    <circle cx="12.5" cy="8" r="1.25" />
  </svg>
);

export const PlusIcon = (p: P) => (
  <Svg {...p}>
    <path d="M8 3.5v9M3.5 8h9" />
  </Svg>
);

export const MinusIcon = (p: P) => (
  <Svg {...p}>
    <path d="M3.5 8h9" />
  </Svg>
);

export const FitIcon = (p: P) => (
  <Svg {...p}>
    <path d="M2.75 6V2.75H6M10 2.75h3.25V6M13.25 10v3.25H10M6 13.25H2.75V10" />
  </Svg>
);

export const SearchIcon = (p: P) => (
  <Svg {...p}>
    <circle cx="7" cy="7" r="4.25" />
    <path d="m10.25 10.25 3 3" />
  </Svg>
);

export const CloseIcon = (p: P) => (
  <Svg {...p}>
    <path d="m4 4 8 8M12 4l-8 8" />
  </Svg>
);
