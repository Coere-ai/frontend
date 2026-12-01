import type { Background } from "@/site/content/backgrounds";
import type { Film } from "@/site/content/films";
import { FilmFrame } from "./film-frame";
import { Reveal } from "./reveal";
import { SizedPhoto } from "./sized-photo";

/**
 * A film set like a product shot: the player floats over artwork inside one
 * large rounded frame. The player's width is capped by the screen's height,
 * so the whole thing always fits in view below the navbar. `eager` is for a
 * showcase at the top of a page, where its artwork is the largest thing
 * painted first: it loads at once, ahead of the rest.
 */
export function FilmShowcase({ film, backdrop, eager = false }: { film: Film; backdrop: Background; eager?: boolean }) {
  return (
    <div className="relative overflow-hidden rounded-[28px] bg-neutral-950 md:rounded-[36px] dark:ring-1 dark:ring-white/10">
      <SizedPhoto src={backdrop.src} alt="" fill sizes="100vw" className="object-cover" loading={eager ? "eager" : undefined} fetchPriority={eager ? "high" : undefined} />
      <div className="absolute inset-0 bg-gradient-to-b from-neutral-950/0 to-neutral-950/35" />
      <div className="relative px-3 py-6 sm:px-8 sm:py-10 md:px-[7%] md:py-[5.5%]">
        <Reveal className="mx-auto w-full max-w-[calc((100svh-13rem)*1.6)]">
          <FilmFrame film={film} />
        </Reveal>
      </div>
    </div>
  );
}
