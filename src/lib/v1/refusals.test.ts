import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { anthropicFor, jevFor, problemFor } from "./refusals";

describe("refusals", () => {
  it("are problem details on most routes", async () => {
    const res = problemFor("rate_limited", 20);
    assert.equal(res.status, 429);
    assert.equal(res.headers.get("retry-after"), "20");
    assert.equal(((await res.json()) as { code: string }).code, "rate_limited");
    assert.equal(problemFor("signed_out", 20).headers.get("retry-after"), null);
    assert.equal(problemFor("unavailable").status, 503);
  });

  it("are a usage_limit 429 for either spent limit, titled by the limit", async () => {
    const month = problemFor("usage_limit", 100);
    assert.equal(month.status, 429);
    assert.equal(month.headers.get("retry-after"), "100");
    assert.deepEqual(await month.json(), {
      type: "https://www.coere.ai/docs/errors#usage_limit", title: "Monthly limit reached", status: 429, code: "usage_limit",
    });
    const life = (await problemFor("usage_limit", 3600, "lifetime").json()) as { title: string; code: string };
    assert.deepEqual([life.title, life.code], ["Lifetime limit reached", "usage_limit"]);
    assert.equal((await jevFor("usage_limit", 3600).json() as { error: string }).error, "usage_limit");
  });

  it("title a spent day as the daily limit, and a spent first build as the monthly one", async () => {
    const day = problemFor("usage_limit", 7200, "daily");
    assert.equal(day.status, 429);
    assert.equal(day.headers.get("retry-after"), "7200");
    assert.deepEqual(await day.json(), {
      type: "https://www.coere.ai/docs/errors#usage_limit", title: "Daily limit reached", status: 429, code: "usage_limit",
    });
    assert.equal(((await problemFor("usage_limit", 3600, "first_build").json()) as { title: string }).title, "Monthly limit reached");
    const jev = jevFor("usage_limit", 7200);
    assert.deepEqual([jev.status, jev.headers.get("retry-after")], [429, "7200"]);
  });

  it("are Anthropic's shape on the proxy", async () => {
    const res = anthropicFor("usage_limit", 3600, "lifetime");
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: { type: string; message: string } };
    assert.equal(body.error.type, "invalid_request_error");
    assert.ok(body.error.message.startsWith("You have reached your specified lifetime"));
    const month = (await anthropicFor("usage_limit").json()) as { error: { message: string } };
    assert.ok(month.error.message.startsWith("You have reached your specified monthly"));
    for (const [limit, word] of [["daily", "daily"], ["first_build", "monthly"]] as const) {
      const res = anthropicFor("usage_limit", 7200, limit);
      assert.equal(res.status, 400);
      assert.deepEqual(await res.json(), {
        type: "error",
        error: { type: "invalid_request_error", message: `You have reached your specified ${word} usage limit on coere.ai.` },
      });
    }
    assert.equal(anthropicFor("rate_limited", 5).headers.get("retry-after"), "5");
    assert.equal(anthropicFor("suspended").status, 403);
  });

  it("are a plain error body on Jev", async () => {
    const res = jevFor("suspended");
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: "account_suspended" });
    assert.equal(jevFor("signed_out").status, 401);
    assert.equal(jevFor("rate_limited", 9).headers.get("retry-after"), "9");
  });
});

describe("the x-coere-limit marker on refusals", () => {
  it("names the per minute lane on the proxy's and Jev's rate limits", () => {
    const proxy = anthropicFor("rate_limited", 12);
    assert.deepEqual([proxy.status, proxy.headers.get("x-coere-limit"), proxy.headers.get("retry-after")], [429, "per-minute", "12"]);
    const jev = jevFor("rate_limited", 12);
    assert.deepEqual([jev.status, jev.headers.get("x-coere-limit"), jev.headers.get("retry-after")], [429, "per-minute", "12"]);
  });

  it("leaves a spent limit unmarked, since it is no short wait", () => {
    assert.equal(jevFor("usage_limit", 3600).headers.get("x-coere-limit"), null);
    assert.equal(anthropicFor("usage_limit", 3600).headers.get("x-coere-limit"), null);
    assert.equal(problemFor("rate_limited", 20).headers.get("x-coere-limit"), null);
  });
});

describe("a refused Jev hold", () => {
  it("is a short marked wait for calls in flight, a spent month for the ceiling, and a 503 with no answer", async () => {
    const { jevHoldRefused } = await import("./refusals");
    const pending = jevHoldRefused("pending");
    assert.equal(pending.status, 429);
    assert.equal(pending.headers.get("x-coere-limit"), "spend-pending");
    assert.equal(jevHoldRefused("concurrency").headers.get("x-coere-limit"), "concurrency");
    const ceiling = jevHoldRefused("ceiling");
    assert.equal(ceiling.status, 429);
    assert.equal(ceiling.headers.get("x-coere-limit"), null);
    assert.deepEqual(await ceiling.json(), { error: "usage_limit" });
    assert.ok(Number(ceiling.headers.get("retry-after")) > 0);
    assert.equal(jevHoldRefused(null).status, 503);
  });

  it("answers the ceiling on the proxy as Anthropic's spent month", async () => {
    const { holdRefusedAnswer } = await import("./anthropic/errors");
    const res = holdRefusedAnswer("ceiling");
    assert.equal(res.status, 400);
    assert.match(((await res.json()) as { error: { message: string } }).error.message, /specified monthly usage limit/);
  });
});
