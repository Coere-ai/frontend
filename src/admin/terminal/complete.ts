/**
 * Tab completion for the terminal, as a shell does it: one Tab completes a
 * command, subcommand, flag or flag value when only one fits, or as far as
 * the choices agree; a second Tab in a row lists the choices. Pure, so the
 * tests pin it.
 */

import { allFlags, COMMAND_NAMES, findCommand, findSub, INTEREST_LISTS, type CommandSpec, type FlagSpec, type SubSpec } from "./commands";
import { tokenize } from "./tokenize";

export interface Completion {
  line: string;
  cursor: number;
  /** Every choice that fits the word at the caret, when more than one does. */
  options: string[];
}

function commonPrefix(words: readonly string[]): string {
  if (!words.length) return "";
  let p = words[0];
  for (const w of words) while (!w.startsWith(p)) p = p.slice(0, -1);
  return p;
}

/** The subcommand already typed, and how many plain words follow the command, skipping flags and their values. */
function readContext(cmd: CommandSpec, words: readonly string[]): { sub: SubSpec | undefined; positionals: number } {
  const valued = new Set(allFlags(cmd).filter((f) => f.value).map((f) => f.name));
  let sub: SubSpec | undefined;
  let positionals = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.startsWith("--")) {
      if (!w.includes("=") && valued.has(w.slice(2))) i++;
      continue;
    }
    if (positionals === 0 && !sub) {
      sub = findSub(cmd, w.toLowerCase());
      if (sub) continue;
      if (cmd.argSub) sub = findSub(cmd, cmd.argSub);
    }
    positionals++;
  }
  return { sub, positionals };
}

function flagChoices(flags: readonly FlagSpec[], used: ReadonlySet<string>): string[] {
  return flags.filter((f) => !used.has(f.name)).map((f) => `--${f.name}`);
}

/** The words that may stand where the caret is, before filtering by what is typed. */
function candidates(prior: readonly string[], word: string): string[] {
  if (prior.length === 0) return [...COMMAND_NAMES];
  const cmd = findCommand(prior[0].toLowerCase());
  if (!cmd) return [];
  const rest = prior.slice(1);
  if (cmd.name === "help") return rest.length === 0 ? [...COMMAND_NAMES] : [];
  const { sub, positionals } = readContext(cmd, rest);
  const flags = sub ? (sub.flags ?? []) : cmd.subs ? allFlags(cmd) : (cmd.flags ?? []);
  const used = new Set(rest.filter((w) => w.startsWith("--")).map((w) => w.slice(2).split("=")[0]));

  // A value for the flag just before the caret.
  const last = rest.at(-1);
  if (last?.startsWith("--") && !last.includes("=")) {
    const f = allFlags(cmd).find((x) => x.name === last.slice(2));
    if (f?.value) return f.choices ? [...f.choices] : [];
  }
  // --flag=value in one word.
  const eq = word.indexOf("=");
  if (word.startsWith("--") && eq > 0) {
    const f = allFlags(cmd).find((x) => x.name === word.slice(2, eq));
    return f?.choices ? f.choices.map((c) => `${word.slice(0, eq + 1)}${c}`) : [];
  }
  if (word.startsWith("-")) return flagChoices(flags, used);

  // The subcommand slot: the first plain word after the command.
  const typedSub = sub && sub.name !== cmd.argSub ? sub : undefined;
  if (cmd.subs && !typedSub && positionals === 0) return cmd.subs.map((s) => s.name);
  if (cmd.name === "interested" && positionals === 0) return [...INTEREST_LISTS];
  if (cmd.name === "export" && sub?.name === "all" && positionals === 0) return ["pdf", "xlsx"];
  return [];
}

export function complete(line: string, cursor: number): Completion {
  const before = line.slice(0, cursor);
  const after = line.slice(cursor);
  const same: Completion = { line, cursor, options: [] };
  const t = tokenize(before);
  if (t.open) return same;
  const startsNew = t.trailingSpace || t.tokens.length === 0;
  const current = startsNew ? null : t.tokens.at(-1)!;
  if (current?.quoted) return same;
  const word = current ? current.value : "";
  const wordStart = current ? current.start : cursor;
  const prior = (startsNew ? t.tokens : t.tokens.slice(0, -1)).map((x) => x.value);

  const low = word.toLowerCase();
  const matches = [...new Set(candidates(prior, word))].filter((c) => c.toLowerCase().startsWith(low)).sort();
  if (!matches.length) return same;

  const put = (text: string, space: boolean): Completion => {
    const tail = space && !after.startsWith(" ") ? " " : "";
    const head = `${line.slice(0, wordStart)}${text}${tail}`;
    // With a space already after the word, the caret steps over it, as if one had been typed.
    return { line: `${head}${after}`, cursor: head.length + (space && !tail ? 1 : 0), options: [] };
  };
  if (matches.length === 1) return put(matches[0], !matches[0].endsWith("="));
  const prefix = commonPrefix(matches);
  const grown = prefix.length > word.length ? put(prefix, false) : same;
  return { ...grown, options: matches };
}

export interface TabResult {
  line: string;
  cursor: number;
  /** The choices to print under the line: set on a second Tab in a row that could not complete further. */
  list: string[] | null;
}

/** One press of Tab, given whether the key before it was Tab too. */
export function pressTab(line: string, cursor: number, lastWasTab: boolean): TabResult {
  const c = complete(line, cursor);
  const moved = c.line !== line;
  return { line: c.line, cursor: c.cursor, list: !moved && lastWasTab && c.options.length > 1 ? c.options : null };
}
