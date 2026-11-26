import Link from "@/site/i18n/link";
import type { KeyboardEvent, Ref } from "react";
import { ChevronDownIcon } from "@/site/ui/icons/interface-icons";

/**
 * One navbar tab: its label and a small chevron on a soft square that
 * lights on hover and stays lit while the tab's menu is open. The label
 * goes to the tab's page; hovering the tab opens its menu. The chevron is
 * the menu's own button, a disclosure for keyboards and screen readers:
 * Enter, Space or ArrowDown opens the menu and moves focus to its first
 * link, and Escape there comes back to this button. Focus alone opens
 * nothing, so Tab walks the bar one tab at a time. A click on the chevron
 * keeps open the menu its hover has just opened.
 */
export function NavTab({
  label,
  href,
  active,
  onHover,
  onToggle,
  onOpenInto,
  buttonRef,
}: {
  label: string;
  href: string;
  active: boolean;
  onHover: () => void;
  /** `pointer` is true for a mouse or touch click, false for Enter or Space. */
  onToggle: (pointer: boolean) => void;
  onOpenInto: () => void;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowDown") return;
    event.preventDefault();
    onOpenInto();
  }

  return (
    <span
      onMouseEnter={onHover}
      className={`group flex h-10 items-center rounded-[10px] text-[14px] font-medium text-neutral-800 transition-colors hover:bg-neutral-950/[0.05] hover:text-neutral-950 group-data-[tone=dark]/nav:text-white/85 group-data-[tone=dark]/nav:hover:bg-white/10 group-data-[tone=dark]/nav:hover:text-white ${
        active ? "bg-neutral-950/[0.05] text-neutral-950 group-data-[tone=dark]/nav:bg-white/10 group-data-[tone=dark]/nav:text-white" : ""
      }`}
    >
      <Link href={href} className="flex h-full items-center rounded-[10px] pl-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500">
        {label}
      </Link>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={active}
        aria-controls="site-menu"
        aria-label={label}
        // A click from Enter or Space carries no click count.
        onClick={(event) => onToggle(event.detail > 0)}
        onKeyDown={onKeyDown}
        className="flex h-full items-center rounded-[10px] pr-3 pl-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
      >
        <ChevronDownIcon size={14} className={`text-neutral-500 transition-transform group-data-[tone=dark]/nav:text-white/60 duration-300 ${active ? "rotate-180" : ""}`} />
      </button>
    </span>
  );
}
