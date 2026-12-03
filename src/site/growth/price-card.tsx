/**
 * The invite's price card: Coere Premium at $0 a month, and how long it is
 * free. No struck price: the pricing page names none for Premium.
 */
export function PriceCard({ name, price, perMonth, length }: { name: string; price: string; perMonth: string; length: string }) {
  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.035] p-7">
      <p className="text-[15px] font-medium text-white">{name}</p>
      <p className="mt-5 flex items-baseline gap-2">
        <span className="text-[3.5rem] leading-none font-medium tracking-[-0.04em] text-white tabular-nums">{price}</span>
        <span className="text-[15px] text-white/60">{perMonth}</span>
      </p>
      <p className="mt-5 border-t border-white/10 pt-5 text-[15px] text-white/80">{length}</p>
    </div>
  );
}
