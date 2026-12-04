"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { SchemaPayload } from "@/lib/admin/db/types";

import { areaOf } from "../areas";
import { routeEdges, type Edge } from "./edges";
import { FitIcon, MinusIcon, MoreIcon, PlusIcon } from "./icons";
import { layoutMap, type Box } from "./layout";
import { MapSearch, type Hit } from "./map-search";
import { Minimap, type MinimapHandle } from "./minimap";
import { loadMoved, saveMoved, type Moved } from "./positions";
import { TableCard, type CardTone } from "./table-card";
import { TableDetails } from "./table-details";
import { useViewport } from "./use-viewport";
import { fitBox, unionBox, visibleBox, type View } from "./view-math";

/**
 * The whole database as a map, in the manner of Supabase's schema
 * visualizer: a card per table, lines from each foreign key column to the
 * column it points at. Wheel or pinch to zoom, drag the canvas to pan, drag
 * a card to move it (remembered in this browser), click a table to pick it:
 * its lines turn blue and the tables it has nothing to do with dim. Double
 * click, or Browse rows beside it, opens it in the table browser.
 */

type Hover = { table: string; column: string | null } | null;

export function SchemaMap({ data, onBrowse }: { data: SchemaPayload; onBrowse: (name: string) => void }) {
  const tables = data.tables;
  const byName = useMemo(() => new Map(tables.map((t) => [t.name, t])), [tables]);
  const layout = useMemo(
    () =>
      layoutMap(
        tables.map((t) => ({ name: t.name, area: areaOf(t.name), columns: t.columns.length })),
        data.relations.map((r) => ({ from: r.from, to: r.to })),
      ),
    [tables, data.relations],
  );
  // The map only renders in the browser (its data loads there), so storage can be read on the first render.
  const [moved, setMoved] = useState<Moved>(() => loadMoved());
  const cards = useMemo(() => {
    const out: Record<string, Box> = {};
    for (const [name, box] of Object.entries(layout.cards)) out[name] = moved[name] ? { ...box, ...moved[name] } : box;
    return out;
  }, [layout, moved]);

  const columnIndex = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tables) t.columns.forEach((c, i) => m.set(`${t.name}.${c.name}`, i));
    return (table: string, column: string) => m.get(`${table}.${column}`) ?? -1;
  }, [tables]);
  const edges = useMemo(
    () => routeEdges(data.relations.map((r, i) => ({ id: `${r.from}.${r.fromColumn}>${r.to}.${r.toColumn}#${i}`, ...r })), cards, columnIndex),
    [data.relations, cards, columnIndex],
  );

  const [picked, setPicked] = useState<string | null>(null);
  const [hover, setHover] = useState<Hover>(null);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<{ name: string; x: number; y: number } | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [full, setFull] = useState(false);

  const zoomLabel = useRef<HTMLSpanElement>(null);
  const minimap = useRef<MinimapHandle>(null);
  const onView = useCallback((v: View) => {
    if (zoomLabel.current) zoomLabel.current.textContent = `${Math.round(v.k * 100)}%`;
    minimap.current?.show(v);
  }, []);
  const { viewport, world, getView, wasDrag, apply, zoomBy, fit, centreOn, size } = useViewport(onView);
  const readVisible = useCallback(() => visibleBox(getView(), size().w, size().h), [getView, size]);

  const everything = useMemo(() => unionBox(Object.values(cards)), [cards]);
  const fitAll = useCallback(() => fit(everything, 1), [fit, everything]);

  // Fit the whole map once it first has a size, and again when going full screen and back.
  const fittedFor = useRef<string | null>(null);
  useLayoutEffect(() => {
    const key = `${full}`;
    if (fittedFor.current === key) return;
    fittedFor.current = key;
    fit(unionBox(Object.values(layout.cards)), 1);
  }, [fit, layout, full]);

  // A drag ends by saving where the cards now are.
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) return;
    dirty.current = false;
    saveMoved(moved);
  }, [moved]);

  /** Picks a table and fits it with the tables it links to, beside the details panel. */
  const focus = useCallback(
    (name: string) => {
      const box = cards[name];
      if (!box) return;
      const linked = data.relations.flatMap((r) => (r.from === name ? [r.to] : r.to === name ? [r.from] : []));
      const group = unionBox([box, ...linked.map((n) => cards[n]).filter((b): b is Box => !!b)]);
      const { w, h } = size();
      const panel = w > 640 ? 312 : 0;
      const v = fitBox(group, w - panel, h - 72, 40, 1);
      // A table with links all over the map is shown at a zoom that still reads, centred, its neighbours around it.
      const k = 0.45;
      // The group's top sits under the toolbar, unless that would push the table itself off the bottom.
      const top = 104 - group.y * k;
      const y = (box.y + box.h) * k + top <= h - 24 ? top : h / 2 - (box.y + box.h / 2) * k;
      apply(v.k < k ? { k, x: (w - panel) / 2 - (box.x + box.w / 2) * k, y } : { ...v, y: v.y + 72 });
      setPicked(name);
    },
    [cards, data.relations, size, apply],
  );

  // Dragging a card, or a click on it.
  const onDown = useCallback(
    (e: React.PointerEvent, name: string) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      setMenu(null);
      const start = { x: e.clientX, y: e.clientY };
      const origin = cards[name]!;
      let travel = 0;
      const move = (ev: PointerEvent) => {
        const k = getView().k;
        travel = Math.max(travel, Math.abs(ev.clientX - start.x) + Math.abs(ev.clientY - start.y));
        if (travel < 4) return;
        dirty.current = true;
        setMoved((m) => ({ ...m, [name]: { x: Math.round(origin.x + (ev.clientX - start.x) / k), y: Math.round(origin.y + (ev.clientY - start.y) / k) } }));
      };
      const up = () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        if (travel < 4) setPicked((p) => (p === name ? null : name));
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", up);
    },
    [cards, getView],
  );

  const onHoverColumn = useCallback((table: string, column: string | null) => setHover(column === null && table === "" ? null : { table, column }), []);

  // What the pick or the hover lights.
  const neighbours = useMemo(() => {
    if (!picked) return null;
    const set = new Set<string>([picked]);
    for (const r of data.relations) {
      if (r.from === picked) set.add(r.to);
      if (r.to === picked) set.add(r.from);
    }
    return set;
  }, [picked, data.relations]);

  const edgeTone = useCallback(
    (e: Edge): "lit" | "dim" | "plain" => {
      const touchesColumn = hover?.column && ((e.from === hover.table && e.fromColumn === hover.column) || (e.to === hover.table && e.toColumn === hover.column));
      const touchesHover = hover && !hover.column && (e.from === hover.table || e.to === hover.table);
      if (touchesColumn || touchesHover) return "lit";
      if (picked) return e.from === picked || e.to === picked ? "lit" : "dim";
      return "plain";
    },
    [hover, picked],
  );

  /** Per table, the columns to light: the ends of every lit line. Stable sets, so unchanged cards skip their render. */
  const litColumns = useMemo(() => {
    const m = new Map<string, Set<string>>();
    const add = (t: string, c: string) => m.set(t, (m.get(t) ?? new Set()).add(c));
    for (const e of edges) {
      if (edgeTone(e) !== "lit") continue;
      add(e.from, e.fromColumn);
      add(e.to, e.toColumn);
    }
    return m;
  }, [edges, edgeTone]);

  const q = query.trim().toLowerCase();
  const found = useMemo(() => {
    if (!q) return null;
    const m = new Map<string, Set<string>>();
    for (const t of tables) {
      const cols = new Set(t.columns.filter((c) => c.name.includes(q)).map((c) => c.name));
      if (cols.size || t.name.includes(q)) m.set(t.name, cols);
    }
    return m;
  }, [q, tables]);

  const toneOf = (name: string): CardTone => {
    if (picked === name) return "picked";
    if (neighbours) return neighbours.has(name) ? "linked" : "dim";
    if (found) return found.has(name) ? "plain" : "dim";
    return "plain";
  };

  const pickHit = (h: Hit) => {
    focus(h.table);
    if (h.column) setHover({ table: h.table, column: h.column });
  };

  // Keys while the canvas has the focus, and Esc to leave full screen.
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [full]);

  const onCanvasKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement) !== viewport.current) return;
    const v = getView();
    const step = 80;
    if (e.key === "+" || e.key === "=") zoomBy(1.2);
    else if (e.key === "-") zoomBy(1 / 1.2);
    else if (e.key === "0") fitAll();
    else if (e.key === "ArrowLeft") apply({ ...v, x: v.x + step });
    else if (e.key === "ArrowRight") apply({ ...v, x: v.x - step });
    else if (e.key === "ArrowUp") apply({ ...v, y: v.y + step });
    else if (e.key === "ArrowDown") apply({ ...v, y: v.y - step });
    else if (e.key === "Escape") setPicked(null);
    else return;
    e.preventDefault();
  };

  const pickedTable = picked ? byName.get(picked) : undefined;
  const sorted = useMemo(() => [...edges].sort((a, b) => Number(edgeTone(a) === "lit") - Number(edgeTone(b) === "lit")), [edges, edgeTone]);

  return (
    <div className={full ? "fixed inset-0 z-[70] p-0" : "relative"} style={full ? { background: "var(--color-sidebar)" } : undefined}>
      <div className={`relative overflow-hidden ${full ? "h-full" : "h-[min(78vh,820px)] min-h-[440px] rounded-2xl border"}`} style={{ borderColor: "var(--color-border)" }}>
        <div
          ref={viewport}
          tabIndex={0}
          role="application"
          aria-label="Database map. Arrow keys pan, plus and minus zoom, 0 fits the map."
          className="db-map absolute inset-0 outline-none"
          onKeyDown={onCanvasKey}
          onClick={(e) => {
            if (e.target === e.currentTarget && !wasDrag()) {
              setPicked(null);
              setMenu(null);
              setToolsOpen(false);
            }
          }}
        >
          <div ref={world} className="absolute top-0 left-0 origin-top-left" style={{ willChange: "transform" }} onClick={(e) => e.target === e.currentTarget && !wasDrag() && setPicked(null)}>
            {layout.areas.map((a) => (
              <div key={a.id} className="db-area pointer-events-none absolute font-medium text-[color:var(--color-muted)]" style={{ left: a.box.x + 2, top: a.box.y + 30, width: a.box.w + 120 }}>
                {a.label}
              </div>
            ))}
            <svg className="pointer-events-none absolute top-0 left-0 overflow-visible" width="1" height="1" aria-hidden>
              {sorted.map((e) => {
                const tone = edgeTone(e);
                return (
                  <g key={e.id}>
                    <path className="db-edge" data-tone={tone} d={e.d} />
                    <circle className="db-end" data-tone={tone} cx={e.ex} cy={e.ey} r={3} />
                    <circle className="db-end" data-tone={tone} cx={e.sx} cy={e.sy} r={2.25} />
                  </g>
                );
              })}
            </svg>
            {tables.map((t) =>
              cards[t.name] ? (
                <TableCard
                  key={t.name}
                  table={t}
                  box={cards[t.name]!}
                  tone={toneOf(t.name)}
                  lit={litColumns.get(t.name) ?? null}
                  found={found?.get(t.name) ?? null}
                  onDown={onDown}
                  onHoverColumn={onHoverColumn}
                  onMenu={(name, at) => {
                    const r = viewport.current!.getBoundingClientRect();
                    setMenu({ name, x: at.x - r.left, y: at.y - r.top });
                  }}
                  onOpen={onBrowse}
                />
              ) : null,
            )}
          </div>
        </div>

        <div className="absolute top-3 left-3 z-10">
          <MapSearch tables={tables} query={query} onQuery={setQuery} onPick={pickHit} />
        </div>

        <div data-map-stop className={`absolute top-3 z-10 flex items-center gap-1 rounded-lg border p-0.5 ${pickedTable ? "right-[316px] max-sm:hidden" : "right-3"}`} style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          <ToolButton label="Zoom out" onClick={() => zoomBy(1 / 1.25)}>
            <MinusIcon />
          </ToolButton>
          <span ref={zoomLabel} className="w-11 text-center font-mono text-[11.5px] text-[color:var(--color-muted)] tabular-nums" aria-live="off">
            100%
          </span>
          <ToolButton label="Zoom in" onClick={() => zoomBy(1.25)}>
            <PlusIcon />
          </ToolButton>
          <ToolButton label="Fit to screen" onClick={fitAll}>
            <FitIcon />
          </ToolButton>
          <div className="relative">
            <ToolButton label="More" onClick={() => setToolsOpen((o) => !o)}>
              <MoreIcon className="h-3.5 w-3.5" />
            </ToolButton>
            {toolsOpen ? (
              <Menu
                style={{ right: 0, top: 34 }}
                items={[
                  {
                    label: "Reset layout",
                    run: () => {
                      dirty.current = true;
                      setMoved({});
                      fit(unionBox(Object.values(layout.cards)), 1);
                    },
                  },
                  { label: full ? "Leave full screen" : "Full screen", run: () => setFull((f) => !f) },
                ]}
                onClose={() => setToolsOpen(false)}
              />
            ) : null}
          </div>
        </div>

        {menu ? (
          <Menu
            style={{ left: Math.max(8, menu.x - 180), top: menu.y + 4 }}
            items={[
              { label: "Browse rows", run: () => onBrowse(menu.name) },
              { label: "Show links", run: () => setPicked(menu.name) },
              { label: "Centre on it", run: () => focus(menu.name) },
              { label: "Copy name", run: () => void navigator.clipboard?.writeText(menu.name).catch(() => {}) },
            ]}
            onClose={() => setMenu(null)}
          />
        ) : null}

        {pickedTable ? (
          <TableDetails table={pickedTable} relations={data.relations} onPick={focus} onBrowse={onBrowse} onClose={() => setPicked(null)} />
        ) : (
          <div className="absolute right-3 bottom-3 z-10 max-sm:hidden">
            <Minimap ref={minimap} cards={cards} bounds={everything} picked={picked} onCentre={centreOn} read={readVisible} />
          </div>
        )}
      </div>
    </div>
  );
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="grid h-7 w-7 place-items-center rounded-md text-[color:var(--color-muted)] hover:bg-[color:var(--color-raised)] hover:text-[color:var(--color-ink)]">
      {children}
    </button>
  );
}

/** A small menu of actions; Esc or a click outside closes it. */
function Menu({ items, style, onClose }: { items: { label: string; run: () => void }[]; style: React.CSSProperties; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    ref.current?.querySelector("button")?.focus();
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    window.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", away, true);
      window.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <div ref={ref} data-map-stop role="menu" className="absolute z-30 w-44 rounded-lg border py-1 shadow-xl" style={{ ...style, borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      {items.map((it) => (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          onClick={() => {
            it.run();
            onClose();
          }}
          className="block w-full px-3 py-1.5 text-left text-[12.5px] text-[color:var(--color-ink)] outline-none hover:bg-[color:var(--color-raised)] focus:bg-[color:var(--color-raised)]"
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}
