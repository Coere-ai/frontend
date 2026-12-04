"use client";

import { marked, type Token, type Tokens } from "marked";
import type { ReactNode } from "react";

import { entryByHref, pageLabel } from "../metrics/registry";
import { safeAdminHref } from "../metrics/jump";

/**
 * The assistant's Markdown, drawn as React elements from marked's tokens.
 * No HTML ever reaches the page: raw HTML in an answer shows as its text,
 * and React escapes every string. A link to one of the panel's pages is a
 * button that goes there and lights the spot; any other link is plain text,
 * so an answer can never send the admin off the site.
 */

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m] ?? m);

/** A panel link's words when the model gave none of its own. */
export function linkLabel(href: string): string {
  const e = entryByHref(href);
  if (e) return e.kind === "page" ? e.label : `${e.label} on ${pageLabel(e.page)}`;
  return href.startsWith("/admin/users/") ? "Account page" : href;
}

export function PanelLink({ href, children, onGo }: { href: string; children: ReactNode; onGo: (href: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onGo(href)}
      className="mx-0.5 inline-flex items-center gap-1 rounded-md border px-1.5 py-px align-baseline text-[12.5px] text-[color:var(--color-ink)] transition-colors hover:bg-[color:var(--color-canvas-soft)]"
      style={{ borderColor: "var(--color-border)", background: "var(--color-raised)" }}
    >
      {children}
      <span aria-hidden="true" className="text-[color:var(--color-muted)]">
        ›
      </span>
    </button>
  );
}

function inline(tokens: Token[] | undefined, onGo: (href: string) => void, key = ""): ReactNode[] {
  return (tokens ?? []).map((t, i) => {
    const k = `${key}${i}`;
    switch (t.type) {
      case "strong":
        return <strong key={k} className="font-medium text-[color:var(--color-ink)]">{inline((t as Tokens.Strong).tokens, onGo, k)}</strong>;
      case "em":
        return <em key={k}>{inline((t as Tokens.Em).tokens, onGo, k)}</em>;
      case "codespan":
        return (
          <code key={k} className="rounded px-1 font-mono text-[12px]" style={{ background: "var(--color-raised)" }}>
            {decode((t as Tokens.Codespan).text)}
          </code>
        );
      case "br":
        return <br key={k} />;
      case "del":
        return <span key={k}>{inline((t as Tokens.Del).tokens, onGo, k)}</span>;
      case "link": {
        const l = t as Tokens.Link;
        const href = l.href.trim();
        if (safeAdminHref(href)) {
          const words = inline(l.tokens, onGo, k);
          return (
            <PanelLink key={k} href={href} onGo={onGo}>
              {words.length ? words : linkLabel(href)}
            </PanelLink>
          );
        }
        return <span key={k}>{inline(l.tokens, onGo, k)}</span>;
      }
      case "text": {
        const tx = t as Tokens.Text;
        return tx.tokens ? <span key={k}>{inline(tx.tokens, onGo, k)}</span> : <span key={k}>{decode(tx.text)}</span>;
      }
      case "escape":
        return <span key={k}>{decode((t as Tokens.Escape).text)}</span>;
      default:
        // Raw HTML and anything else shows as the text it was written as.
        return <span key={k}>{decode("text" in t && typeof t.text === "string" ? t.text : t.raw)}</span>;
    }
  });
}

function block(t: Token, i: number, onGo: (href: string) => void): ReactNode {
  const k = `b${i}`;
  switch (t.type) {
    case "space":
      return null;
    case "paragraph":
      return (
        <p key={k} className="my-2 first:mt-0 last:mb-0">
          {inline((t as Tokens.Paragraph).tokens, onGo, k)}
        </p>
      );
    case "heading":
      return (
        <p key={k} className="mt-3 mb-1 font-medium text-[color:var(--color-ink)]">
          {inline((t as Tokens.Heading).tokens, onGo, k)}
        </p>
      );
    case "list": {
      const l = t as Tokens.List;
      const items = l.items.map((it, j) => (
        <li key={`${k}-${j}`} className="my-1">
          {it.tokens.map((c, n) => (c.type === "text" ? <span key={n}>{inline((c as Tokens.Text).tokens ?? [c], onGo, `${k}-${j}-${n}`)}</span> : block(c, n, onGo)))}
        </li>
      ));
      return l.ordered ? (
        <ol key={k} className="my-2 list-decimal space-y-0.5 pl-5">
          {items}
        </ol>
      ) : (
        <ul key={k} className="my-2 list-disc space-y-0.5 pl-5">
          {items}
        </ul>
      );
    }
    case "code":
      return (
        <pre key={k} className="my-2 overflow-x-auto rounded-lg p-3 font-mono text-[12px]" style={{ background: "var(--color-raised)" }}>
          {(t as Tokens.Code).text}
        </pre>
      );
    case "blockquote":
      return (
        <blockquote key={k} className="my-2 border-l-2 pl-3 text-[color:var(--color-muted)]" style={{ borderColor: "var(--color-border)" }}>
          {(t as Tokens.Blockquote).tokens.map((c, n) => block(c, n, onGo))}
        </blockquote>
      );
    case "table": {
      const tb = t as Tokens.Table;
      return (
        <div key={k} className="my-2 overflow-x-auto rounded-lg border" style={{ borderColor: "var(--color-border)" }}>
          <table className="w-full text-[12.5px]">
            <thead>
              <tr>
                {tb.header.map((h, j) => (
                  <th key={j} className={`px-2.5 py-1.5 font-normal text-[color:var(--color-muted)] ${j ? "text-right" : "text-left"}`}>
                    {inline(h.tokens, onGo, `${k}h${j}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tb.rows.map((r, ri) => (
                <tr key={ri} className="border-t" style={{ borderColor: "var(--color-rule-subtle)" }}>
                  {r.map((c, j) => (
                    <td key={j} className={`px-2.5 py-1.5 ${j ? "text-right tabular-nums" : "text-left"}`}>
                      {inline(c.tokens, onGo, `${k}r${ri}c${j}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case "hr":
      return <hr key={k} className="my-3" style={{ borderColor: "var(--color-border)" }} />;
    default:
      return (
        <p key={k} className="my-2">
          {decode(t.raw)}
        </p>
      );
  }
}

export function Markdown({ text, onGo }: { text: string; onGo: (href: string) => void }) {
  const tokens = marked.lexer(text, { gfm: true, breaks: false });
  return <>{tokens.map((t, i) => block(t, i, onGo))}</>;
}
