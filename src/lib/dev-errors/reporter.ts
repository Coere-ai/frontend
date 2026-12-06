import { groupKey, scrubMessage, scrubPath, scrubStack, type ErrorKind } from "./scrub";

/**
 * The page side of the Dev page (docs/admin.md, Dev; docs/security.md 17):
 * hears uncaught errors, unhandled promise rejections, console.error and
 * console.warn, scrubs each one, folds repeats of one fault together, and
 * sends a batch a few seconds after the first, or as the page hides. It
 * never patches fetch, XHR or WebSocket itself (coere.ai's own pages wrap
 * their fetch in instrumentation-client.ts and hand failed calls to
 * `note`), never reads the page's text, and
 * drops errors thrown by other extensions' scripts. Everything it needs
 * from the browser is handed in, so the tests drive it with fakes.
 */

/** A batch goes this long after its first event, or sooner when it is full or the page hides. */
export const FLUSH_MS = 5_000;
/** Events in one batch, and the most this page load sends at all. */
export const BATCH_MAX = 20;
export const LOAD_MAX = 100;
/** Events sent in any one minute. */
export const MINUTE_MAX = 30;
/** How many times one fault is sent in a page load; past it, it is only counted locally and dropped. */
export const KEY_MAX = 5;

export interface ReporterScope {
  addEventListener(type: string, fn: (e: unknown) => void): void;
  console: Pick<Console, "error" | "warn">;
}

export interface ReporterOptions {
  scope: ReporterScope;
  source: "site";
  /** The page's path now; scrubbed before it is used. */
  page(): string;
  app: string | null;
  /** Sends one JSON body; true when the browser took it. */
  send(body: string): boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

interface Pending {
  kind: ErrorKind;
  message: string;
  stack: string | null;
  page: string;
  repeats: number;
}

/** Words for a console argument: strings and numbers as they are, an Error by its name and message, anything else as a placeholder, never its contents. */
function argText(a: unknown): string {
  if (typeof a === "string") return a;
  if (typeof a === "number" || typeof a === "boolean" || typeof a === "bigint") return String(a);
  if (a instanceof Error) return `${a.name}: ${a.message}`;
  if (a === null || a === undefined) return String(a);
  return "<object>";
}

/** A console call's words, with printf style placeholders filled the way the console fills them. */
export function consoleText(args: readonly unknown[]): string {
  if (!args.length) return "";
  const [first, ...rest] = args;
  if (typeof first !== "string") return args.map(argText).join(" ");
  let i = 0;
  const head = first.replace(/%[sdifoOc]/g, (m) => {
    if (i >= rest.length) return m;
    const a = rest[i++];
    return m === "%c" ? "" : argText(a);
  });
  return [head, ...rest.slice(i).map(argText)].join(" ");
}

/** What an error event, a rejection's reason or a console call's Error carries. */
function fromThrown(thrown: unknown, fallback: string): { message: string; stack: string | null } {
  if (thrown instanceof Error) return { message: `${thrown.name}: ${thrown.message}`, stack: typeof thrown.stack === "string" ? thrown.stack : null };
  if (typeof thrown === "string") return { message: thrown, stack: null };
  return { message: fallback, stack: null };
}

/** Whether the fault came from a browser extension's script rather than this site's own. */
export function fromAnotherExtension(stack: string | null, filename?: string): boolean {
  const first = (stack ?? "").split("\n").find((l) => /:\/\//.test(l)) ?? filename ?? "";
  return /\b(?:chrome|moz|safari-web)-extension:\/\//.test(first);
}

export interface Reporter {
  /** Records one event, as the listeners do. Exposed for the tests. */
  note(kind: ErrorKind, rawMessage: string, rawStack: string | null): void;
  /** Sends what is waiting now. */
  flush(): void;
}

export function installReporter(o: ReporterOptions): Reporter {
  const now = o.now ?? Date.now;
  const setTimer = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const pending = new Map<string, Pending>();
  const sentPerKey = new Map<string, number>();
  const minute: number[] = [];
  let sentTotal = 0;
  let timer: unknown = null;
  // A console call made while this code runs (a failed send logging) is never recorded, so nothing loops.
  let inside = false;

  function flush(): void {
    timer = null;
    if (!pending.size) return;
    const t = now();
    while (minute.length && t - minute[0]! >= 60_000) minute.shift();
    const room = Math.min(BATCH_MAX, LOAD_MAX - sentTotal, MINUTE_MAX - minute.length);
    const all = [...pending.entries()];
    pending.clear();
    const events = all.slice(0, Math.max(0, room));
    if (!events.length) return;
    for (const [key] of events) {
      sentPerKey.set(key, (sentPerKey.get(key) ?? 0) + 1);
      minute.push(t);
    }
    sentTotal += events.length;
    const body = JSON.stringify({ v: 1, source: o.source, page: events[0]![1].page, app: o.app, events: events.map(([, e]) => e) });
    inside = true;
    try {
      o.send(body);
    } catch {
      // A failed send loses this batch only.
    } finally {
      inside = false;
    }
  }

  function note(kind: ErrorKind, rawMessage: string, rawStack: string | null): void {
    if (inside || sentTotal >= LOAD_MAX) return;
    inside = true;
    try {
      const message = scrubMessage(rawMessage);
      const stack = scrubStack(rawStack);
      const key = groupKey(kind, message, stack);
      if ((sentPerKey.get(key) ?? 0) >= KEY_MAX) return;
      const had = pending.get(key);
      if (had) had.repeats = Math.min(1000, had.repeats + 1);
      else pending.set(key, { kind, message, stack, page: scrubPath(o.page()), repeats: 1 });
      if (pending.size >= BATCH_MAX) flush();
      else if (timer === null) timer = setTimer(flush, FLUSH_MS);
    } catch {
      // The reporter never throws into the page.
    } finally {
      inside = false;
    }
  }

  o.scope.addEventListener("error", (e) => {
    const ev = e as { error?: unknown; message?: string; filename?: string; lineno?: number; colno?: number; target?: unknown };
    // A resource that failed to load (an image, a script) fires an error event with no message; it is not a script fault.
    if (!ev.error && !ev.message) return;
    const { message, stack } = fromThrown(ev.error, ev.message || "Script error");
    const where = stack ?? (ev.filename ? `    at ${ev.filename}:${ev.lineno ?? 0}:${ev.colno ?? 0}` : null);
    if (fromAnotherExtension(where, ev.filename)) return;
    note("error", message, where);
  });
  o.scope.addEventListener("unhandledrejection", (e) => {
    const { message, stack } = fromThrown((e as { reason?: unknown }).reason, "Unhandled rejection");
    if (fromAnotherExtension(stack)) return;
    note("rejection", message, stack);
  });
  for (const [method, kind] of [["error", "error"], ["warn", "warning"]] as const) {
    const original = o.scope.console[method].bind(o.scope.console);
    o.scope.console[method] = (...args: unknown[]) => {
      original(...args);
      if (inside) return;
      const thrown = args.find((a): a is Error => a instanceof Error);
      const stack = thrown?.stack ?? null;
      if (fromAnotherExtension(stack)) return;
      note(kind, consoleText(args), stack);
    };
  }
  // A hidden page may never come back: send now.
  o.scope.addEventListener("pagehide", () => flush());
  o.scope.addEventListener("visibilitychange", () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") flush();
  });
  return { note, flush };
}
