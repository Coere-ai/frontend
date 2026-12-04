/**
 * The terminal's tokenizer: a command line split into words the way a shell
 * splits it. Spaces separate words; single quotes keep everything inside as
 * it is; double quotes keep spaces and let a backslash escape a quote or a
 * backslash; outside quotes a backslash keeps the next character. Pure, so
 * the tests pin it.
 */

export interface Token {
  /** The word with its quotes and escapes taken out. */
  value: string;
  /** Where the word starts and ends in the line, quotes included. */
  start: number;
  end: number;
  /** True when any part of the word was quoted or escaped. */
  quoted: boolean;
}

export interface Tokens {
  tokens: Token[];
  /** The quote left open at the end of the line, if any. */
  open: "'" | '"' | null;
  /** True when the line ends in a space outside quotes, so the caret starts a new word. */
  trailingSpace: boolean;
}

export function tokenize(line: string): Tokens {
  const tokens: Token[] = [];
  let cur: Token | null = null;
  let quote: "'" | '"' | null = null;
  const begin = (at: number): Token => {
    if (!cur) cur = { value: "", start: at, end: at, quoted: false };
    return cur;
  };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote === "'") {
      if (ch === "'") quote = null;
      else cur!.value += ch;
      cur!.end = i + 1;
      continue;
    }
    if (quote === '"') {
      if (ch === '"') quote = null;
      else if (ch === "\\" && (line[i + 1] === '"' || line[i + 1] === "\\")) {
        cur!.value += line[i + 1];
        i++;
      } else cur!.value += ch;
      cur!.end = i + 1;
      continue;
    }
    if (ch === " " || ch === "\t") {
      if (cur) {
        tokens.push(cur);
        cur = null;
      }
      continue;
    }
    const t = begin(i);
    if (ch === "'" || ch === '"') {
      quote = ch;
      t.quoted = true;
    } else if (ch === "\\" && i + 1 < line.length) {
      t.value += line[i + 1];
      t.quoted = true;
      i++;
    } else {
      t.value += ch;
    }
    t.end = i + 1;
  }
  if (cur) tokens.push(cur);
  const last = line.at(-1);
  return { tokens, open: quote, trailingSpace: quote === null && line.length > 0 && (last === " " || last === "\t") && line.at(-2) !== "\\" };
}

/** A word written so the tokenizer reads it back unchanged: bare when it can be, else in single quotes. */
export function quoteWord(word: string): string {
  if (word !== "" && /^[A-Za-z0-9_@%+=:,./-]+$/.test(word)) return word;
  return `'${word.replace(/'/g, `'\\''`)}'`;
}
