import assert from "node:assert/strict";
import { test } from "node:test";

import { toActivityDays, toBreakdown, toPeak } from "./activity";
import { activityCsvName, breakdownCsv, daysCsv, peakCsv, readCsvTable } from "./activity-csv";

test("days: one line a day with spend in dollars", () => {
  const csv = daysCsv(toActivityDays([{ day: "2026-11-01", chats_saved: 3, memory_sent: 1, tokens_sent: 900, active_accounts: 2, ai_cost_micros: 1_500_000 }]));
  const [head, row, end] = csv.split("\r\n");
  assert.equal(head, "day_utc,chats_saved,memory_sent,tokens_moved,tokens_saved,feature_uses,active_accounts,confirmed_sign_ups,ai_calls,ai_tokens,ai_spend_usd");
  assert.equal(row, "2026-11-01,3,1,900,0,0,2,0,0,0,1.500000");
  assert.equal(end, "");
});

test("breakdown: aggregates only, with no column that could name a person", () => {
  const csv = breakdownCsv(
    toBreakdown([
      { direction: "in", kind: "extract_chat", ai: "claude", uses: 4, tokens_sent: 0, tokens_saved: 0 },
      { direction: "", kind: "memory_search", ai: "", uses: 2, tokens_sent: 0, tokens_saved: 0 },
    ]),
    "2026-10-28",
    "2026-11-26",
  );
  assert.deepEqual(csv.split("\r\n").slice(0, 3), [
    "from_utc,to_utc,direction,feature,ai,uses,tokens_moved,tokens_saved",
    "2026-10-28,2026-11-26,saved into Coere,extract_chat,Claude,4,0,0",
    "2026-10-28,2026-11-26,other,memory_search,,2,0,0",
  ]);
  for (const word of ["user", "email", "username", "name"]) assert.equal(csv.split("\r\n")[0]!.split(",").includes(word), false);
});

test("a field a spreadsheet would run as a formula is defused", () => {
  // Kinds are a fixed list, but the file never trusts that.
  const csv = breakdownCsv(toBreakdown([{ direction: "", kind: "=HYPERLINK(\"x\")", ai: "", uses: 1 }]), "2026-11-01", "2026-11-02");
  assert.match(csv, /,"'=HYPERLINK\(""x""\)",/);
});

test("peak: all 168 cells with the time zone named", () => {
  const lines = peakCsv(toPeak([{ dow: 1, hour: 9, hours: 4, chats_saved: 8 }]), "Europe/Berlin").trim().split("\r\n");
  assert.equal(lines.length, 169);
  assert.equal(lines[1 + 24 + 9], "Europe/Berlin,Monday,9,4,8,0,0,0,0,0,0");
});

test("the table and file name come from fixed lists", () => {
  assert.equal(readCsvTable("days"), "days");
  assert.equal(readCsvTable("people"), null);
  assert.equal(readCsvTable(null), null);
  assert.equal(activityCsvName("days", "30d", "Europe/Berlin"), "coere-activity-days-30d.csv");
  assert.equal(activityCsvName("peak", "7d", "Europe/Berlin"), "coere-activity-peak-7d-local.csv");
  assert.equal(activityCsvName("peak", "7d", "UTC"), "coere-activity-peak-7d-utc.csv");
});
