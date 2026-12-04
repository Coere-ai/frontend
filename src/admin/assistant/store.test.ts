import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { line, type Proposal, type StreamEvent } from "@/lib/admin/assistant/protocol";

import { Markdown } from "./markdown";
import { ask, assistantState, decide, handle, resetAssistant, setPost, type Runner } from "./store";

const deleteCard: Proposal = {
  toolUseId: "t9",
  title: "Delete the account maya",
  lines: ["Account maya.", "This cannot be undone."],
  danger: true,
  run: { kind: "delete_account", userId: "0b6f7c1e-2a3b-4c5d-8e9f-0a1b2c3d4e5f", confirm: "maya", noun: "username" },
};

/** A stand in route: each post answers the next scripted events, and the bodies are kept. */
function route(...turns: StreamEvent[][]) {
  const bodies: { messages: { role: string; content: { type: string; is_error?: boolean; content?: string; tool_use_id?: string }[] }[] }[] = [];
  setPost(async (body) => {
    bodies.push(JSON.parse(body));
    const events = turns.shift() ?? [{ type: "done", messages: [] }];
    return new Response(events.map(line).join(""), { status: 200 });
  });
  return bodies;
}

const proposalTurn: StreamEvent[] = [
  { type: "text", text: "I can do that." },
  { type: "proposal", proposals: [deleteCard], results: [], messages: [{ role: "assistant", content: [{ type: "tool_use", id: "t9", name: "delete_account", input: { account: "maya" } }] }] },
];

beforeEach(() => resetAssistant());

test("a proposed delete runs nothing until Allow, and Allow runs it once", async () => {
  const bodies = route(proposalTurn, [{ type: "text", text: "Deleted." }, { type: "done", messages: [{ role: "assistant", content: [{ type: "text", text: "Deleted." }] }] }]);
  let runs = 0;
  const runner: Runner = async () => {
    runs++;
    return { ok: true, notice: "Deleted maya's account." };
  };
  await ask("Delete maya");
  assert.equal(runs, 0, "nothing runs on the proposal");
  const card = assistantState().view.find((v) => v.kind === "proposal");
  assert.equal(card?.kind === "proposal" && card.state, "waiting");
  assert.ok(assistantState().pending);
  // The admin cannot ask something else while a card waits.
  await ask("And another thing");
  assert.equal(bodies.length, 1);

  await decide("t9", true, runner);
  await decide("t9", true, runner);
  assert.equal(runs, 1, "one Allow, one run");
  assert.equal(bodies.length, 2);
  const last = bodies[1]!.messages.at(-1)!;
  assert.equal(last.role, "user");
  assert.equal(last.content[0]!.tool_use_id, "t9");
  assert.match(String(last.content[0]!.content), /chose Allow and it is done/);
  const done = assistantState().view.find((v) => v.kind === "proposal");
  assert.equal(done?.kind === "proposal" && done.state, "done");
});

test("Deny runs nothing and tells the model it was refused", async () => {
  const bodies = route(proposalTurn);
  let runs = 0;
  await ask("Delete maya");
  await decide("t9", false, async () => {
    runs++;
    return { ok: true, notice: "" };
  });
  assert.equal(runs, 0);
  const result = bodies[1]!.messages.at(-1)!.content[0]!;
  assert.equal(result.is_error, true);
  assert.match(String(result.content), /chose Deny\. Nothing was changed/);
});

test("an invite's link shows on the card but never goes back to the model", async () => {
  const card: Proposal = { ...deleteCard, toolUseId: "t2", title: "Make an invite for Julie", danger: false, run: { kind: "create_invite", fields: { name: "Julie" } } };
  const bodies = route([{ type: "proposal", proposals: [card], results: [], messages: [{ role: "assistant", content: [{ type: "tool_use", id: "t2", name: "create_invite", input: { name: "Julie" } }] }] }]);
  await ask("Invite Julie");
  await decide("t2", true, async () => ({ ok: true, notice: "Send it to Julie. https://www.coere.ai/welcome/Ab3dEf9hIj2kLm4nOp6qRs", link: "https://www.coere.ai/welcome/Ab3dEf9hIj2kLm4nOp6qRs" }));
  const item = assistantState().view.find((v) => v.kind === "proposal");
  assert.equal(item?.kind === "proposal" && item.link, "https://www.coere.ai/welcome/Ab3dEf9hIj2kLm4nOp6qRs");
  assert.doesNotMatch(JSON.stringify(bodies[1]), /Ab3dEf9h/);
});

test("streamed text, steps and links build one answer", () => {
  assistantState().view.push({ kind: "answer", text: "", links: [], steps: [], streaming: true });
  handle({ type: "step", text: "Reading Growth figures" });
  handle({ type: "text", text: "Seven " });
  handle({ type: "text", text: "new users." });
  handle({ type: "link", href: "/admin/growth#tile-new-users", label: "New users on Growth" });
  handle({ type: "link", href: "/admin/growth#tile-new-users", label: "New users on Growth" });
  const a = assistantState().view.at(-1);
  assert.equal(a?.kind === "answer" && a.text, "Seven new users.");
  assert.equal(a?.kind === "answer" && a.links.length, 1);
});

test("Markdown draws no HTML, keeps the admin on the site and makes panel links buttons", () => {
  const html = renderToStaticMarkup(
    createElement(Markdown, {
      text: 'Hi <script>alert(1)</script> and <img src=x onerror="alert(2)">\n\n[Growth](/admin/growth#tile-new-users) [out](https://evil.example) [js](javascript:alert(3))\n\n| A | B |\n|---|---|\n| 1 | 2 |',
      onGo: () => undefined,
    }),
  );
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /href=/);
  assert.match(html, /<button[^>]*><span>Growth/);
  assert.match(html, /<table/);
  assert.doesNotMatch(html, /evil|javascript:/i);
});
