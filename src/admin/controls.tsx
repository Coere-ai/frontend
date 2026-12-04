// The panel's form controls, in its own look: hairline borders, fields one
// surface step up, an off white button for the action a form exists for and
// a quiet outlined one for the rest. Shared by every admin page so each form
// reads the same. Colours come only from the panel's tokens.

import { MetricLabel } from "@/stats/panel/ui";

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

/** What the last action said, read out to a screen reader as it changes. */
export function Status({ text }: { text: string | null }) {
  return (
    <p role="status" aria-live="polite" className="min-h-[1.25rem] text-[12px] text-[color:var(--color-muted)]">
      {text}
    </p>
  );
}

/** A framed block for one group of settings or actions. `def` is how it works, shown on the title (src/admin/metrics/definitions.ts). */
export function Card({ title, children, def, id }: { title: string; children: React.ReactNode; def?: string; id?: string }) {
  return (
    <section id={id} className="scroll-mt-20 rounded-2xl border p-5" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <h3 className="mb-4 text-[15px] font-medium text-[color:var(--color-ink)]">
        <MetricLabel label={title} def={def} />
      </h3>
      {children}
    </section>
  );
}
