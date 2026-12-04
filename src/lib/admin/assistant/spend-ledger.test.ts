import assert from "node:assert/strict";
import { test } from "node:test";

import type Anthropic from "@anthropic-ai/sdk";

import { ASSISTANT_MODEL } from "./model";
import { createSpendLedger, RECORD_FAILED, usageRow, type SpendLedger, type UsageRow } from "./spend-ledger";

const msg = (id: string, usage: Partial<Anthropic.Beta.BetaUsage> = {}, content: unknown[] = []): Anthropic.Beta.BetaMessage =>
  ({
    id,
    type: "message",
    role: "assistant",
    model: ASSISTANT_MODEL,
    content,
    stop_reason: null,
    stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, ...usage },
  }) as unknown as Anthropic.Beta.BetaMessage;

interface World {
  written: UsageRow[];
  fail: boolean;
  tries: number;
  spent: number;
  ledger: SpendLedger;
}

function world(o: { spent?: number; ceiling?: number } = {}): World {
  const written: UsageRow[] = [];
  const w: World = {
    written,
    fail: false,
    tries: 0,
    spent: o.spent ?? 0,
    ledger: null as unknown as SpendLedger,
  };
  w.ledger = createSpendLedger({
      write: async (row) => {
        w.tries += 1;
        if (w.fail) return false;
        written.push(row);
        w.spent += row.costMicros;
        return true;
      },
      monthMicros: async () => w.spent,
      ceilingMicros: async () => o.ceiling ?? 10_000_000,
    });
  return w;
}

test("a usage row is the message's tokens and cost, tagged for the Spending page", () => {
  const row = usageRow(msg("msg_1"), 1234.4);
  assert.equal(row.requestId, "admin_assistant:msg_1");
  assert.deepEqual([row.input, row.output, row.status, row.durationMs], [1000, 200, 200, 1234]);
  assert.ok(row.costMicros > 0);
});

test("a cut off message counts at least the output that streamed", () => {
  const cut = msg("msg_2", { output_tokens: 1 }, [{ type: "text", text: "x".repeat(800) }, { type: "thinking", thinking: "y".repeat(400) }]);
  const row = usageRow(cut, 10, { status: 499 });
  assert.ok(row.output >= 300, `output ${row.output}`);
  assert.equal(row.status, 499);
});

test("when the usage row cannot be written, no next call starts until it is", async () => {
  const w = world();
  w.fail = true;
  assert.equal(await w.ledger.record(msg("msg_3"), 100), false);
  assert.equal(await w.ledger.refusal(), RECORD_FAILED, "fails closed while the row is unwritten");
  assert.equal(await w.ledger.refusal(), RECORD_FAILED);
  w.fail = false;
  assert.equal(await w.ledger.refusal(), null, "the row is written at the next check, then calls go again");
  assert.deepEqual(w.written.map((r) => r.requestId), ["admin_assistant:msg_3"], "written once");
  assert.equal(await w.ledger.refusal(), null);
  assert.equal(w.written.length, 1);
});

test("an unwritten row counts against the ceiling in memory too", async () => {
  const w = world({ spent: 0, ceiling: 1 });
  w.fail = true;
  await w.ledger.record(msg("msg_4"), 100);
  assert.ok(w.ledger.unrecordedMicros() > 0);
  w.fail = false;
  assert.match((await w.ledger.refusal()) ?? "", /ceiling/, "written, it now counts in the month and the ceiling holds");
});

test("the ceiling holds as before", async () => {
  const w = world({ spent: 10_000_000, ceiling: 10_000_000 });
  assert.match((await w.ledger.refusal()) ?? "", /used this month's AI ceiling of \$10\.00/);
  assert.equal(await world({ spent: 9_999_999 }).ledger.refusal(), null);
});
