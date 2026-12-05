# src/site/blog/covers

Blog covers, drawn as SVG on an LED wall from the Coere mark and AI logos, so the covers read as one set.

| Name | What it does |
|---|---|
| `frame.ts` | The scene every cover shares. |
| `grid.ts` | Turns the scene into a true pixel grid. |
| `grid.test.ts` | Tests for the grid. |
| `index.ts` | Draws a post's cover by its kind. |
| `load.ts` | Caches covers drawn in this process. |
| `motifs-company.ts` | Company news and year covers. |
| `motifs-product.ts` | Product covers for Connect, Solutions and Forge. |
| `pixelate.ts` | Averages the scene under each cell. |
| `png.ts` | A small PNG reader. |
| `render.ts` | Draws SVG to pixels on the server. |
| `shapes.ts` | Drawing helpers: the mark, logos and a seeded random source. |
