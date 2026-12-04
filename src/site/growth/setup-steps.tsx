/**
 * The invite's three setup steps, numbered plainly: one panel cut into
 * three by fine lines, side by side on a wide screen and stacked on a phone.
 */
export function SetupSteps({ title, steps }: { title: string; steps: readonly string[] }) {
  return (
    <section>
      <h2 className="text-[22px] font-medium tracking-[-0.02em] text-white md:text-[26px]">{title}</h2>
      <ol className="mt-7 grid gap-px overflow-hidden rounded-3xl border border-white/10 bg-white/10 md:grid-cols-3">
        {steps.map((step, i) => (
          <li key={step} className="flex gap-5 bg-night px-7 py-6 md:flex-col md:gap-8 md:py-8">
            <span className="w-6 shrink-0 font-mono text-[15px] text-brand-300 tabular-nums">{String(i + 1).padStart(2, "0")}</span>
            <span className="text-[16px] leading-relaxed text-white/85">{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
