import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { COMMANDS, helpFor, listing } from "./commands";
import { complete, pressTab } from "./complete";
import { parse } from "./parse";
import { clip, columns, paginate, table, textWidth, wrapWords } from "./table";
import { quoteWord, tokenize } from "./tokenize";

const words = (line: string) => tokenize(line).tokens.map((t) => t.value);

describe("tokenize", () => {
  test("splits on spaces and keeps where each word sits", () => {
    const t = tokenize("  users  show maya ");
    assert.deepEqual(t.tokens.map((x) => [x.value, x.start, x.end]), [["users", 2, 7], ["show", 9, 13], ["maya", 14, 18]]);
    assert.equal(t.trailingSpace, true);
    assert.equal(t.open, null);
  });

  test("single quotes keep everything, double quotes let a backslash escape", () => {
    assert.deepEqual(words(`invites new 'Julie O"Brien' --note "say \\"hi\\" \\\\ now"`), ["invites", "new", 'Julie O"Brien', "--note", 'say "hi" \\ now']);
    assert.deepEqual(words("a\\ b c"), ["a b", "c"]);
    assert.deepEqual(words(`--note=""`), ["--note="]);
  });

  test("an unclosed quote is reported and no trailing space is claimed", () => {
    const t = tokenize(`users search "maya `);
    assert.equal(t.open, '"');
    assert.equal(t.trailingSpace, false);
    assert.deepEqual(t.tokens.map((x) => x.value), ["users", "search", "maya "]);
  });

  test("quoteWord round trips through tokenize", () => {
    for (const w of ["maya", "Julie O'Brien", "", "a b", "x'y\"z", "203.0.113.0/24", "maya@fernhill.co"]) {
      assert.deepEqual(words(quoteWord(w)), [w]);
    }
  });
});

describe("parse", () => {
  test("blank lines parse to nothing", () => {
    assert.deepEqual(parse("   "), { ok: true, parsed: null });
  });

  test("an unknown command says so and points at ls", () => {
    const r = parse("foo bar");
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.error : "", /^foo: command not found\. Type ls/);
  });

  test("a bare command runs its default subcommand, a plain word its search", () => {
    assert.deepEqual(parse("users"), { ok: true, parsed: { command: "users", sub: "list", args: [], flags: {} } });
    assert.deepEqual(parse("users maya collins"), { ok: true, parsed: { command: "users", sub: "search", args: ["maya", "collins"], flags: {} } });
    assert.deepEqual(parse("USERS Show maya"), { ok: true, parsed: { command: "users", sub: "show", args: ["maya"], flags: {} } });
  });

  test("a flag's value is never taken for the subcommand", () => {
    const r = parse("users --sort spend --limit 5");
    assert.deepEqual(r, { ok: true, parsed: { command: "users", sub: "list", args: [], flags: { sort: "spend", limit: "5" } } });
    assert.deepEqual(parse("referrals --status=voided list"), { ok: true, parsed: { command: "referrals", sub: "list", args: [], flags: { status: "voided" } } });
  });

  test("flags are checked: unknown, missing values, choices and ranges", () => {
    const err = (line: string) => {
      const r = parse(line);
      return r.ok ? "" : r.error;
    };
    assert.match(err("users list --colour red"), /unknown flag --colour/);
    assert.match(err("users list --sort"), /--sort needs a value/);
    assert.match(err("users list --sort height"), /must be one of joined, last_active/);
    assert.match(err("users list --limit 0"), /from 1 to 500/);
    assert.match(err("users list --limit 2.5"), /whole number/);
    assert.match(err("users list --json=yes"), /takes no value/);
    assert.match(err("emails --days 91"), /from 1 to 90/);
  });

  test("word counts follow the usage", () => {
    const r = parse("users show");
    assert.equal(r.ok, false);
    assert.match(!r.ok ? r.error : "", /missing a word\. Usage: users show <email\|id\|username>/);
    assert.match((parse("limits set 10 20") as { error: string }).error, /too many words/);
    assert.match((parse("ls extra") as { error: string }).error, /too many words/);
  });

  test("a subcommand that does not exist is named, with the ones that do", () => {
    const r = parse("emails sideways");
    assert.match(!r.ok ? r.error : "", /no subcommand sideways\. Try: list, problems, setup/);
  });

  test("block takes a bare target, so the runner can tell what it is", () => {
    assert.deepEqual(parse("block 203.0.113.7 --for 7d --reason 'card testing'"), {
      ok: true,
      parsed: { command: "block", sub: null, args: ["203.0.113.7"], flags: { for: "7d", reason: "card testing" } },
    });
    assert.deepEqual(parse("block ip 203.0.113.7"), { ok: true, parsed: { command: "block", sub: "ip", args: ["203.0.113.7"], flags: {} } });
    assert.match((parse("block") as { error: string }).error, /say what to block/);
  });

  test("an invite's name may be several words, and every form field is a flag", () => {
    const r = parse("invites new Julie Smith --months 3 --ceiling 25 --lang fr --uses 2 --link-days 14 --admin-note 'met at the fair'");
    assert.deepEqual(r, {
      ok: true,
      parsed: { command: "invites", sub: "new", args: ["Julie", "Smith"], flags: { months: "3", ceiling: "25", lang: "fr", uses: "2", "link-days": "14", "admin-note": "met at the fair" } },
    });
  });

  test("an unclosed quote is an error, not a guess", () => {
    assert.match((parse(`users search "maya`) as { error: string }).error, /double quote is not closed/);
  });
});

describe("tab completion", () => {
  const tab = (line: string, cursor = line.length) => complete(line, cursor);

  test("completes a command with a space after it", () => {
    assert.deepEqual(tab("whoa"), { line: "whoami ", cursor: 7, options: [] });
    assert.deepEqual(tab("ref"), { line: "referrals ", cursor: 10, options: [] });
  });

  test("grows to the common prefix and lists every choice", () => {
    const r = tab("u");
    assert.equal(r.line, "u");
    assert.deepEqual(r.options, ["unblock", "users"]);
    const s = tab("s");
    assert.equal(s.line, "s");
    assert.deepEqual(s.options, ["security", "spend", "stats"]);
    const b = tab("bl");
    assert.equal(b.line, "block");
    assert.deepEqual(b.options, ["block", "blocks"]);
  });

  test("subcommands after the command", () => {
    assert.deepEqual(tab("users ").options, ["delete", "list", "plan", "revoke-devices", "search", "show"]);
    assert.equal(tab("users sh").line, "users show ");
    assert.equal(tab("users d").line, "users delete ");
    assert.deepEqual(tab("export ").options, ["all", "pdf", "xlsx"]);
    assert.deepEqual(tab("export all ").options, ["pdf", "xlsx"]);
    assert.equal(tab("export all x").line, "export all xlsx ");
    assert.equal(tab("export x").line, "export xlsx ");
    assert.equal(tab("export pdf --pa").line, "export pdf --page ");
    assert.equal(tab("block e").line, "block email ");
    assert.equal(tab("invites r").line, "invites revoke ");
  });

  test("flags, values from a flag's choices, and --flag=value", () => {
    assert.equal(tab("users list --so").line, "users list --sort ");
    assert.deepEqual(tab("users list --sort ").options, ["chats", "joined", "last_active", "spend", "tokens"]);
    assert.equal(tab("users list --sort sp").line, "users list --sort spend ");
    assert.equal(tab("block ip 203.0.113.7 --for f").line, "block ip 203.0.113.7 --for forever ");
    assert.equal(tab("referrals --status=vo").line, "referrals --status=voided ");
    assert.equal(tab("invites new Julie --lang j").line, "invites new Julie --lang ja ");
  });

  test("a flag already given is not offered again", () => {
    assert.ok(!tab("users list --json --").options.includes("--json"));
    assert.ok(tab("users list --json --").options.includes("--limit"));
  });

  test("help completes command names, interested its lists", () => {
    assert.equal(tab("help gro").line, "help growth ");
    assert.equal(tab("interested t").line, "interested teams ");
  });

  test("completes the word at the caret and keeps what follows", () => {
    const r = tab("users sh maya", 8);
    assert.deepEqual(r, { line: "users show maya", cursor: 11, options: [] });
  });

  test("nothing to offer leaves the line as it was", () => {
    assert.deepEqual(tab("zzz"), { line: "zzz", cursor: 3, options: [] });
    assert.deepEqual(tab("users show maya"), { line: "users show maya", cursor: 15, options: [] });
    assert.deepEqual(tab(`users search "ma`), { line: `users search "ma`, cursor: 16, options: [] });
  });

  test("an empty line offers every command", () => {
    assert.equal(tab("").options.length, COMMANDS.length);
  });

  test("double Tab lists the choices only when the first could not complete", () => {
    const first = pressTab("s", 1, false);
    assert.deepEqual(first, { line: "s", cursor: 1, list: null });
    const second = pressTab("s", 1, true);
    assert.deepEqual(second.list, ["security", "spend", "stats"]);
    // A Tab that completed something is never followed by a list on the same press.
    assert.deepEqual(pressTab("bl", 2, true), { line: "block", cursor: 5, list: null });
    assert.deepEqual(pressTab("block", 5, true).list, ["block", "blocks"]);
    // One choice completes, whatever came before.
    assert.equal(pressTab("whoa", 4, true).list, null);
  });
});

describe("ls and help", () => {
  test("ls lists every command once, one line each, the names lined up", () => {
    const lines = listing().split("\n");
    assert.equal(lines.length, COMMANDS.length);
    const at = lines[0].indexOf(COMMANDS[0].summary);
    for (const [i, l] of lines.entries()) {
      assert.ok(l.startsWith(COMMANDS[i].name));
      assert.equal(l.indexOf(COMMANDS[i].summary), at);
    }
  });

  test("on a narrow screen a summary wraps under itself", () => {
    const lines = listing(40).split("\n");
    assert.ok(lines.length > COMMANDS.length);
    assert.ok(lines.every((l) => l.length <= 40), lines.find((l) => l.length > 40));
    const at = lines[0].indexOf("List");
    for (const l of lines) assert.match(l.slice(0, at), /^(\S+ *| +)$/);
    assert.equal(lines.filter((l) => !l.startsWith(" ")).length, COMMANDS.length);
  });

  test("the owner's commands are all there", () => {
    const names = COMMANDS.map((c) => c.name);
    for (const n of ["ls", "help", "users", "emails", "orgs", "interested", "invites", "referrals", "security", "blocks", "block", "unblock", "spend", "limits", "stats", "growth", "whoami", "clear", "exit"]) {
      assert.ok(names.includes(n), n);
    }
  });

  test("help <command> gives usage and flags, and says what asks first", () => {
    const h = helpFor("block")!;
    assert.match(h, /^block: /);
    assert.match(h, /block ip <address> \[--for 1h\|1d\|7d\|30d\|forever\]/);
    assert.match(h, /Asks first\./);
    assert.match(h, /--reason <text>/);
    assert.equal(helpFor("nope"), null);
  });

  test("every change asks first: each mutating subcommand is marked", () => {
    const mutating = COMMANDS.flatMap((c) => (c.subs ?? []).filter((s) => s.mutates).map((s) => `${c.name} ${s.name}`));
    assert.deepEqual(mutating.sort(), [
      "access approve", "access decline", "block email", "block ip", "block net", "block user", "dev off", "dev on", "invites new", "invites revoke", "limits set", "lock off", "lock on", "memory reset", "referrals restore", "referrals void", "reset all",
      "unblock device", "unblock email", "unblock ip", "unblock net", "unblock user", "users delete", "users plan", "users revoke-devices",
    ]);
  });
});

describe("tables and pages", () => {
  test("columns line up, numbers on the right, long cells cut", () => {
    const out = table(
      [
        { label: "NAME", cell: (r: { n: string; v: number }) => r.n },
        { label: "COUNT", cell: (r) => String(r.v), right: true },
      ],
      [
        { n: "maya", v: 7 },
        { n: "sam rivera", v: 1200 },
      ],
    );
    assert.equal(out, ["NAME        COUNT", "----------  -----", "maya            7", "sam rivera   1200"].join("\n"));
    assert.equal(clip("abcdefghij", 5), "abcd…");
    assert.equal(textWidth("日本"), 4);
    assert.equal(clip("日本語のテキスト", 7), "日本語…");
  });

  test("a page says where it is and how to see more", () => {
    const rows = Array.from({ length: 45 }, (_, i) => i);
    const p1 = paginate(rows, 20, 1);
    assert.deepEqual(p1.rows, rows.slice(0, 20));
    assert.equal(p1.footer, "Rows 1 to 20 of 45. Page 1 of 3: --page 2 for more.");
    assert.equal(paginate(rows, 20, 3).footer, "Rows 41 to 45 of 45. Page 3 of 3.");
    assert.match(paginate(rows, 20, 9).footer, /^There is no page 9\. Rows 41 to 45/);
    assert.equal(paginate([], 20, 1).footer, "No rows.");
    assert.equal(paginate(rows, 50, 1, true).footer, "Rows 1 to 45 of 45 read so far.");
  });

  test("words fill lines", () => {
    assert.deepEqual(wrapWords("Block an address, a network or an account.", 16), ["Block an", "address, a", "network or an", "account."]);
    assert.deepEqual(wrapWords("", 10), [""]);
  });

  test("choices read down the columns that fit", () => {
    assert.equal(columns(["a", "bb", "ccc", "d"], 12), ["a    ccc", "bb   d"].join("\n"));
    assert.equal(columns(["security", "spend", "stats"], 80), "security  spend     stats");
  });
});
