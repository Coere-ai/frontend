import assert from "node:assert/strict";
import { test } from "node:test";

import type Anthropic from "@anthropic-ai/sdk";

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

/** A stand in client that answers the scripted messages in turn and keeps every request. */
function scripted(replies: Anthropic.Beta.BetaMessage[]): TurnClient & { requests: StreamParams[] } {
  const requests: StreamParams[] = [];
  return {
    requests,
    stream(params) {
      requests.push(structuredClone(params));
      const reply = replies.shift();
      if (!reply) throw new Error("no more replies");
      let onText: ((d: string) => void) | null = null;
      return {
        on(_e: "text", l: (d: string) => void) {
          onText = l;
          return this;
        },
        async finalMessage() {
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
  return { recorded, refusal: async () => null, record: async (m: Anthropic.Beta.BetaMessage) => void recorded.push(m.id) };
};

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
