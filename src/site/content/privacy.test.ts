import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { isTrackedPath } from "@/lib/analytics/tracked-paths";
import { APP_EVENT_KINDS, parseEvents } from "@/lib/v1/events";

import { cookieRows } from "./cookies";
import { PRIVACY_EFFECTIVE, PRIVACY_EFFECTIVE_LABEL, USAGE_FIELDS, USAGE_KINDS, privacySections, privacySummary } from "./privacy";

const text = (id: string) => {
  const s = privacySections.find((x) => x.id === id);
  assert.ok(s, id);
  return [...s.paragraphs, ...(s.list ?? []), ...(s.after ?? [])].join(" ");
};

test("the policy names the backup controls as the Console's Account card labels them", () => {
  // apps/extension/src/console/settings/account-copy.ts in coere-v2.
  for (const label of ["Back up memory to coere.ai", "Include sensitive memories in the backup", "Delete memory copy"]) {
    assert.ok(text("backup").includes(label), label);
  }
});

test("the policy names each switch on the account page's Memory backup part by its label there", () => {
  // src/site/account/web/backup.tsx: the policy tells a person which switch to press on /account.
  const source = readFileSync(path.join(process.cwd(), "src/site/account/web/backup.tsx"), "utf8");
  const labels = [...source.matchAll(/<Row name="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(labels.length >= 2, "backup.tsx rows");
  for (const label of labels) assert.ok(text("backup").includes(label), label);
  assert.ok(labels.includes("Include sensitive memories in the backup"));
});

test("the analytics section names every account page the tracker skips", () => {
  const pages: Array<[string, string]> = [
    ["/sign-in", "sign in"],
    ["/sign-up", "sign up"],
    ["/sign-out", "sign out"],
    ["/connect", "connect"],
    ["/account", "your account"],
    ["/dashboard", "dashboard"],
    ["/welcome", "welcome"],
  ];
  const said = text("analytics");
  for (const [path, name] of pages) {
    assert.equal(isTrackedPath(path), false, path);
    assert.ok(said.includes(name), name);
  }
});

test("the effective date reads as the date it holds", () => {
  const shown = new Date(`${PRIVACY_EFFECTIVE}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  assert.equal(PRIVACY_EFFECTIVE_LABEL, shown);
});

test("the policy says saved chat excerpts may go in front of a message before memory exists", () => {
  // coere-v2 import-context/smart/saved-chats.ts: local, redacted, and never from these chats.
  const said = text("extension");
  for (const words of ["Until your memory has enough in it", "short excerpts of the closest chats", "each with its chat's title, the AI site it came from and its date", "API keys, card numbers and passwords are taken out of the excerpts", "In Suggest, it only shows them", "temporary chat", "the chat you are in", "Include sensitive memories"]) {
    assert.ok(said.includes(words), words);
  }
  // Thin v4 (coere-v2 docs/design/v4-thin.md 5, 10.1): the draft's last words go to coere.ai to pick memory, and are never kept.
  assert.ok(said.includes("the last words of your draft, up to 200, to coere.ai"));
  assert.ok(said.includes("coere.ai never keeps your draft and never logs its words."));
});

test("the policy says chats are stored on coere.ai, for how long, and how to delete them", () => {
  // coere-v2 docs/design/v4-thin.md 10: what is uploaded, raw bodies kept 7 days, kept until deleted.
  const chats = text("chats");
  for (const words of ["right after it is saved", "never a temporary chat", "keeps it 7 days", "until you delete them or your account", "Deleting a chat in your Library", "encrypted at rest"]) {
    assert.ok(chats.includes(words), words);
  }
  assert.ok(privacySummary.some((line) => line.includes("saves the AI chats you choose to your coere.ai account")));
  assert.ok(!whole().includes("coere.ai never stores"));
});

test("the policy names what v4 sends through coere.ai and what the backup leaves out", () => {
  // coere-v2 docs/architecture.md "What each version sends", v4, and format/cloud-copy.ts.
  const sent = text("extension") + " " + text("requests");
  for (const words of ["Rewrite sends the text you selected", "Coere Forms and Apply", "workers send the text of every page they read", "the email you are answering", "each line you type to Cori", "for Ask for more", "for Ask Cori", "Add memory on any website", "Anthropic's id for the request"]) {
    assert.ok(sent.includes(words), words);
  }
  const backup = text("backup");
  for (const words of ["their links or the projects they sit in", "word for word from a chat", "Health, Money, and Beliefs and values sections are left out whole", "never in the copy"]) {
    assert.ok(backup.includes(words), words);
  }
  // The copy keeps each chat's id (chatgpt:<id>), which is most of its link, so the page must not promise more.
  assert.ok(backup.includes("It keeps each chat's id on its AI's site, which is part of the chat's link"));
  assert.ok(!backup.includes("their addresses"));
});

const whole = () => [...privacySummary, ...privacySections.flatMap((s) => [s.title, ...s.paragraphs, ...(s.list ?? []), ...(s.after ?? [])])].join(" ");

test("every cookie and storage key in the cookie list is named in the policy", () => {
  const said = whole();
  for (const row of cookieRows) {
    // A third party's cookies are named by who sets them.
    const name = row.name.replace(/ cookies$/, "");
    assert.ok(said.includes(name), row.name);
  }
  assert.ok(said.includes("Cal.com") && said.includes("sets its own cookies"));
});

test("the effective date moved with this text", () => {
  // The policy was rewritten for the privacy controls on /account (W2-PRIVACY-ACCOUNT).
  assert.ok(PRIVACY_EFFECTIVE >= "2026-11-26", PRIVACY_EFFECTIVE);
  assert.ok(text("changes").includes(PRIVACY_EFFECTIVE_LABEL));
});

test("the usage statistics list names exactly the fields and kinds the events route keeps", () => {
  // Every field set, on a kind that takes them all.
  const kept = parseEvents({ events: [{ kind: "transfer", count: 2, tokensSaved: 10, tokensSent: 20, ai: "claude", hour: new Date().toISOString(), extra: "dropped" }] });
  assert.ok(kept && kept.length === 1);
  assert.deepEqual(Object.keys(USAGE_FIELDS).sort(), Object.keys(kept[0]).sort());
  assert.deepEqual(Object.keys(USAGE_KINDS).sort(), [...APP_EVENT_KINDS].sort());
  const said = text("usage");
  for (const words of [...Object.values(USAGE_FIELDS), ...Object.values(USAGE_KINDS)]) assert.ok(said.includes(words), words);
  for (const words of ["never hold chat text, titles, memory text", "Global Privacy Control", "Share usage statistics", "Delete my usage statistics", "stores and adds nothing", "no row for any person"]) {
    assert.ok(said.includes(words), words);
  }
});

test("the policy has what the law asks a policy to say", () => {
  assert.ok(text("who").includes("Coere AI"));
  for (const id of ["bases", "rights", "deletion", "where"]) assert.ok(privacySections.some((s) => s.id === id), id);
  const rights = text("rights");
  for (const words of ["Download my data", "Download memory file", "Delete my usage statistics", "Cookie settings", "complain to the data protection authority", "Global Privacy Control and Do Not Track"]) {
    assert.ok(rights.includes(words), words);
  }
  assert.ok(text("where").includes("outside your country"));
  const kept = text("deletion");
  assert.ok(kept.includes("25 months"));
  assert.ok(kept.includes("pseudonymous, not anonymous"));
  assert.ok(!kept.includes("They name nobody"), "the rows kept after deletion are pseudonymous, not nameless");
  // No placeholder text where the owner's inputs go.
  assert.ok(!/\[|TODO|TBD|placeholder/i.test(whole()));
});

test("the policy says what the code does about analytics, the backup switch and synced settings", () => {
  const analytics = text("analytics");
  assert.ok(analytics.includes("only after you allow site statistics"));
  assert.ok(analytics.includes("the user agent itself is not stored"));
  assert.ok(!analytics.includes("does not identify you"));
  assert.ok(!analytics.includes("sets no cookie"));
  const backup = text("backup");
  assert.ok(backup.includes("coere.ai/account") && backup.includes("Coere's Settings"));
  // coere-v2 background/account/synced-settings.ts: Browser Use's blocked list syncs, and so do the AIs left out.
  const settings = text("settings");
  assert.ok(settings.includes("list of sites you told it never to open"));
  assert.ok(settings.includes("left out of memory"));
  // Each Include sensitive memories switch is named by what it controls (coere-v2 v4 labels).
  assert.ok(text("extension").includes("Include sensitive memories in Add my context"));
});
