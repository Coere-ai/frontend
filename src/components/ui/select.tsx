"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

import { CheckIcon, ChevronDownIcon } from "@/site/ui/icons/interface-icons";

import { firstEnabled, flatten, isGroup, keyIntent, place, startIndex, typeahead, type Placement, type SelectItem, type SelectOption } from "./select-core";

export type { SelectGroup, SelectItem, SelectOption } from "./select-core";

export interface SelectProps {
  /** The choices, plain or in groups under a section label. */
  options: readonly SelectItem[];
  /** The picked value, for a controlled select. Leave it out and use `defaultValue` for one that keeps its own. */
  value?: string;
  /** The first value of an uncontrolled select, and what a form reset goes back to. */
  defaultValue?: string;
  /** Called with the new value when a person picks a different option. */
  onChange?: (value: string) => void;
  /** The form field's name: a hidden input carries the value, so FormData and server actions read it as they read a native select. */
  name?: string;
  /** The field's id, for a `<label htmlFor>`. */
  id?: string;
  /** The id of a form the field belongs to when it sits outside it. */
  form?: string;
  required?: boolean;
  disabled?: boolean;
  /** Draws the field in its error state, as a failed check does. */
  invalid?: boolean;
  /** Shown while nothing is picked. Without one, nothing picked means the first option, as on a native select. */
  placeholder?: string;
  /** `site` for the public pages (light, and dark under data-theme="dark"); `panel` for the admin panel's tokens. */
  tone?: "site" | "panel";
  /** `sm` for a compact control beside a section title or in a table row. */
  size?: "md" | "sm";
  /** The wrapper's width and margin. Full width unless given. */
  className?: string;
  /** Replaces the field's own height, padding, radius and type size, to sit in a row of fields drawn another way. */
  fieldClassName?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
}

/** Where the list is and what it inherits from the page around the field. */
interface Menu {
  at: Placement;
  /** How tall the whole list would be, kept for placing it again as the page moves. */
  wanted: number;
  /** The field's label, read out as the list's name. */
  label?: string;
  /** The panel's tokens live on `.stats`, and the site's dark look under data-theme: the list, drawn on the body, takes both from the field. */
  stats: boolean;
  theme?: string;
  /** The body, or the open native dialog the field sits in: a modal dialog leaves the rest of the page inert and under it. */
  host: HTMLElement;
}

/** How long type ahead keeps adding letters to one search. */
const TYPE_PAUSE = 500;

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function fieldLook(tone: "site" | "panel", size: "md" | "sm", open: boolean, invalid: boolean): { sizing: string; look: string } {
  if (tone === "panel") {
    return {
      sizing: size === "sm" ? "gap-1.5 rounded-md py-1 pr-2 pl-2.5 text-[12px]" : "gap-2 rounded-lg py-1.5 pr-2.5 pl-3 text-[13px]",
      look: `border bg-[color:var(--color-raised)] text-[color:var(--color-ink)] transition-colors hover:bg-[color:var(--color-raised)] ${
        invalid
          ? "border-[color:var(--color-negative)]"
          : open
            ? "border-[color:var(--color-muted)]"
            : "border-[color:var(--color-border)] hover:border-[color:var(--color-muted-soft)] focus-visible:border-[color:var(--color-muted)]"
      }`,
    };
  }
  return {
    sizing: size === "sm" ? "h-10 gap-2.5 rounded-lg pr-3 pl-3.5 text-[14px]" : "h-12 gap-3 rounded-xl pr-3.5 pl-4 text-[15px]",
    look: `border bg-white text-neutral-950 outline-none transition-[border-color,box-shadow,background-color] dark:bg-white/[0.05] dark:text-white ${
      invalid
        ? "border-red-500 dark:border-red-400 focus-visible:ring-4 focus-visible:ring-red-500/15"
        : open
          ? "border-neutral-950 dark:border-brand-400 dark:ring-4 dark:ring-brand-500/25"
          : "border-neutral-200 hover:border-neutral-300 focus-visible:border-neutral-950 dark:border-white/15 dark:hover:border-white/25 dark:focus-visible:border-brand-400 dark:focus-visible:ring-4 dark:focus-visible:ring-brand-500/25"
    }`,
  };
}

const listLook = {
  site: {
    list: "rounded-xl border border-neutral-200 bg-white p-1.5 text-neutral-800 shadow-[0_18px_44px_-16px_rgba(16,18,40,0.28),0_2px_6px_-2px_rgba(16,18,40,0.08)] dark:border-white/[0.12] dark:bg-[#1a1925] dark:text-white/85 dark:shadow-[0_24px_64px_-20px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.05)]",
    option: "gap-3 rounded-lg px-3 py-2 text-[15px] pointer-coarse:min-h-11 pointer-coarse:py-2.5",
    active: "bg-neutral-100 text-neutral-950 dark:bg-white/[0.07] dark:text-white",
    picked: "font-medium text-neutral-950 dark:text-white",
    check: "text-neutral-950 dark:text-brand-300",
    description: "text-[13px] text-neutral-500 dark:text-white/50",
    group: "px-3 pt-2.5 pb-1 text-[12px] font-medium text-neutral-500 dark:text-white/45",
    rule: "border-neutral-100 dark:border-white/[0.07]",
  },
  panel: {
    list: "rounded-xl border border-[color:var(--color-border)] bg-[color:var(--color-canvas-soft)] p-1 text-[color:var(--color-ink)] shadow-[0_16px_40px_-12px_rgba(0,0,0,0.7),inset_0_1px_0_var(--color-highlight)]",
    option: "gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] pointer-coarse:min-h-11 pointer-coarse:py-2.5",
    active: "bg-[color:var(--color-raised)]",
    picked: "font-medium",
    check: "text-[color:var(--color-ink)]",
    description: "text-[12px] text-[color:var(--color-muted)]",
    group: "px-2.5 pt-2 pb-1 text-[11.5px] text-[color:var(--color-muted-soft)]",
    rule: "border-[color:var(--color-rule-subtle)]",
  },
} as const;

/**
 * The one dropdown on coere.ai, in place of the browser's select: a field
 * in the look of the inputs beside it, and a list that floats over the page
 * on the body, below the field or above it where there is more room, never
 * past the screen's edges and scrolling past 320 pixels. The picked option
 * carries a check; options can be disabled, sit in groups and carry a
 * second line.
 *
 * It is the WAI-ARIA select only combobox: focus stays on the field and
 * aria-activedescendant names the lit option. Keys are in select-core.ts.
 * A hidden input carries the value under `name`, so a form, FormData, a
 * server action, `required` and a form reset work as with a native select.
 */
export function Select({
  options,
  value,
  defaultValue,
  onChange,
  name,
  id,
  form,
  required = false,
  disabled = false,
  invalid = false,
  placeholder,
  tone = "site",
  size = "md",
  className,
  fieldClassName,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  "aria-describedby": ariaDescribedby,
}: SelectProps) {
  const flat = flatten(options);
  // As a native select: a default no option has, or none, means the first option, unless a placeholder stands in.
  const initial = () => (flat.some((o) => o.value === defaultValue) ? defaultValue! : placeholder !== undefined ? "" : (flat[firstEnabled(flat)]?.value ?? ""));
  const controlled = value !== undefined;
  const [inner, setInner] = useState(initial);
  const current = controlled ? value : inner;
  const picked = flat.find((o) => o.value === current);

  const [menu, setMenu] = useState<Menu | null>(null);
  const [closing, setClosing] = useState(false);
  const [active, setActive] = useState(-1);
  const [failedCheck, setFailedCheck] = useState(false);
  const open = menu !== null && !closing;

  const field = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const hidden = useRef<HTMLInputElement>(null);
  const typed = useRef({ text: "", at: 0 });
  /** Whether the lit option moved by key, so it is scrolled into view; a pointer moving over the list must not scroll it. */
  const byKey = useRef(false);
  /** Bumped on each open, so a close that is still fading cannot shut a list opened again since. */
  const generation = useRef(0);

  const base = useId();
  const fieldId = id ?? `${base}-field`;
  const listId = `${base}-list`;
  const optionId = (i: number) => `${base}-option-${i}`;

  function measure(): Menu | null {
    const el = field.current;
    if (!el) return null;
    const box = el.getBoundingClientRect();
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const row = coarse ? 46 : tone === "panel" ? 32 : 40;
    const groups = options.filter(isGroup).length;
    const wanted = flat.reduce((h, o) => h + row + (o.description ? 18 : 0), 0) + groups * 30 + 14;
    return {
      at: place({ top: box.top, bottom: box.bottom, left: box.left, width: box.width }, { width: window.innerWidth, height: window.innerHeight }, wanted),
      wanted,
      label: ariaLabel ?? el.labels?.[0]?.textContent?.trim() ?? undefined,
      stats: Boolean(el.closest(".stats")),
      theme: el.closest("[data-theme]")?.getAttribute("data-theme") ?? undefined,
      host: el.closest("dialog") ?? document.body,
    };
  }

  function show(to: number) {
    const next = measure();
    if (!next || disabled) return;
    generation.current += 1;
    // A close still fading holds the list at nothing; opening again drops it.
    list.current?.getAnimations().forEach((a) => a.cancel());
    byKey.current = true;
    setMenu(next);
    setClosing(false);
    setActive(to);
  }

  function hide(refocus: boolean) {
    if (refocus) field.current?.focus();
    if (!menu || closing) return;
    const mine = generation.current;
    const done = () => {
      if (generation.current !== mine) return;
      setMenu(null);
      setClosing(false);
    };
    const el = list.current;
    if (!el || reducedMotion() || typeof el.animate !== "function") return done();
    setClosing(true);
    const lift = menu.at.side === "below" ? -4 : 4;
    el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateY(${lift}px) scale(0.985)` }], { duration: 90, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" }).finished.then(done, done);
  }

  function pick(index: number) {
    const option = flat[index];
    if (!option || option.disabled) return;
    setFailedCheck(false);
    if (option.value === current) return;
    if (!controlled) setInner(option.value);
    onChange?.(option.value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const now = event.timeStamp;
    const typing = typed.current.text !== "" && now - typed.current.at < TYPE_PAUSE;
    const intent = keyIntent(event.key, flat, { open, active, value: current, altKey: event.altKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, typing });
    switch (intent.kind) {
      case "open":
        event.preventDefault();
        show(intent.to);
        return;
      case "move":
        event.preventDefault();
        byKey.current = true;
        if (intent.to !== -1) setActive(intent.to);
        return;
      case "pick":
        event.preventDefault();
        pick(intent.index);
        hide(true);
        return;
      case "close":
        // A list inside a dialog closes alone; the dialog stays.
        event.preventDefault();
        event.stopPropagation();
        hide(true);
        return;
      case "leave":
        hide(false);
        return;
      case "type": {
        event.preventDefault();
        const text = (typing ? typed.current.text : "") + intent.char;
        typed.current = { text, at: now };
        const from = open ? active : startIndex(flat, current);
        const found = typeahead(flat, text, from);
        if (!open) show(found !== -1 ? found : startIndex(flat, current));
        else if (found !== -1) {
          byKey.current = true;
          setActive(found);
        }
        return;
      }
    }
  }

  // The list fades and lifts in from the field's side, pulled in from the right edge once its width is known.
  const shown = menu !== null;
  useLayoutEffect(() => {
    const el = list.current;
    if (!shown || !el) return;
    if (reducedMotion() || typeof el.animate !== "function") return;
    const below = el.dataset.side === "below";
    el.animate([{ opacity: 0, transform: `translateY(${below ? -4 : 4}px) scale(0.985)` }, { opacity: 1, transform: "none" }], { duration: 140, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  }, [shown]);

  useLayoutEffect(() => {
    const el = list.current;
    if (!el || !menu) return;
    const width = el.offsetWidth;
    const room = window.innerWidth - 8;
    el.style.left = `${Math.max(8, Math.min(menu.at.left, room - width))}px`;
  }, [menu]);

  // The lit option stays in view as keys move it.
  useEffect(() => {
    if (!shown || active < 0 || !byKey.current) return;
    document.getElementById(optionId(active))?.scrollIntoView({ block: "nearest" });
    // optionId only joins the stable id with the index.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, shown]);

  // While open: a press outside closes it, and scrolling or resizing moves it with the field.
  useEffect(() => {
    if (!shown) return;
    let frame = 0;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (list.current?.contains(target) || field.current?.contains(target)) return;
      setMenu(null);
      setClosing(false);
    };
    const follow = (event: Event) => {
      if (event.target instanceof Node && list.current?.contains(event.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = field.current?.getBoundingClientRect();
        if (!box || box.bottom < 0 || box.top > window.innerHeight) {
          setMenu(null);
          setClosing(false);
          return;
        }
        setMenu((m) => {
          if (!m) return m;
          const at = place({ top: box.top, bottom: box.bottom, left: box.left, width: box.width }, { width: window.innerWidth, height: window.innerHeight }, m.wanted);
          return { ...m, at };
        });
      });
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [shown]);

  // A form reset puts an uncontrolled select back to its first value, as it does a native one.
  useEffect(() => {
    const owner = hidden.current?.form;
    if (!owner || controlled) return;
    const reset = () => {
      setInner(initial());
      setFailedCheck(false);
    };
    owner.addEventListener("reset", reset);
    return () => owner.removeEventListener("reset", reset);
  });

  // A page Next keeps hidden to come back to must not come back with the list open.
  useLayoutEffect(
    () => () => {
      setMenu(null);
      setClosing(false);
    },
    [],
  );

  const looks = fieldLook(tone, size, open, invalid || failedCheck);
  const ll = listLook[tone];
  const chevron = tone === "panel" ? (size === "sm" ? 13 : 14) : size === "sm" ? 16 : 18;

  function renderOption(option: SelectOption, index: number) {
    const isPicked = option.value === current && current !== "";
    const isActive = index === active;
    return (
      <div
        key={`${option.value}-${index}`}
        id={optionId(index)}
        role="option"
        aria-selected={isPicked}
        aria-labelledby={`${optionId(index)}-label`}
        aria-describedby={option.description ? `${optionId(index)}-description` : undefined}
        aria-disabled={option.disabled || undefined}
        data-active={isActive || undefined}
        onPointerMove={() => {
          if (option.disabled || index === active) return;
          byKey.current = false;
          setActive(index);
        }}
        onClick={() => {
          if (option.disabled) return;
          pick(index);
          hide(true);
        }}
        className={`flex items-start select-none ${ll.option} ${option.disabled ? "cursor-not-allowed opacity-40" : "cursor-pointer"} ${isActive && !option.disabled ? ll.active : ""} ${isPicked ? ll.picked : ""}`}
      >
        <span className="min-w-0 flex-1">
          <span id={`${optionId(index)}-label`} className="block">
            {option.label}
          </span>
          {option.description ? (
            <span id={`${optionId(index)}-description`} className={`mt-0.5 block font-normal ${ll.description}`}>
              {option.description}
            </span>
          ) : null}
        </span>
        <CheckIcon size={tone === "panel" ? 14 : 16} className={`mt-[0.2em] shrink-0 ${ll.check} ${isPicked ? "" : "invisible"}`} />
      </div>
    );
  }

  // Each item's first option's place in the flat list, so ids and keys line up with `flat`.
  const firsts: number[] = [];
  for (let i = 0, n = 0; i < options.length; i++) {
    firsts.push(n);
    const item = options[i];
    n += isGroup(item) ? item.options.length : 1;
  }
  const body = options.map((item, gi) => {
    if (!isGroup(item)) return renderOption(item, firsts[gi]);
    const labelId = `${base}-group-${gi}`;
    return (
      <div key={`group-${gi}`} role="group" aria-labelledby={labelId} className={gi > 0 ? `mt-1 border-t pt-1 ${ll.rule}` : undefined}>
        <div id={labelId} role="presentation" className={ll.group}>
          {item.label}
        </div>
        {item.options.map((option, oi) => renderOption(option, firsts[gi] + oi))}
      </div>
    );
  });

  return (
    <div className={`relative ${className ?? "w-full"}`}>
      <button
        ref={field}
        type="button"
        id={fieldId}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledby}
        aria-describedby={ariaDescribedby}
        aria-invalid={invalid || failedCheck || undefined}
        aria-required={required || undefined}
        disabled={disabled}
        data-state={open ? "open" : "closed"}
        onClick={() => (open ? hide(true) : show(startIndex(flat, current)))}
        onKeyDown={onKeyDown}
        // Space would click the button again as it comes up.
        onKeyUp={(event) => (event.key === " " ? event.preventDefault() : undefined)}
        className={`flex w-full items-center text-left disabled:cursor-not-allowed disabled:opacity-60 ${fieldClassName ?? looks.sizing} ${looks.look}`}
      >
        <span className={`min-w-0 flex-1 truncate ${picked ? "" : tone === "panel" ? "text-[color:var(--color-muted-soft)]" : "text-neutral-400 dark:text-white/50"}`}>{picked?.label ?? placeholder ?? ""}</span>
        <ChevronDownIcon
          size={chevron}
          className={`shrink-0 transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-180" : ""} ${tone === "panel" ? "text-[color:var(--color-muted)]" : "text-neutral-500 dark:text-white/55"}`}
        />
      </button>
      {required ? (
        // Kept out of sight and reach but not type="hidden", so the browser still checks `required` and points at the field.
        <input
          ref={hidden}
          tabIndex={-1}
          aria-hidden
          name={name}
          form={form}
          value={current ?? ""}
          required
          disabled={disabled}
          autoComplete="off"
          onChange={() => {}}
          onInvalid={() => setFailedCheck(true)}
          onFocus={() => field.current?.focus()}
          className="pointer-events-none absolute bottom-0 left-4 h-px w-px opacity-0"
        />
      ) : (
        <input ref={hidden} type="hidden" name={name} form={form} value={current ?? ""} disabled={disabled} />
      )}
      {menu
        ? createPortal(
            <div className={menu.stats ? "stats" : undefined} data-theme={menu.theme} style={{ display: "contents" }}>
              <div
                ref={list}
                id={listId}
                role="listbox"
                tabIndex={-1}
                aria-label={ariaLabelledby ? undefined : menu.label}
                aria-labelledby={ariaLabelledby}
                data-side={menu.at.side}
                // The field keeps focus while the list is used.
                onMouseDown={(event) => event.preventDefault()}
                className={`fixed z-[1000] overflow-y-auto overscroll-contain outline-none ${ll.list}`}
                style={{
                  top: menu.at.side === "below" ? menu.at.offset : undefined,
                  bottom: menu.at.side === "above" ? menu.at.offset : undefined,
                  left: menu.at.left,
                  minWidth: menu.at.minWidth,
                  maxWidth: menu.at.maxWidth,
                  width: "max-content",
                  maxHeight: menu.at.maxHeight,
                  transformOrigin: menu.at.side === "below" ? "top" : "bottom",
                  pointerEvents: closing ? "none" : undefined,
                }}
              >
                {body}
              </div>
            </div>,
            menu.host,
          )
        : null}
    </div>
  );
}
