/**
 * Cleans an email template's HTML before it is stored and again before it
 * is sent (docs/admin.md, Emails). Mail apps run no scripts, but the stored
 * and sent HTML stays clean all the same, and the admin preview never meets
 * anything that could act.
 *
 * Kept: tables, inline styles, <style> blocks, images, links, colours,
 * Outlook's conditional comments (their insides are cleaned too), and the
 * {{variables}}.
 *
 * Removed, with what was inside: script, iframe, frame, object, embed,
 * applet, noscript, template, base, link (external CSS), svg and math, and
 * form controls (input, button, select, textarea). A form tag goes but what
 * it held stays. Removed from every tag: on* event handlers, srcdoc,
 * formaction and action, and a link or source that is not http, https,
 * mailto, tel, cid, an anchor or a data: image. A {{variable}} may be the
 * whole address, or start it, only as {{unsubscribe_url}} or {{site_url}}
 * (with no fallback, or an http or https one), since Coere fills those two
 * with its own https addresses. Any other variable in an address must come
 * after an http, https or mailto start written out, so a value filled in
 * later can never pick the scheme. Removed from styles: @import (also
 * spelled with CSS escapes, such as @\69mport), any at rule whose name is
 * escaped, expression(), behavior, -moz-binding and url() to anything but
 * http, https, cid or a data: image.
 *
 * A small tokenizer, not a DOM, so it runs the same on the server and in
 * the browser. Pure.
 */

export interface Cleaned {
  html: string;
  /** What was taken out, in plain words, each once with its count, for the editor to say. */
  removed: string[];
}

/** Dropped with everything inside them. */
const DROP_WITH_CONTENT = new Set(["script", "iframe", "frame", "frameset", "object", "embed", "applet", "noscript", "template", "svg", "math", "textarea", "select", "button", "noembed", "noframes", "xmp", "plaintext"]);
/** Dropped, but what they hold stays. */
const DROP_TAG = new Set(["form", "input", "option", "optgroup", "base", "link", "keygen", "isindex", "portal", "fieldset", "legend", "label", "datalist", "output"]);
/** Elements whose text runs until their own end tag. */
const RAW_TEXT = new Set(["script", "style", "textarea", "title", "xmp", "noscript", "noembed", "noframes", "iframe", "plaintext"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
/** Attributes that hold an address. */
const URL_ATTRS = new Set(["href", "src", "background", "poster", "cite", "longdesc", "usemap", "lowsrc", "dynsrc", "xlink:href", "action", "formaction", "data", "codebase"]);
const DROP_ATTRS = new Set(["srcdoc", "formaction", "action", "srcset", "ping", "http-equiv"]);

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", colon: ":", tab: "\t", newline: "\n", lpar: "(", rpar: ")" };

/** Decodes character references, so `jav&#x61;script:` is seen for what it is. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : "";
    }
    return NAMED[body.toLowerCase()] ?? m;
  });
}

/** The scheme an address really has, with entities decoded and the spaces and controls browsers skip taken out. */
function schemeOf(raw: string): string | null {
  const v = decodeEntities(raw).replace(/[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, "").toLowerCase();
  const m = /^([a-z][a-z0-9+.-]*):/.exec(v);
  return m ? m[1]! : null;
}

/** The two variables Coere fills with its own https address, so either may stand for the whole address or start it. */
const URL_VARIABLE = /^\{\{\s*(?:unsubscribe_url|site_url)\s*(?:\|([^}]*))?\}\}/i;

/** An address with a {{variable}} in it: safe only when no filled in value can choose its scheme. */
function safeVariableUrl(value: string, attr: string): boolean {
  const lead = URL_VARIABLE.exec(value);
  if (lead) {
    const fallback = (lead[1] ?? "").trim();
    return fallback === "" || (!fallback.includes("{") && (schemeOf(fallback) === "http" || schemeOf(fallback) === "https"));
  }
  const scheme = schemeOf(value.slice(0, value.indexOf("{{")));
  return scheme === "http" || scheme === "https" || (scheme === "mailto" && attr === "href");
}

/** True for an address an email may hold. */
export function safeUrl(raw: string, attr: string): boolean {
  const value = raw.trim();
  if (value === "" || value.startsWith("#")) return true;
  if (value.includes("{{")) return safeVariableUrl(value, attr);
  const scheme = schemeOf(value);
  // A relative or protocol relative address stays on http or https.
  if (scheme === null) return true;
  if (scheme === "http" || scheme === "https" || scheme === "cid") return true;
  if ((scheme === "mailto" || scheme === "tel") && attr === "href") return true;
  if (scheme === "data") return attr !== "href" && /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(decodeEntities(value));
  return false;
}

/** A style with nothing that could fetch or run something, or null when it had to go. */
export function safeStyle(css: string): string | null {
  const plain = decodeEntities(css)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex: string) => String.fromCodePoint(Math.min(parseInt(hex, 16) || 0x20, 0x10ffff)))
    .replace(/\\/g, "");
  if (/expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding|@import/i.test(plain)) return null;
  for (const m of plain.matchAll(/url\s*\(\s*(['"]?)([^'")]*)\1\s*\)/gi)) {
    if ((m[2] ?? "").includes("{{")) {
      if (!safeVariableUrl((m[2] ?? "").trim(), "src")) return null;
      continue;
    }
    const scheme = schemeOf(m[2] ?? "");
    const ok = scheme === "http" || scheme === "https" || scheme === "cid" || (scheme === "data" && /^data:image\/(png|jpe?g|gif|webp)/i.test(m[2] ?? "")) || scheme === null;
    if (!ok) return null;
  }
  return css;
}

/** A CSS name with its escapes decoded: `\69mport` is `import`. */
const cssUnescape = (s: string) => s.replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex: string) => String.fromCodePoint(Math.min(parseInt(hex, 16) || 0x20, 0x10ffff))).replace(/\\(.)/g, "$1");

/** An at rule's name, escapes and all, and the rest of its statement. */
const AT_RULE = /@((?:[a-z0-9_-]|\\[0-9a-f]{1,6}\s?|\\[^\n\r\f0-9a-f])+)[^;{}]*;?/gi;

/** A <style> block's text with each @import and unsafe rule taken out. */
function cleanStyleBlock(css: string, note: (what: string) => void): string {
  // Escapes are decoded before the test, so `@\69mport` is seen as the
  // @import it is. A real email never escapes an at rule's name, so any
  // that does goes too.
  let out = css.replace(AT_RULE, (whole, name: string) => {
    if (cssUnescape(name).toLowerCase() === "import") {
      note("an @import");
      return "";
    }
    if (name.includes("\\")) {
      note("an escaped at rule");
      return "";
    }
    return whole;
  });
  out = out.replace(/@import[^;]*;?/gi, () => {
    note("an @import");
    return "";
  });
  // A rule that would fetch or run something goes, rule by rule.
  out = out.replace(/[^{}]*\{[^{}]*\}/g, (rule) => {
    if (safeStyle(rule) !== null) return rule;
    note("an unsafe style rule");
    return "";
  });
  return out.replace(/<\/style/gi, "");
}

interface Attr {
  name: string;
  value: string | null;
}

/** Reads a tag's attributes, quotes honoured. */
function readAttrs(src: string): Attr[] {
  const attrs: Attr[] = [];
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const m of src.matchAll(re)) attrs.push({ name: m[1]!.toLowerCase(), value: m[2] ?? m[3] ?? m[4] ?? null });
  return attrs;
}

const escAttr = (v: string) => v.replace(/&(?!(?:#x?[0-9a-f]+|[a-z]+);)/gi, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Finds where a tag that starts at `i` (on its "<") ends, quotes honoured; -1 if it never does. */
function tagEnd(html: string, i: number): number {
  let quote: string | null = null;
  for (let j = i + 1; j < html.length; j += 1) {
    const c = html[j];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      // A quote opens only inside an attribute value, after "=".
      if (/=\s*$/.test(html.slice(Math.max(i, j - 8), j))) quote = c;
    } else if (c === ">") return j;
  }
  return -1;
}

export function sanitizeEmailHtml(input: string): Cleaned {
  const counts = new Map<string, number>();
  const note = (what: string) => counts.set(what, (counts.get(what) ?? 0) + 1);
  const html = clean(String(input ?? ""), note);
  return { html, removed: [...counts.entries()].map(([what, n]) => (n > 1 ? `${what} (${n})` : what)) };
}

function clean(html: string, note: (what: string) => void): string {
  let out = "";
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, lt);
    i = lt;

    // Comments: Outlook's conditional ones stay with their insides cleaned; the rest go.
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      const body = end < 0 ? html.slice(i + 4) : html.slice(i + 4, end);
      i = end < 0 ? html.length : end + 3;
      const cond = /^\[if [^\]]{1,60}\]>([\s\S]*)<!\[endif\]$/i.exec(body);
      if (cond) out += `<!--[if ${/^\[if ([^\]]{1,60})\]/i.exec(body)![1]!.replace(/[<>]/g, "")}]>${clean(cond[1]!, note)}<![endif]-->`;
      else if (/^\[if [^\]]{1,60}\]>(?:<!)?$/i.test(body.trim()) || /^<!\[endif\]$/i.test(body.trim())) out += `<!--${body}-->`;
      continue;
    }
    // <!doctype ...> stays; other <! and <? declarations go.
    if (html[i + 1] === "!" || html[i + 1] === "?") {
      const end = html.indexOf(">", i);
      const decl = end < 0 ? html.slice(i) : html.slice(i, end + 1);
      if (/^<!doctype\s+html[^<>]*>$/i.test(decl)) out += decl;
      else if (/^<!\[endif\]>$/i.test(decl) || /^<!\[if [^\]]{1,60}\]>$/i.test(decl)) out += decl;
      i = end < 0 ? html.length : end + 1;
      continue;
    }

    const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/.exec(html.slice(i, i + 80));
    if (!m) {
      out += "&lt;";
      i += 1;
      continue;
    }
    const end = tagEnd(html, i);
    if (end < 0) {
      // A tag that never closes is text.
      out += html.slice(i).replace(/</g, "&lt;");
      break;
    }
    const closing = m[1] === "/";
    const name = m[2]!.toLowerCase();
    const inner = html.slice(i + m[0].length, end);
    i = end + 1;

    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing) {
        note(`${name === "svg" || name === "math" ? name.toUpperCase() : name} tag`);
        if (!inner.trim().endsWith("/")) {
          // Skip to the matching end tag (raw text elements end at the first one).
          const close = new RegExp(`</${name}\\s*>`, "i");
          if (RAW_TEXT.has(name)) {
            const at = html.slice(i).search(close);
            i = at < 0 ? html.length : i + at + html.slice(i + at).indexOf(">") + 1;
          } else {
            let depth = 1;
            const re = new RegExp(`<(/?)${name}\\b[^>]*>`, "gi");
            re.lastIndex = i;
            let hit: RegExpExecArray | null = null;
            while (depth > 0 && (hit = re.exec(html))) depth += hit[1] ? -1 : 1;
            i = depth > 0 || !hit ? html.length : re.lastIndex;
          }
        }
      }
      continue;
    }
    if (DROP_TAG.has(name)) {
      if (!closing) note(name === "link" ? "external CSS" : `${name} tag`);
      continue;
    }
    if (closing) {
      out += `</${name}>`;
      continue;
    }

    const kept: string[] = [];
    for (const a of readAttrs(inner)) {
      if (/^on/.test(a.name)) {
        note("event handler");
        continue;
      }
      if (DROP_ATTRS.has(a.name)) {
        if (a.name === "http-equiv" && /^content-type$/i.test(a.value ?? "")) {
          kept.push(`http-equiv="Content-Type"`);
          continue;
        }
        note(`${a.name} attribute`);
        continue;
      }
      if (a.value === null) {
        kept.push(a.name);
        continue;
      }
      if (URL_ATTRS.has(a.name) && !safeUrl(a.value, a.name)) {
        note(schemeOf(a.value) === "javascript" ? "javascript: link" : "unsafe link");
        continue;
      }
      if (a.name === "style") {
        const css = safeStyle(a.value);
        if (css === null) {
          note("unsafe style");
          continue;
        }
      }
      kept.push(`${a.name}="${escAttr(a.value)}"`);
    }
    const selfClose = /\/\s*$/.test(inner) && VOID.has(name);
    out += `<${name}${kept.length ? ` ${kept.join(" ")}` : ""}${selfClose ? " /" : ""}>`;

    if (name === "style" || name === "title") {
      const close = html.slice(i).search(new RegExp(`</${name}\\s*>`, "i"));
      const text = close < 0 ? html.slice(i) : html.slice(i, i + close);
      i = close < 0 ? html.length : i + close + html.slice(i + close).indexOf(">") + 1;
      out += name === "style" ? cleanStyleBlock(text, note) : text.replace(/</g, "&lt;");
      out += `</${name}>`;
    }
  }
  return out;
}
