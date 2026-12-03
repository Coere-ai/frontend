/** The invite's three setup steps, numbered plainly. */
export function SetupSteps({ title, steps }: { title: string; steps: readonly string[] }) {
  return (
    <section>
      <h2 className="text-[22px] font-medium tracking-[-0.02em] text-white">{title}</h2>
      <ol className="mt-6 divide-y divide-white/10 border-y border-white/10">
        {steps.map((step, i) => (
          <li key={step} className="flex gap-5 py-5">
            <span className="w-6 shrink-0 font-mono text-[15px] text-brand-300 tabular-nums">{String(i + 1).padStart(2, "0")}</span>
            <span className="text-[16px] leading-relaxed text-white/85">{step}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
