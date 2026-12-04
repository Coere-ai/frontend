"use client";

import { useSyncExternalStore } from "react";

import { decisionResult, splitLines, type AssistantMessage, type Proposal, type StreamEvent, type ToolResult } from "@/lib/admin/assistant/protocol";
import { redactText } from "@/lib/admin/assistant/redact";

/**
 * The assistant sidebar's state, kept in memory for the page session: open
 * or closed, the conversation as the API's messages (so thinking blocks go
 * back unchanged), and what the sidebar shows. It survives moving between
 * admin pages, since the module outlives each page's frame, and is gone on
 * reload. Nothing is kept in the browser's storage or on the server.
 */

export type ProposalState = "waiting" | "running" | "done" | "failed" | "denied";

export type ViewItem =
  | { kind: "user"; text: string }
  | { kind: "answer"; text: string; links: { href: string; label: string }[]; steps: string[]; streaming: boolean }
  | { kind: "proposal"; proposal: Proposal; state: ProposalState; notice?: string; link?: string }
  | { kind: "error"; text: string };

interface Pending {
  results: ToolResult[];
  waiting: Set<string>;
  decided: ToolResult[];
}

interface State {
  open: boolean;
  busy: boolean;
  history: AssistantMessage[];
  view: ViewItem[];
  pending: Pending | null;
}

let state: State = { open: false, busy: false, history: [], view: [], pending: null };
const listeners = new Set<() => void>();

function set(next: Partial<State>): void {
  state = { ...state, ...next };
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useAssistant(): State {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}

export const assistantOpen = (): boolean => state.open;
export const setAssistantOpen = (open: boolean): void => set({ open });
export const toggleAssistant = (): void => set({ open: !state.open });

export function clearChat(): void {
  if (state.busy) return;
  set({ history: [], view: [], pending: null });
}

/** The sidebar's own fetch, swapped by the tests. */
export type Post = (body: string, signal: AbortSignal) => Promise<Response>;
const defaultPost: Post = (body, signal) => fetch("/api/admin/assistant", { method: "POST", headers: { "content-type": "application/json" }, body, credentials: "same-origin", cache: "no-store", signal });
let post: Post = defaultPost;
export const setPost = (p: Post | null): void => {
  post = p ?? defaultPost;
};

let abort: AbortController | null = null;

function updateLastAnswer(change: (a: Extract<ViewItem, { kind: "answer" }>) => Extract<ViewItem, { kind: "answer" }>): void {
  const view = state.view.slice();
  for (let i = view.length - 1; i >= 0; i--) {
    const item = view[i]!;
    if (item.kind === "answer") {
      view[i] = change(item);
      break;
    }
    if (item.kind === "user") break;
  }
  set({ view });
}

/** Sends the conversation as it stands and reads the streamed turn. */
async function runTurn(): Promise<void> {
  abort = new AbortController();
  set({ busy: true, view: [...state.view, { kind: "answer", text: "", links: [], steps: [], streaming: true }] });
  let res: Response;
  try {
    res = await post(JSON.stringify({ messages: state.history }), abort.signal);
  } catch {
    finish("That did not reach the server. Check the connection and try again.");
    return;
  }
  if (res.status === 404) return finish("Not found. If the session ended, reload the page to sign in again.");
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    return finish(typeof body?.error === "string" ? body.error : `The server answered ${res.status}. Try again in a minute.`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let ended = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, rest } = splitLines(buffer);
      buffer = rest;
      for (const e of events) ended = handle(e) || ended;
    }
    for (const e of splitLines(`${buffer}\n`).events) ended = handle(e) || ended;
  } catch {
    if (!ended) return finish(abort?.signal.aborted ? "Stopped." : "The answer was cut off. Try again.");
  }
  if (!ended) finish("The answer was cut off. Try again.");
}

function finish(error?: string): void {
  updateLastAnswer((a) => ({ ...a, streaming: false }));
  const view = state.view.filter((v) => !(v.kind === "answer" && !v.text && !v.links.length && !v.steps.length && !v.streaming));
  set({ busy: false, view: error ? [...view, { kind: "error", text: error }] : view });
  abort = null;
}

/** Applies one event. True when the turn has ended (done or proposal). */
export function handle(e: StreamEvent): boolean {
  switch (e.type) {
    case "text":
      updateLastAnswer((a) => ({ ...a, text: a.text + e.text }));
      return false;
    case "step":
      updateLastAnswer((a) => ({ ...a, steps: [...a.steps, e.text] }));
      return false;
    case "link":
      updateLastAnswer((a) => (a.links.some((l) => l.href === e.href) ? a : { ...a, links: [...a.links, { href: e.href, label: e.label }] }));
      return false;
    case "error":
      set({ view: [...state.view, { kind: "error", text: e.error }] });
      return false;
    case "done":
      set({ history: [...state.history, ...e.messages] });
      finish();
      return true;
    case "proposal": {
      set({
        history: [...state.history, ...e.messages],
        pending: { results: e.results, waiting: new Set(e.proposals.map((p) => p.toolUseId)), decided: [] },
      });
      finish();
      set({ view: [...state.view, ...e.proposals.map((proposal): ViewItem => ({ kind: "proposal", proposal, state: "waiting" }))] });
      return true;
    }
  }
}

export async function ask(question: string): Promise<void> {
  const text = question.trim();
  if (!text || state.busy || state.pending) return;
  set({ history: [...state.history, { role: "user", content: [{ type: "text", text }] }], view: [...state.view, { kind: "user", text }] });
  await runTurn();
}

export function stop(): void {
  abort?.abort();
}

function setProposal(toolUseId: string, change: Partial<Extract<ViewItem, { kind: "proposal" }>>): void {
  set({ view: state.view.map((v) => (v.kind === "proposal" && v.proposal.toolUseId === toolUseId ? { ...v, ...change } : v)) });
}

export type Runner = (p: Proposal) => Promise<{ ok: boolean; notice: string; link?: string }>;

/**
 * The admin's choice on one card. Allow runs the panel's own server action
 * through `run`; Deny runs nothing. Once every card of the turn is chosen,
 * the results go back to the model together and the turn goes on.
 */
export async function decide(toolUseId: string, allowed: boolean, run: Runner): Promise<void> {
  const p = state.pending;
  const item = state.view.find((v): v is Extract<ViewItem, { kind: "proposal" }> => v.kind === "proposal" && v.proposal.toolUseId === toolUseId);
  if (!p || !item || !p.waiting.has(toolUseId) || item.state !== "waiting") return;
  let result: ToolResult;
  if (!allowed) {
    setProposal(toolUseId, { state: "denied" });
    result = decisionResult(toolUseId, { allowed: false });
  } else {
    setProposal(toolUseId, { state: "running" });
    const out = await run(item.proposal);
    setProposal(toolUseId, { state: out.ok ? "done" : "failed", notice: out.notice, link: out.link });
    // The model reads the notice without any link or code in it.
    result = decisionResult(toolUseId, { allowed: true, ok: out.ok, notice: redactText(out.notice, { maxString: 300 }) });
  }
  const waiting = new Set(p.waiting);
  waiting.delete(toolUseId);
  const decided = [...p.decided, result];
  if (waiting.size) {
    set({ pending: { ...p, waiting, decided } });
    return;
  }
  set({ pending: null, history: [...state.history, { role: "user", content: [...p.results, ...decided] }] });
  await runTurn();
}

/** For the tests: start from nothing. */
export function resetAssistant(): void {
  state = { open: false, busy: false, history: [], view: [], pending: null };
  for (const l of listeners) l();
}

export const assistantState = (): State => state;
