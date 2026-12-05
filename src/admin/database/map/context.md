# src/admin/database/map

The schema map: a card per table with lines between foreign keys, with zoom, pan and search.

| Name | What it does |
|---|---|
| `edges.ts` | Draws the foreign key lines between cards. |
| `icons.tsx` | Small icons for key, link and null marks. |
| `layout.ts` | Places tables in groups automatically. |
| `layout.test.ts` | Tests that every table in the schema gets a place. |
| `map-search.tsx` | Search for a table or column. |
| `minimap.tsx` | The whole map in small, with the view outlined. |
| `positions.ts` | Remembers dragged card positions in this browser. |
| `schema-map.tsx` | The map itself. |
| `table-card.tsx` | One table's card. |
| `table-details.tsx` | The picked table's figures and links. |
| `use-viewport.ts` | Pan and zoom without re-rendering. |
| `view-math.ts` | Camera math for zoom and fit. |
| `view.test.ts` | Tests for the camera, search and value formatting. |
