/**
 * The invite's price card: Coere Premium at $0 a month, and how long it is
 * free. No struck price: the pricing page names none for Premium. A fine
 * line of Coere blue lights its top edge; no gradient.
 */
export function PriceCard({ name, price, perMonth, length }: { name: string; price: string; perMonth: string; length: string }) {
  return (
    <div className="relative rounded-3xl border border-white/10 bg-[#100f1b] p-8 shadow-[0_24px_60px_-32px_rgba(0,0,0,0.8)] md:p-9">
      <span aria-hidden="true" className="absolute inset-x-9 -top-px h-px bg-brand-400" />
      <p className="text-[15px] font-medium text-white">{name}</p>
      <p className="mt-8 flex items-baseline gap-2.5">
        <span className="text-[4.5rem] leading-[0.9] font-medium tracking-[-0.05em] text-white tabular-nums">{price}</span>
        <span className="text-[15px] text-white/55">{perMonth}</span>
      </p>
      <p className="mt-8 border-t border-white/10 pt-6 text-[15px] leading-relaxed text-white/80">{length}</p>
    </div>
  );
}
