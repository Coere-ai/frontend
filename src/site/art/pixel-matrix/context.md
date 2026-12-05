# src/site/art/pixel-matrix

The LED wall with floating logos.

| Name | What it does |
|---|---|
| `gl.ts` | WebGL program helpers. |
| `layout.ts` | Where each logo rests. |
| `logos.ts` | Every mark the wall can draw. |
| `palette.ts` | The wall's colour ramp. |
| `pixel-matrix.test.ts` | Tests for rasterizing and sampling. |
| `rasterize.ts` | Turns a logo into lit cells. |
| `renderer.ts` | Draws each frame. |
| `sample.ts` | Packs lit cells for the GPU. |
| `scene.ts` | Placed logos and their light. |
| `shaders.ts` | The wall's shader passes. |
| `wall.ts` | The dim wall behind the logos. |
