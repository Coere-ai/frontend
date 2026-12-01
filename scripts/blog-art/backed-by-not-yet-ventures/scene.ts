import { defineScene, imageSource } from "dot-art";

const src = () => imageSource({ src: "/lockup.png", zoom: 1, black: 0.38, white: 0.92, gamma: 1.0, local: 0, edge: 0.25, fill: 1, saturation: 1.15, motion: "sweep" });

/** Coere x Not Yet Ventures as an LED wall: the blog cover for backed-by-not-yet-ventures. */
export const backed = defineScene({
  id: "backed", title: "", loop: 8, background: "#05060f", samples: 3, poster: 7.6,
  sources: [src()],
  style: { cell: 7, mark: "square", size: [0.5, 0.8], round: 0.14, ghost: 0.07, ghostColor: "#161c40", gamma: 1.05, color: { by: "source", highlight: 0.55, shade: 0.35 } },
  bloom: { strength: 0.45 },
});
