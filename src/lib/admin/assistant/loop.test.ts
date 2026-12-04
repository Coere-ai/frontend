import assert from "node:assert/strict";
import { test } from "node:test";

import Anthropic from "@anthropic-ai/sdk";

import { standIns } from "./fixtures";
import { roundParams, runTurn, type StreamParams, type TurnClient } from "./loop";
import { checkMessages, decisionsIn } from "./messages";
import { ASSISTANT_MODEL } from "./model";
import { decisionResult, splitLines, type AssistantMessage, type StreamEvent } from "./protocol";
import { isActTool } from "./tools";

type Block = Anthropic.Beta.BetaContentBlock;

const message = (content: Block[], stop: Anthropic.Beta.BetaMessage["stop_reason"]): Anthropic.Beta.BetaMessage =>
  ({
    id: `msg_${Math.random().toString(36).slice(2)}`,
    type: "message",
    role: "assistant",
    model: ASSISTANT_MODEL,
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  }) as unknown as Anthropic.Beta.BetaMessage;

const text = (t: string) => ({ type: "text", text: t, citations: null }) as unknown as Block;
const use = (id: string, name: string, input: unknown) => ({ type: "tool_use", id, name, input }) as unknown as Block;

/** A reply that streams part of a message (message_start and some text), then fails with `error`. */
interface Broken {
  partial: Anthropic.Beta.BetaMessage;
  error: Error;
  /** Aborts the turn's signal before it fails, as the admin closing the tab does. */
  abort?: AbortController;
}

/** A stand in client that answers the scripted messages in turn and keeps every request. */
function scripted(replies: (Anthropic.Beta.BetaMessage | Broken)[]): TurnClient & { requests: StreamParams[] } {
  const requests: StreamParams[] = [];
  return {
    requests,
    stream(params) {
      requests.push(structuredClone(params));
      const reply = replies.shift();
      if (!reply) throw new Error("no more replies");
      let onText: ((d: string) => void) | null = null;
      let onEvent: ((e: unknown, snapshot: Anthropic.Beta.BetaMessage) => void) | null = null;
      return {
        on(e: "text" | "streamEvent", l: never) {
          if (e === "text") onText = l;
          else onEvent = l;
          return this;
        },
        async finalMessage() {
          if ("error" in reply) {
            onEvent?.({ type: "message_start", message: reply.partial }, reply.partial);
            for (const b of reply.partial.content) if (b.type === "text") onText?.(b.text);
            reply.abort?.abort();
            throw reply.error;
          }
          onEvent?.({ type: "message_start", message: reply }, reply);
          for (const b of reply.content) if (b.type === "text") onText?.(b.text);
          return reply;
        },
      };
    },
  };
}

const ask = (q: string): AssistantMessage[] => [{ role: "user", content: [{ type: "text", text: q }] }];

function collect() {
  const events: StreamEvent[] = [];
  return { events, emit: (e: StreamEvent) => events.push(e) };
}

const freeSpend = () => {
  const recorded: string[] = [];
  const rows: { id: string; output: number; input: number; status: number }[] = [];
  return {
    recorded,
    rows,
    refusal: async () => null,
    record: async (m: Anthropic.Beta.BetaMessage, _ms: number, o: { status?: number } = {}) => {
      recorded.push(m.id);
      rows.push({ id: m.id, output: m.usage.output_tokens, input: m.usage.input_tokens, status: o.status ?? 200 });
    },
  };
};

/** A message cut off after message_start: the input and cache counts are known, output_tokens is message_start's 1. */
const partialOf = (text: string): Anthropic.Beta.BetaMessage =>
  ({ ...message([{ type: "text", text, citations: null } as unknown as Block], null), usage: { input_tokens: 4000, output_tokens: 1, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 } }) as Anthropic.Beta.BetaMessage;

test("each round asks Sonnet with adaptive thinking, the cached prompt and the tools, and a refusal fallback", () => {
  const p = roundParams(ask("hi"));
  assert.equal(p.model, "claude-sonnet-5-5");
  assert.deepEqual(p.thinking, { type: "adaptive" });
  assert.deepEqual(p.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(p.fallbacks, "default");
  const system = p.system as { cache_control?: unknown }[];
  assert.deepEqual(system[0]!.cache_control, { type: "ephemeral" });
  assert.deepEqual(roundParams(ask("a")).system, roundParams(ask("b")).system, "same prompt bytes every time");
});

test("a read tool runs on the server, its link streams, and the answer follows", async () => {
  const client = scripted([message([text("Looking."), use("t1", "open", { target: "growth.tile-new-users" })], "tool_use"), message([text("New users is on [Growth](/admin/growth#tile-new-users).")], "end_turn")]);
  const spend = freeSpend();
  const { events, emit } = collect();
  await runTurn({ client, deps: standIns(), spend, messages: ask("Where is new users?"), emit });
  assert.deepEqual(
    events.filter((e) => e.type === "link"),
    [{ type: "link", href: "/admin/growth#tile-new-users", label: "New users on Growth" }],
  );
  const done = events.at(-1);
  assert.equal(done?.type, "done");
  const added = done?.type === "done" ? done.messages : [];
  assert.deepEqual(
    added.map((m) => m.role),
    ["assistant", "user", "assistant"],
  );
  // The second request carried the first answer back unchanged, then the tool result.
  assert.equal(client.requests.length, 2);
  assert.equal(client.requests[1]!.messages.length, 3);
  assert.equal(spend.recorded.length, 2);
  assert.ok(events.some((e) => e.type === "text" && e.text.includes("Growth")));
});

test("a proposed delete stops the turn with a card; nothing else is called", async () => {
  const client = scripted([message([use("t9", "delete_account", { account: "maya" }), use("t10", "search_admin", { query: "users" })], "tool_use")]);
  const { events, emit } = collect();
  await runTurn({ client, deps: standIns(), spend: freeSpend(), messages: ask("Delete maya"), emit });
  assert.equal(client.requests.length, 1, "no second call before the admin decides");
  const p = events.find((e) => e.type === "proposal");
  assert.ok(p && p.type === "proposal");
  assert.equal(p.proposals.length, 1);
  assert.equal(p.proposals[0]!.toolUseId, "t9");
  assert.equal(p.proposals[0]!.run.kind, "delete_account");
  // The read in the same round is answered now and travels with the card.
  assert.deepEqual(
    p.results.map((r) => r.tool_use_id),
    ["t10"],
  );
  assert.equal(events.some((e) => e.type === "done"), false);
});

test("Deny and Allow read back as tool results the model understands", () => {
  const denied = decisionResult("t9", { allowed: false });
  assert.equal(denied.is_error, true);
  assert.match(String(denied.content), /chose Deny\. Nothing was changed/);
  const allowed = decisionResult("t9", { allowed: true, ok: true, notice: "Deleted." });
  assert.equal(allowed.is_error, undefined);
  assert.match(String(allowed.content), /^The admin chose Allow and it is done: Deleted\./);
  const refused = decisionResult("t9", { allowed: true, ok: false, notice: "Signed out." });
  assert.equal(refused.is_error, true);
});

test("the spending ceiling stops the turn before any call", async () => {
  const client = scripted([]);
  const { events, emit } = collect();
  await runTurn({ client, deps: standIns(), spend: { refusal: async () => "The assistant has used this month's AI ceiling of $10.00.", record: async () => undefined }, messages: ask("hi"), emit });
  assert.equal(client.requests.length, 0);
  assert.deepEqual(events[0], { type: "error", error: "The assistant has used this month's AI ceiling of $10.00." });
});

test("an aborted round still records what the stream reported", async () => {
  const abort = new AbortController();
  const partial = partialOf("x".repeat(400));
  const err = Object.assign(new Error("Request was aborted."), { name: "AbortError" });
  const spend = freeSpend();
  const { emit } = collect();
  await runTurn({ client: scripted([{ partial, error: err, abort }]), deps: standIns(), spend, messages: ask("hi"), emit, signal: abort.signal });
  assert.equal(spend.rows.length, 1, "the aborted round is counted");
  assert.equal(spend.rows[0]!.id, partial.id);
  assert.equal(spend.rows[0]!.input, 4000, "the input message_start reported");
  assert.equal(spend.rows[0]!.output, 1, "handed over as streamed; the ledger counts the output that streamed (spend-ledger.test.ts)");
  assert.equal(spend.rows[0]!.status, 499);
});

test("a round that fails with an API error still records what the stream reported", async () => {
  const partial = partialOf("Half an answer");
  const err = new Anthropic.InternalServerError(500, { type: "error", error: { type: "api_error", message: "x" } }, "x", new Headers());
  const spend = freeSpend();
  const { events, emit } = collect();
  await runTurn({ client: scripted([{ partial, error: err }]), deps: standIns(), spend, messages: ask("hi"), emit });
  assert.deepEqual(spend.rows.map((r) => [r.id, r.status]), [[partial.id, 500]]);
  assert.ok(events.some((e) => e.type === "error"));
});

test("a dropped connection is tried again, and both calls are counted", async () => {
  const partial = partialOf("Hel");
  const spend = freeSpend();
  const { emit } = collect();
  await runTurn({ client: scripted([{ partial, error: new Error("socket hang up") }, message([text("Hello.")], "end_turn")]), deps: standIns(), spend, messages: ask("hi"), emit });
  assert.equal(spend.rows.length, 2);
  assert.equal(spend.rows[0]!.id, partial.id);
});

test("a round that failed before anything streamed records nothing", async () => {
  const spend = freeSpend();
  const { emit } = collect();
  const client: TurnClient = {
    stream() {
      return {
        on() {
          return this;
        },
        async finalMessage(): Promise<Anthropic.Beta.BetaMessage> {
          throw new Anthropic.RateLimitError(429, { type: "error", error: { type: "rate_limit_error", message: "x" } }, "x", new Headers());
        },
      };
    },
  };
  await runTurn({ client, deps: standIns(), spend, messages: ask("hi"), emit });
  assert.equal(spend.rows.length, 0);
});

test("a refusal or a cut off answer ends the turn plainly, and no tool of that round runs", async () => {
  const deps = standIns();
  const { events, emit } = collect();
  await runTurn({ client: scripted([message([use("t1", "read_figures", { source: "growth" })], "max_tokens")]), deps, spend: freeSpend(), messages: ask("hi"), emit });
  assert.deepEqual(deps.calls, []);
  assert.ok(events.some((e) => e.type === "error" && /cut off/.test(e.error)));
  const r = collect();
  await runTurn({ client: scripted([message([], "refusal")]), deps, spend: freeSpend(), messages: ask("hi"), emit: r.emit });
  assert.ok(r.events.some((e) => e.type === "error" && /would not answer/.test(e.error)));
});

test("the posted conversation is checked before it goes anywhere", () => {
  assert.equal(checkMessages({ messages: ask("hi") }).ok, true);
  assert.equal(checkMessages({}).ok, false);
  assert.equal(checkMessages({ messages: [] }).ok, false);
  assert.equal(checkMessages({ messages: [{ role: "assistant", content: [{ type: "text", text: "x" }] }] }).ok, false);
  assert.equal(checkMessages({ messages: [{ role: "system", content: [{ type: "text", text: "x" }] }] }).ok, false);
  assert.equal(checkMessages({ messages: [{ role: "user", content: [{ type: "image", source: {} }] }] }).ok, false);
  assert.equal(checkMessages({ messages: [{ role: "user", content: [{ type: "text", text: "x".repeat(5000) }] }] }).ok, false);
  assert.equal(checkMessages({ messages: [...ask("a"), { role: "assistant", content: [{ type: "text", text: "b" }] }] }).ok, false, "must end with the admin");
});

test("the server log names the tool and the choice, nothing more", () => {
  const history: AssistantMessage[] = [
    ...ask("Delete maya"),
    { role: "assistant", content: [{ type: "tool_use", id: "t9", name: "delete_account", input: { account: "maya" } }] },
    { role: "user", content: [decisionResult("t9", { allowed: false })] },
  ];
  assert.deepEqual(decisionsIn(history, isActTool), [{ tool: "delete_account", allowed: false }]);
});

test("the stream's lines split across chunks", () => {
  const a = splitLines('{"type":"text","text":"He');
  assert.deepEqual(a.events, []);
  const b = splitLines(`${a.rest}llo"}\n{"type":"step","text":"x"}\n`);
  assert.deepEqual(b.events, [
    { type: "text", text: "Hello" },
    { type: "step", text: "x" },
  ]);
});
