import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { strToU8, zipSync, type Zippable } from "fflate";

import { buildIndex } from "./build-index";
import { COERE_MIMETYPE, openCoere } from "./coere-zip";
import type { IndexFact, MemoryIndex } from "./index-types";
import { capForAnswer } from "./org-answer";
import { memberPart } from "./org-cut";
import { liveMemberIds } from "./org-live";
import { mergeParts } from "./org-merge";
import { parseCommitPath, stagedPath } from "./upload-rules";

// The security audit's findings on the memory copy and the organization
// graph (docs/security.md 11): a file or a part one account crafts must not
// cost the site minutes, outlive its own rules, or crowd out or reach other
// members.

const MANIFEST = JSON.stringify({ format: "coere.memory", version: "2.0", created: "2026-12-01T00:00:00Z", files: {}, digest: "a".repeat(64) });

describe("a .coere file with very many entries", () => {
  it("is refused fast, before the zip reader's work grows with the square of the count", () => {
    const entries: Zippable = { mimetype: [strToU8(COERE_MIMETYPE), { level: 0 }], "manifest.json": [strToU8(MANIFEST), { level: 0 }] };
    for (let i = 0; i < 200_000; i++) entries[`x/${i}`] = [new Uint8Array(0), { level: 0 }];
    const zip = zipSync(entries);
    const started = Date.now();
    const opened = openCoere(zip);
    const took = Date.now() - started;
    assert.deepEqual(opened, { ok: false, reason: "too_large" });
    assert.ok(took < 3_000, `took ${took} ms`);
  });

  it("still opens a large real one, with thousands of chats", () => {
    const entries: Zippable = { mimetype: [strToU8(COERE_MIMETYPE), { level: 0 }], "manifest.json": [strToU8(MANIFEST), { level: 0 }] };
    for (let i = 0; i < 20_000; i++) entries[`chats/claude/${i}.txt`] = [strToU8("chat"), { level: 0 }];
    assert.equal(openCoere(zipSync(entries)).ok, true);
  });
});

describe("the staged upload", () => {
  it("is one fixed object per account, so outstanding upload addresses all name the same file", () => {
    const user = "6f0c1d1e-0000-4000-8000-00000000abcd";
    assert.equal(stagedPath(user), stagedPath(user));
    assert.equal(stagedPath(user), `${user}/incoming/staged.coere`);
    assert.equal(parseCommitPath({ path: stagedPath(user) }, user), stagedPath(user));
    assert.equal(parseCommitPath({ path: `${user}/incoming/${"A".repeat(22)}.coere` }, user), null);
    assert.equal(parseCommitPath({ path: "someone-else/incoming/staged.coere" }, user), null);
  });

  it("is signed with upsert, so a second upload replaces the staged file instead of adding one", () => {
    const storage = readFileSync(join(process.cwd(), "src/lib/memory/storage.ts"), "utf8");
    assert.match(storage, /createSignedUploadUrl\(path, \{ upsert: true \}\)/);
  });
});

const fact = (id: string, subject: string, over: Partial<IndexFact> = {}): IndexFact => ({
  id, subject, under: null, kind: "note", key: null, text: id, importance: 3, status: "active",
  sensitivity: null, first: null, last: null, sources: 1, ...over,
});

function index(facts: IndexFact[], prefix = "a"): MemoryIndex {
  return {
    v: 1, digest: prefix.repeat(64).slice(0, 64), created: "", timeZone: null, self: null,
    sections: [{ key: "work", name: "Work" }],
    entities: [{ id: `${prefix}_client`, kind: "organization", name: "Acme", section: "work", parent: null, importance: 3 }],
    facts, relations: [], sources: [], documents: [], truncated: false,
  };
}

describe("merging a part with many records that share one id", () => {
  it("takes time in step with the count, and still gives every record its own id", () => {
    const facts = Array.from({ length: 20_000 }, (_, i) => fact("f", "a_client", { text: `t${i}` }));
    const started = Date.now();
    const merged = mergeParts([{ userId: "aaaaaaaa-0000-4000-8000-000000000001", index: index(facts) }], ["work"]);
    const took = Date.now() - started;
    assert.equal(merged.facts.length, 20_000);
    assert.equal(new Set(merged.facts.map((f) => f.id)).size, 20_000);
    assert.ok(took < 2_000, `took ${took} ms`);
  });
});

describe("one member's importance", () => {
  it("is read in the extension's range, whatever the file says", () => {
    const files = new Map([
      ["records.jsonl", [
        JSON.stringify({ t: "section", id: "sec_work", key: "work", name: "Work" }),
        JSON.stringify({ t: "entity", id: "e1", kind: "organization", name: "Acme", section: "sec_work", importance: 1e9 }),
        JSON.stringify({ t: "fact", id: "f1", subject: "e1", text: "x", importance: 1e9 }),
        JSON.stringify({ t: "fact", id: "f2", subject: "e1", text: "y", importance: -40 }),
      ].join("\n")],
    ]);
    const { index: built } = buildIndex({ digest: "d".repeat(64), created: "", timeZone: null, self: null }, files, { includeSensitive: false });
    assert.deepEqual(built.facts.map((f) => f.importance), [5, 0]);
    assert.equal(built.entities[0]!.importance, 5);
  });

  it("cannot push every other member's facts out of the organization's answer", () => {
    const attacker = Array.from({ length: 5_000 }, (_, i) => fact(`att${i}`, "e1", { importance: 1e9, last: "9999-12-31", contributor: "attacker" }));
    const victim = Array.from({ length: 50 }, (_, i) => fact(`vic${i}`, "e1", { importance: 5, contributor: "victim" }));
    const answer = capForAnswer(index([...attacker, ...victim]));
    assert.equal(answer.facts.length, 5_000);
    assert.equal(answer.facts.filter((f) => f.contributor === "victim").length, 50);
    assert.equal(answer.truncated, true);
  });

  it("cannot fill the stored organization graph either", () => {
    const big = Array.from({ length: 50_000 }, (_, i) => fact(`b${i}`, "b_client", { importance: 5, last: "9999-12-31" }));
    const small = Array.from({ length: 20 }, (_, i) => fact(`s${i}`, "s_client", { importance: 1 }));
    const merged = mergeParts(
      [
        { userId: "bbbbbbbb-0000-4000-8000-000000000001", index: index(big, "b") },
        { userId: "cccccccc-0000-4000-8000-000000000002", index: index(small, "s") },
      ],
      ["work"],
    );
    assert.equal(merged.facts.filter((f) => f.contributor === "cccccccc-0000-4000-8000-000000000002").length, 20);
    assert.equal(merged.truncated, true);
  });
});

describe("a folder whose catalog kind is sensitive", () => {
  // An Allergies folder of the Health catalog that the person moved into Personal, as the Memory page's move does:
  // its section changes, its catalogId stays. The extension's cloudLeftOut still counts it as Health.
  const files = new Map([
    ["sections.jsonl", [
      JSON.stringify({ t: "section", id: "sec_personal", key: "personal", name: "Personal" }),
      JSON.stringify({ t: "section", id: "sec_health", key: "health", name: "Health" }),
    ].join("\n")],
    ["sections/personal/allergies/_folder.json", JSON.stringify({ t: "entity", id: "ent_allergy", kind: "folder", name: "Allergies", section: "sec_personal", catalogId: "health.allergies" })],
    ["sections/personal/allergies/penicillin/_folder.json", JSON.stringify({ t: "entity", id: "ent_pen", kind: "folder", name: "Penicillin", section: "sec_personal", parent: "ent_allergy" })],
    ["sections/personal/books/_folder.json", JSON.stringify({ t: "entity", id: "ent_books", kind: "folder", name: "Books", section: "sec_personal", catalogId: "personal.books" })],
    ["facts.jsonl", [
      JSON.stringify({ t: "fact", id: "f_allergy", subject: "ent_allergy", under: "ent_allergy", text: "Allergic to penicillin", evidence: [{ src: "claude:allergy#m1" }] }),
      JSON.stringify({ t: "fact", id: "f_pen", subject: "ent_pen", under: "ent_pen", text: "Carries an epipen", evidence: [{ src: "claude:allergy#m2" }] }),
      JSON.stringify({ t: "fact", id: "f_books", subject: "ent_books", under: "ent_books", text: "Likes science fiction", evidence: [{ src: "claude:books#m1" }] }),
    ].join("\n")],
    ["sources.jsonl", [
      JSON.stringify({ t: "source", id: "claude:allergy", platform: "claude", title: "My allergy test results" }),
      JSON.stringify({ t: "source", id: "claude:books", platform: "claude", title: "Book club picks" }),
    ].join("\n")],
    ["sections/personal/allergies/letter.md", `---\n${JSON.stringify({ t: "document", title: "Penicillin allergy letter" })}\n---\nText`],
    ["sections/personal/books/list.md", `---\n${JSON.stringify({ t: "document", title: "Reading list" })}\n---\nText`],
  ]);
  const manifest = { digest: "d".repeat(64), created: "", timeZone: null, self: null };

  it("never goes to the organization, whatever section it sits in", () => {
    const { index: built } = buildIndex(manifest, files, { includeSensitive: true });
    const part = memberPart(built, ["personal"]);
    const text = JSON.stringify(part);
    for (const word of ["Allergies", "Penicillin", "penicillin", "epipen", "allergy"]) assert.ok(!text.includes(word), word);
    assert.deepEqual(part.entities.map((e) => e.name), ["Books"]);
    assert.deepEqual(part.facts.map((f) => f.id), ["f_books"]);
    assert.deepEqual(part.sources.map((s) => s.title), ["Book club picks"]);
    assert.deepEqual(part.documents.map((d) => d.title), ["Reading list"]);
    // The person's own index still holds it, since they chose to keep sensitive memories.
    assert.ok(built.entities.some((e) => e.name === "Allergies"));
  });

  it("is left out with sensitive memories off, and counts as sensitive", () => {
    const built = buildIndex(manifest, files, { includeSensitive: false });
    assert.equal(built.includesSensitive, true);
    assert.deepEqual(built.index.entities.map((e) => e.name), ["Books"]);
    assert.deepEqual(built.index.facts.map((f) => f.id), ["f_books"]);
    assert.deepEqual(built.index.documents.map((d) => d.title), ["Reading list"]);
  });
});

describe("who contributes to the organization graph", () => {
  const org = { shared_sections: ["work"], default_access: { read: "all", contribute: true } };
  const members = [
    { user_id: "u-on", access: null, share_memory: true },
    { user_id: "u-off", access: null, share_memory: true },
    { user_id: "u-noshare", access: null, share_memory: false },
  ];

  it("is only a member whose own backup is still on", () => {
    assert.deepEqual([...liveMemberIds(members, org, new Set(["u-on", "u-noshare"]))], ["u-on"]);
  });
});

describe("deleting an account", () => {
  it("turns the backup off and revokes the devices before it deletes the memory copy, and sweeps the folder after the user", () => {
    const source = readFileSync(join(process.cwd(), "src/lib/account/delete-account.ts"), "utf8");
    const flag = source.indexOf("memory_sync: false");
    const revoke = source.indexOf('revoked_reason: "account"');
    const memory = source.indexOf("deleteMemory(userId");
    const user = source.indexOf("deleteUser(userId)");
    assert.ok(flag > 0 && revoke > 0 && memory > 0 && user > 0);
    assert.ok(flag < memory && revoke < memory, "the flag and the revoke come first");
    assert.ok(source.lastIndexOf("sweepFolder(userId)") > user, "the folder is swept again once the user is gone");
  });
});
