# src/site/graph

The memory graph drawn on a canvas: a person or organization in the middle, sections around them, and memories under each, laid out as a balloon tree.

| Name | What it does |
|---|---|
| `controller.ts` | Lays the tree out once, paints on change, and handles pan and zoom. |
| `crowd.ts` | Points a branch must keep clear of. |
| `draw.ts` | Draws one frame. |
| `fan.ts` | Where a node's branches go. |
| `from-index.ts` | Turns a memory index into graph points. |
| `from-index.test.ts` | Tests for that conversion. |
| `graph-canvas.tsx` | The graph on a canvas, in a card. |
| `label-asks.ts` | Which points ask for a label first. |
| `labels.ts` | Places labels without overlap. |
| `layout.ts` | Where every point goes. |
| `line-room.ts` | Makes sure every line between linked points shows. |
| `paint.ts` | Paints a frame for the graph's state. |
| `project.ts` | Points as the canvas sees them for one view. |
| `rings.ts` | Where a node's chats sit around it. |
| `size.ts` | How big each point is drawn. |
| `spread.ts` | How much room lines need at a given zoom. |
| `stretch.ts` | Gives lines room once the tree is placed. |
| `theme.ts` | The graph's colours. |
| `tree.ts` | Safe walks over the nodes as a tree. |
| `types.ts` | The data a page hands the graph. |
| `view.ts` | The camera: pan, zoom and fit. |
