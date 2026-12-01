import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { reserveArgs } from "../hold-rules";
import { costMicros } from "../prices";
import { prepareRequest } from "./prepare";
import { createBatchTally } from "./usage";
import { worstCaseMicros } from "./worst-case";

/**
 * The extension's batch tail (cost/batch-tail) sends a big build's last
 * extraction calls as one batch at a time. Its hold, its reservation and
 * its metered results are all priced at batch rates, half of a direct
 * call's, end to end: the create's worst case, the hold reserve_spend gets,
 * and the tally meter_batch is called with. Synthetic bodies only.
 */

const params = (text: string, maxTokens: number) => ({
  model: "claude-sonnet-5-5",
  max_tokens: maxTokens,
  messages: [{ role: "user", content: text }],
});

const create = (requests: Array<{ custom_id: string; params: Record<string, unknown> }>) =>
  new Request("https://www.coere.ai/api/v1/anthropic/v1/messages/batches", { method: "POST", body: JSON.stringify({ requests }) });

describe("a batch create's hold", () => {
  it("is every request's worst case at batch price, half of the same calls direct", async () => {
    const requests = [
      { custom_id: "job_a", params: params("x".repeat(4_000), 16_000) },
      { custom_id: "job_b", params: params("y".repeat(9_000), 16_000) },
    ];
    const p = await prepareRequest(create(requests), { op: "batch_create" });
    assert.equal(p.ok, true);
    if (!p.ok) return;
    const direct = requests.reduce((n, r) => n + worstCaseMicros(r.params, "direct"), 0);
    assert.equal(p.requestCount, 2);
    assert.ok(Math.abs(p.worstMicros * 2 - direct) <= 2, "the worst case is half the direct one");
    const args = reserveArgs("u1", { worstMicros: p.worstMicros, expectedMicros: p.expectedMicros }, { batch: true });
    assert.equal(args.p_batch, true);
    assert.equal(args.p_amount, Math.ceil(p.worstMicros));
    assert.equal(args.p_expected, args.p_amount);
  });
});

describe("a batch's metered results", () => {
  it("are priced at batch rates, item by item, under the model that answered", () => {
    const usage = { input_tokens: 3_000, output_tokens: 1_200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
    const item = (id: string) =>
      JSON.stringify({ custom_id: id, result: { type: "succeeded", message: { model: "claude-sonnet-5-5", usage } } });
    const tally = createBatchTally();
    tally.push(new TextEncoder().encode(`${item("job_a")}\n${item("job_b")}\n`));
    const totals = tally.end().get("claude-sonnet-5-5");
    const tokens = { input: 3_000, output: 1_200, cacheRead: 0, cacheWrite: 0 };
    assert.equal(totals?.items, 2);
    assert.equal(totals?.costMicros, 2 * costMicros("claude-sonnet-5-5", tokens, "batch"));
    assert.equal(totals?.costMicros, costMicros("claude-sonnet-5-5", tokens, "direct"));
  });
});
