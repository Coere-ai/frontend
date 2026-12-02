import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { costMicros } from "../prices";
import { batchWorstCaseMicros, expectedCaseMicros, HOLD_OUTPUT_TOKENS, INPUT_MARGIN_TOKENS, worstCaseMicros } from "./worst-case";

const message = (text: string, maxTokens?: number) => ({
  model: "claude-sonnet-5-5",
  ...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
  messages: [{ role: "user", content: text }],
});

describe("worstCaseMicros", () => {
  it("prices max_tokens as output and a token a byte, with a margin, as cache writes", () => {
    const params = message("x".repeat(10_000), 16_000);
    const bytes = JSON.stringify(params).length;
    const expected = costMicros("claude-sonnet-5-5", { input: 0, output: 16_000, cacheRead: 0, cacheWrite: bytes + INPUT_MARGIN_TOKENS }, "direct");
    assert.equal(worstCaseMicros(params, "direct"), expected);
    // 16,000 output tokens at $10 a million is $0.16 on its own.
    assert.ok(worstCaseMicros(params, "direct") > 160_000);
  });

  it("takes the proxy's cap when max_tokens is missing, and halves a batch", () => {
    assert.ok(worstCaseMicros(message("hi"), "direct") >= 64_000 * 10);
    assert.equal(worstCaseMicros(message("hi", 1000), "batch") * 2 - worstCaseMicros(message("hi", 1000), "direct") <= 1, true);
  });

  it("stays above what the request can really cost", () => {
    // A real prompt of 4 bytes a token, fully written to cache, with every output token used.
    const text = "word ".repeat(40_000);
    const real = costMicros("claude-opus-5-5", { input: 0, output: 16_000, cacheRead: 0, cacheWrite: text.length / 4 }, "direct");
    assert.ok(worstCaseMicros({ ...message(text, 16_000), model: "claude-opus-5-5" }, "direct") > real);
  });
});

describe("input that tokenizes densely", () => {
  // No token is shorter than a byte, but rare characters and random punctuation can come to one token a
  // byte, and the free count_tokens call lets anyone find such text first. At two bytes a token a Haiku
  // prompt of about 199 kB was held under the long prompt tier and settled above it, at ten times its hold.
  const dense = (bytes: number) => Array.from({ length: bytes }, (_, i) => "!#%&()*+,-./:;<=>?@[]^_`{|}~"[i % 27]).join("");

  it("holds a Haiku prompt that could pass 100K tokens at the long prompt tier", () => {
    const params = { model: "claude-haiku-5-5", max_tokens: 1, messages: [{ role: "user", content: [{ type: "text", text: dense(199_000), cache_control: { type: "ephemeral" } }] }] };
    const bytes = new TextEncoder().encode(JSON.stringify(params)).byteLength;
    const real = costMicros("claude-haiku-5-5", { input: 0, output: 1, cacheRead: 0, cacheWrite: bytes }, "direct");
    assert.ok(real > 100_000, "the real cost is priced above 100K tokens");
    assert.ok(worstCaseMicros(params, "direct") >= real, `${worstCaseMicros(params, "direct")} < ${real}`);
  });

  it("holds multi byte text at a token a byte too", () => {
    const params = { model: "claude-opus-5-5", max_tokens: 1, messages: [{ role: "user", content: "\u00e9\u4e2d\u{1F600}".repeat(5_000) }] };
    const bytes = new TextEncoder().encode(JSON.stringify(params)).byteLength;
    assert.ok(worstCaseMicros(params, "direct") >= costMicros("claude-opus-5-5", { input: 0, output: 1, cacheRead: 0, cacheWrite: bytes }, "direct"));
  });

  it("leaves room for the tokens Anthropic adds that are not in the request, such as the tool use prompt", () => {
    const params = { model: "claude-sonnet-5-5", max_tokens: 1, tools: [{ name: "a", input_schema: { type: "object" } }], messages: [{ role: "user", content: "hi" }] };
    const bytes = JSON.stringify(params).length;
    assert.ok(INPUT_MARGIN_TOKENS >= 1_000);
    assert.ok(worstCaseMicros(params, "direct") >= costMicros("claude-sonnet-5-5", { input: 0, output: 1, cacheRead: 0, cacheWrite: bytes + 1_000 }, "direct"));
  });
});

describe("a refusal fallback's worst case", () => {
  it("holds a second run on the dearest model, since the declined run is billed too", () => {
    const plain = { ...message("x".repeat(4_000), 8_000), model: "claude-sonnet-5-5" };
    const withFallback = { ...plain, fallbacks: "default" };
    const bytes = JSON.stringify(withFallback).length;
    const tokens = { input: 0, output: 8_000, cacheRead: 0, cacheWrite: bytes + INPUT_MARGIN_TOKENS };
    const both = costMicros("claude-sonnet-5-5", tokens, "direct") + costMicros("claude-opus-5-5", tokens, "direct");
    assert.equal(worstCaseMicros(withFallback, "direct"), both);
    assert.ok(worstCaseMicros(withFallback, "direct") > worstCaseMicros(plain, "direct") * 2);
  });

  it("keeps the expected cost at or under the worst case", () => {
    const withFallback = { ...message("hello", 8_000), fallbacks: "default" };
    assert.ok(expectedCaseMicros(withFallback, "direct") <= worstCaseMicros(withFallback, "direct"));
  });
});

describe("a picture's worst case", () => {
  const picture = { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } };
  const withPictures = (...content: object[]) => ({ model: "claude-opus-5-5", max_tokens: 1, messages: [{ role: "user", content }] });

  it("counts a full size picture however small its file is", () => {
    // A plain picture of 2576 px a side is a few hundred bytes of PNG and still 4,784 tokens.
    const full = costMicros("claude-opus-5-5", { input: 4_784, output: 1, cacheRead: 0, cacheWrite: 0 }, "direct");
    assert.ok(worstCaseMicros(withPictures(picture), "direct") >= full);
    assert.ok(worstCaseMicros(withPictures(picture, picture, picture), "direct") >= 3 * full);
  });

  it("counts a picture inside a tool result and inside a document", () => {
    const full = costMicros("claude-opus-5-5", { input: 4_784, output: 1, cacheRead: 0, cacheWrite: 0 }, "direct");
    assert.ok(worstCaseMicros(withPictures({ type: "tool_result", tool_use_id: "a", content: [picture] }), "direct") >= full);
    assert.ok(worstCaseMicros(withPictures({ type: "document", source: { type: "content", content: [picture] } }), "direct") >= full);
  });
});

describe("batchWorstCaseMicros", () => {
  it("adds every entry at batch price", () => {
    const entry = { custom_id: "a", params: message("hello", 16_000) };
    assert.equal(batchWorstCaseMicros({ requests: [entry, entry] }), 2 * worstCaseMicros(entry.params, "batch"));
    assert.equal(batchWorstCaseMicros({}), 0);
  });

  it("never lets one entry lower another's share", () => {
    const real = { custom_id: "a", params: message("hello", 16_000) };
    const negative = { custom_id: "b", params: message("hello", -1_000_000_000_000) };
    assert.ok(worstCaseMicros(negative.params, "batch") >= 0);
    assert.ok(batchWorstCaseMicros({ requests: [real, negative] }) >= worstCaseMicros(real.params, "batch"));
  });
});

describe("expectedCaseMicros", () => {
  it("prices three bytes a token as cache writes and at most 2,000 output tokens", () => {
    assert.equal(HOLD_OUTPUT_TOKENS, 2_000);
    const params = message("x".repeat(30_000), 16_000);
    const bytes = JSON.stringify(params).length;
    const expected = costMicros("claude-sonnet-5-5", { input: 0, output: 2_000, cacheRead: 0, cacheWrite: Math.ceil(bytes / 3) }, "direct");
    assert.equal(expectedCaseMicros(params, "direct"), expected);
  });

  it("takes max_tokens when it is below 2,000, and the cap's 2,000 when it is missing", () => {
    const small = message("hi", 500);
    const bytes = JSON.stringify(small).length;
    assert.equal(expectedCaseMicros(small, "direct"), costMicros("claude-sonnet-5-5", { input: 0, output: 500, cacheRead: 0, cacheWrite: Math.ceil(bytes / 3) }, "direct"));
    const none = message("hi");
    const noneBytes = JSON.stringify(none).length;
    assert.equal(expectedCaseMicros(none, "direct"), costMicros("claude-sonnet-5-5", { input: 0, output: 2_000, cacheRead: 0, cacheWrite: Math.ceil(noneBytes / 3) }, "direct"));
  });

  it("is never above the worst case, and halves for a batch", () => {
    for (const [text, max] of [["hi", 1], ["hi", 16_000], ["word ".repeat(20_000), 8_192], ["", 64_000]] as const) {
      const params = message(text, max);
      assert.ok(expectedCaseMicros(params, "direct") <= worstCaseMicros(params, "direct"), `${text.length} ${max}`);
      assert.ok(Math.abs(expectedCaseMicros(params, "batch") * 2 - expectedCaseMicros(params, "direct")) <= 1);
    }
  });

  it("holds a typical Sonnet extraction at about a quarter of its worst case", () => {
    // About 20k tokens of prompt (80 kB of JSON) asking for 16,000 tokens at most.
    const params = message("word ".repeat(16_000), 16_000);
    const worst = worstCaseMicros(params, "direct");
    const expected = expectedCaseMicros(params, "direct");
    assert.ok(worst > 350_000 && worst < 370_000, String(worst));
    assert.ok(expected > 80_000 && expected < 95_000, String(expected));
    // By expected cost alone the $10 first build allowance weighs more than 100 of them at once. The
    // monthly ceiling on their worst cases is what binds, at 27 (hold-rules.test.ts).
    assert.ok(Math.floor(10_000_000 / expected) >= 100);
  });

  it("still counts a full size picture", () => {
    const picture = { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } };
    const params = { model: "claude-opus-5-5", max_tokens: 1, messages: [{ role: "user", content: [picture] }] };
    const full = costMicros("claude-opus-5-5", { input: 4_784, output: 1, cacheRead: 0, cacheWrite: 0 }, "direct");
    assert.ok(expectedCaseMicros(params, "direct") >= full);
  });
});
