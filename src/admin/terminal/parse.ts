/**
 * A tokenized line read against the command table: which command, which
 * subcommand, its words and its flags, or a plain error with the usage to
 * try. Pure, so the tests pin it.
 */

import { allFlags, findCommand, findSub, flagsFor, type CommandSpec, type SubSpec } from "./commands";
import { tokenize } from "./tokenize";

export interface Parsed {
  command: string;
  sub: string | null;
  args: string[];
  /** Each flag by name: its value, or true for a switch. */
  flags: Record<string, string | true>;
}

export type ParseResult = { ok: true; parsed: Parsed } | { ok: false; error: string } | { ok: true; parsed: null };

const usageOf = (cmd: CommandSpec, sub: SubSpec | undefined): string => sub?.usage ?? cmd.usage ?? `help ${cmd.name}`;

export function parse(line: string): ParseResult {
  const { tokens, open } = tokenize(line);
  if (open) return { ok: false, error: `A ${open === '"' ? "double" : "single"} quote is not closed.` };
  if (!tokens.length) return { ok: true, parsed: null };
  const [head, ...rest] = tokens.map((t) => t.value);
  const name = head.toLowerCase();
  const cmd = findCommand(name);
  if (!cmd) return { ok: false, error: `${head}: command not found. Type ls to list the commands.` };

  let words = rest;
  let sub: SubSpec | undefined;
  if (cmd.subs) {
    const firstWord = firstPositional(cmd, words);
    const first = firstWord >= 0 ? words[firstWord] : undefined;
    sub = findSub(cmd, first?.toLowerCase());
    if (sub) words = words.filter((_, i) => i !== firstWord);
    else if (first !== undefined && cmd.argSub) sub = findSub(cmd, cmd.argSub);
    else if (first === undefined && cmd.defaultSub) sub = findSub(cmd, cmd.defaultSub);
    else if (first !== undefined && !cmd.argSub && cmd.defaultSub) {
      return { ok: false, error: `${cmd.name}: no subcommand ${first}. Try: ${cmd.subs.map((s) => s.name).join(", ")}.` };
    }
  }

  const known = flagsFor(cmd, sub);
  const flags: Record<string, string | true> = {};
  const args: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w.startsWith("--") || w === "--") {
      args.push(w);
      continue;
    }
    const eq = w.indexOf("=");
    const flagName = (eq < 0 ? w.slice(2) : w.slice(2, eq)).toLowerCase();
    const spec = known.find((f) => f.name === flagName);
    if (!spec) return { ok: false, error: `${cmd.name}: unknown flag --${flagName}. Usage: ${usageOf(cmd, sub)}` };
    if (!spec.value) {
      if (eq >= 0) return { ok: false, error: `--${flagName} takes no value.` };
      flags[flagName] = true;
      continue;
    }
    let value: string | undefined;
    if (eq >= 0) value = w.slice(eq + 1);
    else if (i + 1 < words.length && !words[i + 1].startsWith("--")) value = words[++i];
    if (value === undefined || value === "") return { ok: false, error: `--${flagName} needs a value: --${flagName} <${spec.value}>.` };
    if (spec.choices && !spec.choices.includes(value.toLowerCase())) return { ok: false, error: `--${flagName} must be one of ${spec.choices.join(", ")}.` };
    if (spec.int) {
      const n = Number(value);
      if (!/^\d+$/.test(value) || n < spec.int.min || n > spec.int.max) return { ok: false, error: `--${flagName} must be a whole number from ${spec.int.min} to ${spec.int.max}.` };
    }
    flags[flagName] = spec.choices ? value.toLowerCase() : value;
  }

  if (cmd.subs && !sub) {
    if (!args.length) return { ok: false, error: `${cmd.name}: say what to ${cmd.name}. Try: ${cmd.subs.map((s) => s.name).join(", ")}. Type help ${cmd.name} for more.` };
    // block and unblock with a bare target: the runner works out what it is.
  } else {
    const range = sub?.args ?? (sub ? { min: 0, max: 0 } : (cmd.args ?? { min: 0, max: 0 }));
    if (args.length < range.min) return { ok: false, error: `${cmd.name}${sub ? ` ${sub.name}` : ""}: missing ${range.min - args.length === 1 ? "a word" : "words"}. Usage: ${usageOf(cmd, sub)}` };
    if (args.length > range.max) return { ok: false, error: `${cmd.name}${sub ? ` ${sub.name}` : ""}: too many words. Usage: ${usageOf(cmd, sub)}` };
  }
  return { ok: true, parsed: { command: cmd.name, sub: sub?.name ?? null, args, flags } };
}

/** The index of the first word that is not a flag or a flag's value, or -1. */
function firstPositional(cmd: CommandSpec, words: readonly string[]): number {
  const valued = new Set(allFlags(cmd).filter((f) => f.value).map((f) => f.name));
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!w.startsWith("--")) return i;
    if (!w.includes("=") && valued.has(w.slice(2).toLowerCase())) i++;
  }
  return -1;
}

/** A whole number flag, or the fallback when it was not given. */
export function intFlag(flags: Parsed["flags"], name: string, fallback: number): number {
  const v = flags[name];
  return typeof v === "string" && /^\d+$/.test(v) ? Number(v) : fallback;
}

export function textFlag(flags: Parsed["flags"], name: string): string | undefined {
  const v = flags[name];
  return typeof v === "string" ? v : undefined;
}
