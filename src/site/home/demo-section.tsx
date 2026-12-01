import { backgrounds } from "@/site/content/backgrounds";
import { films } from "@/site/content/films";
import { Container } from "@/site/ui/container";
import { FilmShowcase } from "@/site/ui/film-showcase";

/** The full v2 demo, right under the /demo page's heading, so its artwork loads first. Watch demo in the hero opens the same film. */
export function DemoSection() {
  return (
    <section id="demo" className="scroll-mt-24 pb-8 md:pb-12">
      <Container>
        <FilmShowcase film={films.v2} backdrop={backgrounds.ribbons} eager />
      </Container>
    </section>
  );
}
