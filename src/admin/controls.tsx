// The panel's form controls, in its own look: hairline borders, fields one
// surface step up, an off white button for the action a form exists for and
// a quiet outlined one for the rest. Shared by every admin page so each form
// reads the same. Colours come only from the panel's tokens.

import { anchorId } from "./metrics/anchor";
import { MetricLabel, useDefinition } from "./metrics/metric-label";

/** A text field or a select. */
export const fieldClass =
  "w-full rounded-lg border bg-[color:var(--color-raised)] px-3 py-1.5 text-[13px] text-[color:var(--color-ink)] outline-none transition-colors placeholder:text-[color:var(--color-muted-soft)] focus:border-[color:var(--color-muted)] disabled:opacity-60";

export const fieldStyle = { borderColor: "var(--color-border)" } as const;

export function Label({ htmlFor, children }: { htmlFor: string; children: React.ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[12px] text-[color:var(--color-muted)]">
      {children}
    </label>
  );
}

/** `strong` is the action the form exists for; the rest are outlined. */
export function Button({ strong, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { strong?: boolean }) {
  return (
    <button
      type="submit"
      {...rest}
      className={`rounded-lg border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        strong ? "hover:opacity-90" : "hover:bg-[color:var(--color-raised)]"
      }`}
      style={
        strong
          ? { background: "var(--color-accent)", borderColor: "var(--color-accent)", color: "var(--color-on-ink)" }
          : { borderColor: "var(--color-border)", background: "var(--color-canvas-soft)", color: "var(--color-ink)" }
      }
    >
      {children}
    </button>
  );
}

/** What the last action said, read out to a screen reader as it changes. Empty, it takes no height, so it leaves no gap. */
export function Status({ text }: { text: string | null }) {
  return (
    <p role="status" aria-live="polite" className="text-[13px] text-[color:var(--color-muted)]">
      {text}
    </p>
  );
}

/** A framed block for one group of settings or actions. Its title shows how it works, from the registry, unless `def` gives it. */
export function Card({ title, children, id, def }: { title: string; children: React.ReactNode; id?: string; def?: string }) {
  const anchor = id ?? anchorId("section", title);
  const found = useDefinition(anchor);
  return (
    <section id={anchor} className="admin-anchor rounded-2xl border p-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <h3 className="mb-4 text-[11px] font-semibold tracking-widest text-[color:var(--color-ink)] uppercase">
        <MetricLabel label={title} def={def ?? found} />
      </h3>
      {children}
    </section>
  );
}

/** An on and off switch in the panel's look: off white when on, with a dark knob. */
export function Toggle({ id, on, onChange, disabled, labelledBy }: { id: string; on: boolean; onChange: (v: boolean) => void; disabled?: boolean; labelledBy?: string }) {
  return (
    <button
      id={id}
      disabled={disabled}
      aria-labelledby={labelledBy}
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-60"
      style={{ background: on ? "var(--color-accent)" : "var(--color-raised)", borderColor: on ? "var(--color-accent)" : "var(--color-border)" }}
    >
      <span className="absolute h-4 w-4 rounded-full transition-transform" style={{ background: on ? "var(--color-on-ink)" : "var(--color-muted)", transform: `translateX(${on ? 18 : 2}px)` }} />
    </button>
  );
}
