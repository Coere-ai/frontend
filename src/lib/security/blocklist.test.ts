import assert from "node:assert/strict";
import { test } from "node:test";

import { compileBlocks, createBlocklist, createNoteFolder, snapshotHas } from "./blocklist";

test("single addresses and ranges both block", () => {
  const s = compileBlocks(["203.0.113.7/32", "192.0.2.0/24", "2001:db8::/48", "junk"]);
  assert.ok(snapshotHas(s, "203.0.113.7"));
  assert.ok(snapshotHas(s, "::ffff:203.0.113.7"));
  assert.ok(snapshotHas(s, "192.0.2.200"));
  assert.ok(snapshotHas(s, "2001:db8:0:1::5"));
  assert.ok(!snapshotHas(s, "203.0.113.8"));
  assert.ok(!snapshotHas(s, null));
  assert.ok(!snapshotHas(s, "not an address"));
});

test("the list is read once per window, not once per request", async () => {
  let now = 0;
  let reads = 0;
  const list = createBlocklist({ load: async () => (reads++, ["203.0.113.7/32"]), now: () => now, ttlMs: 30_000 });
  for (let i = 0; i < 100; i++) assert.equal(await list.isBlocked("203.0.113.7"), true);
  assert.equal(reads, 1);
  now = 31_000;
  assert.equal(await list.isBlocked("203.0.113.9"), false);
  assert.equal(reads, 2, "a stale list is read again by the request that notices");
});

test("a new block holds from the first request after the window", async () => {
  let now = 0;
  let targets: string[] = [];
  const list = createBlocklist({ load: async () => targets, now: () => now });
  assert.equal(await list.isBlocked("203.0.113.99"), false);
  targets = ["203.0.113.99"];
  now = 30_000;
  assert.equal(await list.isBlocked("203.0.113.99"), true);
});

test("a slow database leaves the stale list answering and finishes in the background", async () => {
  let now = 0;
  let slow = false;
  const list = createBlocklist({
    load: () => (slow ? new Promise<string[]>((resolve) => setTimeout(() => resolve(["203.0.113.9"]), 100)) : Promise.resolve([])),
    now: () => now,
    staleWaitMs: 10,
  });
  await list.isBlocked("203.0.113.9");
  slow = true;
  now = 31_000;
  const background: Promise<void>[] = [];
  assert.equal(await list.isBlocked("203.0.113.9", (p) => background.push(p)), false);
  assert.equal(background.length, 1);
  await Promise.all(background);
  assert.equal(await list.isBlocked("203.0.113.9"), true);
});

test("a database that cannot answer leaves the site open", async () => {
  let errors = 0;
  const list = createBlocklist({ load: () => Promise.reject(new Error("down")), onError: () => errors++ });
  assert.equal(await list.isBlocked("203.0.113.7"), false);
  assert.equal(errors, 1);
});

test("a hanging database delays the first request only a little", async () => {
  const list = createBlocklist({ load: () => new Promise(() => {}), firstWaitMs: 20 });
  const t = Date.now();
  assert.equal(await list.isBlocked("203.0.113.7"), false);
  assert.ok(Date.now() - t < 1000);
});

test("invalidate makes the next lookup read again", async () => {
  let reads = 0;
  const list = createBlocklist({ load: async () => (reads++, reads > 1 ? ["203.0.113.7"] : []) });
  assert.equal(await list.isBlocked("203.0.113.7"), false);
  list.invalidate();
  await list.isBlocked("203.0.113.7", () => {});
  assert.equal(await list.isBlocked("203.0.113.7"), true);
});

test("a burst is folded into few rows that carry every hit", () => {
  let now = 0;
  const f = createNoteFolder({ now: () => now, everyMs: 10_000, batch: 20 });
  const weights: number[] = [];
  for (let i = 0; i < 100; i++) weights.push(f.take("scanner_probe|203.0.113.7").weight);
  const written = weights.filter((w) => w > 0);
  assert.equal(written.length, 5);
  assert.equal(written.reduce((a, b) => a + b, 0), 81, "the first hit, then four batches of 20");
  now = 11_000;
  assert.equal(f.take("scanner_probe|203.0.113.7").weight, 20, "the rest go with the next hit after the window");
  assert.equal(f.take("other|1.2.3.4").weight, 1);
});

test("a flood from rotating addresses writes a bounded number of rows that still carry every hit", () => {
  let now = 0;
  const f = createNoteFolder({ now: () => now, newPerMinute: 60, manyEveryMs: 10_000 });
  let rows = 0;
  let carried = 0;
  // 1000 new addresses a second for a minute.
  for (let i = 0; i < 60_000; i++) {
    now = Math.floor(i / 1000) * 1000;
    const { weight, many } = f.take(`scanner_probe|10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`, "scanner_probe");
    if (weight > 0) {
      rows++;
      carried += weight;
    }
    if (many > 0) {
      rows++;
      carried += many;
    }
  }
  now = 120_000;
  const tail = f.take("scanner_probe|192.0.2.1", "scanner_probe");
  carried += tail.weight + tail.many;
  assert.ok(rows <= 80, `${rows} rows`);
  assert.equal(carried, 60_001, "every hit is counted in some row");
  assert.ok(f.size() <= 200, `the folder holds ${f.size()} keys`);
});

test("the folder's map stays bounded and a sweep does not run on every new key", () => {
  let now = 0;
  const f = createNoteFolder({ now: () => now, everyMs: 10_000, newPerMinute: 1_000_000 });
  for (let i = 0; i < 30_000; i++) f.take(`k|${i}`, "k");
  now = 20_000;
  for (let i = 0; i < 3_000; i++) f.take(`k|fresh${i}`, "k");
  assert.ok(f.size() < 5_000, `old keys are swept once the map grows (${f.size()})`);
});

test("an IPv6 /64 block covers every address in it", () => {
  const s = compileBlocks(["2001:db8:1:2::/64"]);
  assert.ok(snapshotHas(s, "2001:db8:1:2::1"));
  assert.ok(snapshotHas(s, "2001:db8:1:2:ffff:ffff:ffff:ffff"));
  assert.ok(!snapshotHas(s, "2001:db8:1:3::1"));
});
