import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { jevAnswerHeaders, jevModel, jevUsage } from "./jev-rules";

describe("jev rules", () => {
  it("allows the two Jev models only", () => {
    assert.equal(jevModel({ model: "jev-1.14.0" }), "jev-1.14.0");
    assert.equal(jevModel({ model: "jev-1.13.0" }), "jev-1.13.0");
    assert.equal(jevModel({ model: "jev-2" }), null);
    assert.equal(jevModel({}), null);
  });

  it("reads input tokens and the answering model", () => {
    assert.deepEqual(jevUsage({ model: "jev-1.13.0", usage: { input_tokens: 812, output_tokens: 3 } }, "jev-1.14.0"), { model: "jev-1.13.0", input: 812 });
    assert.deepEqual(jevUsage({}, "jev-1.14.0"), { model: "jev-1.14.0", input: 0 });
  });

  it("keeps only the headers Jev's client reads", () => {
    const out = jevAnswerHeaders(new Headers({ "content-type": "application/json", "retry-after-ms": "200", "x-key-id": "k" }));
    assert.equal(out.get("retry-after-ms"), "200");
    assert.equal(out.get("x-key-id"), null);
    assert.equal(out.get("cache-control"), "no-store");
  });
});

describe("a Jev call's worst case", () => {
  it("prices every byte as a token, with a margin, at the model's input price", async () => {
    const { jevWorstMicros, JEV_TOKEN_MARGIN, JEV_BODY_CAP } = await import("./jev-rules");
    const { costMicros } = await import("./prices");
    const tokens = { input: 1000 + JEV_TOKEN_MARGIN, output: 0, cacheRead: 0, cacheWrite: 0 };
    assert.equal(jevWorstMicros("jev-1.14.0", 1000), Math.ceil(costMicros("jev-1.14.0", tokens, "direct")));
    // A whole 256 KiB body is held at about a cent.
    const full = jevWorstMicros("jev-1.14.0", JEV_BODY_CAP);
    assert.ok(full > 10_000 && full < 20_000, String(full));
    assert.ok(jevWorstMicros("jev-1.14.0", 0) > 0);
  });
});

describe("what goes on to Jev", () => {
  it("is the body Coere checked, written out again, never the caller's bytes", async () => {
    const { jevForwardBody, jevModel } = await import("./jev-rules");
    // A name given twice: JSON.parse keeps the last, another parser may keep the first.
    const raw = '{"model":"jev-9-expensive","model":"jev-1.14.0","items":[{"text":"hi"}]}';
    const value: unknown = JSON.parse(raw);
    assert.equal(jevModel(value), "jev-1.14.0");
    const sent = new TextDecoder().decode(jevForwardBody(value));
    assert.equal(sent, '{"model":"jev-1.14.0","items":[{"text":"hi"}]}');
    assert.ok(!sent.includes("jev-9-expensive"));
  });

  it("is what the Jev route sends and holds for", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const route = readFileSync(join(process.cwd(), "src/app/api/v1/jev/v1/systemone/route.ts"), "utf8");
    assert.ok(!route.includes("body.bytes"), "the route never forwards or prices the raw bytes");
    assert.ok(route.includes("jevForwardBody("));
  });
});
