"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { InviteArt } from "./invite-art";
import "./invite-stage.css";

/**
 * The invite page's one screen and its opening (docs/accounts.md 17.2).
 *
 * On a wide screen the opening plays as one sequence, about 7 seconds in
 * all: the flower of letters blooms alone in the middle of the screen,
 * "Welcome Maya!" types out under it, then the welcome glides to the left
 * column and the flower to the right, and last the line, the price and the
 * install button fade in under the welcome. On a phone it blooms in place,
 * types, then the rest appears, stacked. Only transforms and opacity move,
 * so nothing reflows.
 *
 * The page is drawn in its final state on the server. A small inline
 * script, run as the HTML is parsed and before the first paint, starts the
 * opening (data-phase="load") unless the visitor asks for less motion or
 * already saw it in this tab's session, so neither ever sees a flash of
 * the final layout nor waits on an animation. Without script, with reduced
 * motion, without WebGL, or if the flower is slow to come, the final state
 * shows at once. The full welcome is in the DOM for screen readers from
 * the start; the button is hidden (so not focusable) until it shows.
 */

const SEEN = "coere-invite-opening";

/** The phases, in order. "final" is also the resting state. */
type Phase = "load" | "bloom" | "name" | "split" | "final";

/** Seconds from the flower's first frame, on a wide screen and on a phone. */
const WIDE_AT = { name: 2.5, split: 4.4, final: 5.9 };
const PHONE_AT = { name: 2.4, split: 3.8, final: 3.8 };
/** The flower plays faster while it opens alone, then at its own pace. */
const OPENING_SPEED = 2;
/** If the flower has not drawn its first frame by then, the page shows its final state. */
const WAIT_MS = 4500;

const START = `(function(){try{var r=document.currentScript.parentElement;if(matchMedia("(prefers-reduced-motion: reduce)").matches||sessionStorage.getItem("${SEEN}"))return;r.setAttribute("data-phase","load");r.setAttribute("data-anim","")}catch(e){}})()`;

/** Runs before the first paint on a full load; a client side visit renders it inert (text/plain), and the effect then shows the final state. */
function StartScript() {
  return <script type={typeof window === "undefined" ? "text/javascript" : "text/plain"} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: START }} />;
}

/** A character's rough width in em at the heading's weight and tracking, for sizing a name to fit. */
function charEm(c: string): number {
  if (/[　-鿿가-힯＀-￯]/.test(c)) return 1;
  if (/\s/.test(c)) return 0.26;
  if (/[mwMW]/.test(c)) return 0.8;
  if (/[A-Z]/.test(c)) return 0.66;
  if (/[iljtf.,!'¡]/.test(c)) return 0.3;
  return 0.55;
}

const emWidth = (s: string) => [...s].reduce((sum, c) => sum + charEm(c), 0);

/**
 * "Welcome Maya!" letter by letter, each word kept whole, for the typing.
 * The letters are hidden from screen readers; the h1 says the whole line.
 * The size comes from the longest word and the whole line, so a long name
 * shrinks or takes two lines and never runs out of its column.
 */
function Heading({ text }: { text: string }) {
  const words = text.split(/(\s+)/).filter(Boolean);
  const longest = Math.max(1, ...words.filter((w) => !/^\s+$/.test(w)).map(emWidth));
  const total = Math.max(1, emWidth(text));
  const letters = [...text].filter((c) => !/\s/.test(c)).length;
  // About a second of typing however long the name is.
  const step = Math.min(70, 1000 / Math.max(1, letters));
  let i = 0;
  return (
    <h1 className="invite-heading" style={{ ["--lw" as string]: longest.toFixed(2), ["--tw" as string]: total.toFixed(2) }}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((w, wi) =>
          /^\s+$/.test(w) ? (
            " "
          ) : (
            <span key={wi} className="inline-block whitespace-nowrap">
              {[...w].map((c, ci) => (
                <span key={ci} className="invite-letter" style={{ ["--d" as string]: `${Math.round(i++ * step)}ms` }}>
                  {c}
                </span>
              ))}
            </span>
          ),
        )}
      </span>
    </h1>
  );
}

export function InviteStage({ eyebrow, heading, children }: { eyebrow: string; heading: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const flower = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [opening, setOpening] = useState(false);
  const [words, setWords] = useState<boolean | undefined>(undefined);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const started = useRef(false);

  const setPhase = (p: Phase) => {
    if (root.current) root.current.dataset.phase = p;
  };
  const finish = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setPhase("final");
    setOpening(false);
    setWords(true);
  };

  useEffect(() => {
    const el = root.current;
    if (!el || el.dataset.phase !== "load") return;
    try {
      sessionStorage.setItem(SEEN, "1");
    } catch {
      // A tab that keeps nothing plays the opening each time.
    }
    // On a wide screen, where the flower and the welcome start: the middle of the screen, the welcome under the flower.
    if (matchMedia("(min-width: 1024px)").matches && flower.current && head.current) {
      // Measured from the final places, so any offset set before is cleared first.
      for (const v of ["--fx", "--fy", "--tx", "--ty"]) el.style.removeProperty(v);
      const f = flower.current.getBoundingClientRect();
      const h = head.current.getBoundingClientRect();
      const cx = innerWidth / 2;
      const flowerY = 72 + (innerHeight - 72) * 0.42;
      const nameY = Math.min(innerHeight - h.height / 2 - 24, flowerY + f.height * 0.38);
      el.style.setProperty("--fx", `${cx - (f.left + f.width / 2)}px`);
      el.style.setProperty("--fy", `${flowerY - (f.top + f.height / 2)}px`);
      el.style.setProperty("--tx", `${cx - (h.left + h.width / 2)}px`);
      el.style.setProperty("--ty", `${nameY - (h.top + h.height / 2)}px`);
    }
    // The phase was set on the DOM before hydration; React learns it here once.
    setOpening(true);
    setWords(false);
    const wait = setTimeout(() => {
      if (!started.current) finish();
    }, WAIT_MS);
    timers.current.push(wait);
    // A window resized mid opening has stale places: show the final state.
    const resized = () => finish();
    addEventListener("resize", resized, { once: true });
    const list = timers.current;
    return () => {
      removeEventListener("resize", resized);
      list.forEach(clearTimeout);
    };
    // finish only touches refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ready = () => {
    const el = root.current;
    if (started.current || !el || el.dataset.phase !== "load") return;
    started.current = true;
    const at = matchMedia("(min-width: 1024px)").matches ? WIDE_AT : PHONE_AT;
    setPhase("bloom");
    timers.current.push(
      setTimeout(() => setPhase("name"), at.name * 1000),
      setTimeout(() => {
        setPhase("split");
        setOpening(false);
      }, at.split * 1000),
      setTimeout(() => {
        setPhase("final");
        setWords(true);
      }, at.final * 1000),
    );
  };

  return (
    <div ref={root} data-invite-stage="" data-phase="final" suppressHydrationWarning className="invite-stage relative h-full">
      <StartScript />
      <div className="mx-auto grid h-full w-full max-w-[1160px] content-center items-center px-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,500px)] lg:grid-rows-1 lg:gap-x-10 lg:px-8">
        <div ref={flower} className="invite-flower lg:order-2">
          <InviteArt
            frameClassName="h-[min(30svh,250px)] sm:h-[min(36svh,360px)] lg:h-[min(62svh,560px)]"
            wordsClassName="-mt-3 lg:-mt-10"
            speed={opening ? OPENING_SPEED : 1}
            words={words}
            onReady={ready}
            onError={finish}
          />
        </div>
        <div className="invite-copy pt-5 lg:order-1 lg:pt-0">
          <p className="invite-eyebrow text-sm font-medium text-brand-300">{eyebrow}</p>
          <div ref={head} className="invite-head mt-3 w-fit max-w-full lg:mt-4">
            <Heading text={heading} />
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
