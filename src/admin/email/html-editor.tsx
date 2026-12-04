"use client";

import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { html } from "@codemirror/lang-html";
import { bracketMatching, foldGutter, HighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useRef } from "react";

/**
 * The template's HTML in CodeMirror 6, drawn in the panel's dark tokens with
 * line numbers, folding, bracket matching, history and Tab to indent. Loaded
 * with next/dynamic from the Templates tab only, so no other page carries
 * it. `insert` puts text at the caret, for the image bank's Insert.
 */

export interface HtmlEditorHandle {
  insert(text: string): void;
  focus(): void;
}

const highlight = HighlightStyle.define([
  { tag: [t.tagName, t.angleBracket], color: "#8f9cff" },
  { tag: t.attributeName, color: "#c9a7ff" },
  { tag: [t.attributeValue, t.string], color: "#9fd8b4" },
  { tag: t.comment, color: "#6f7394", fontStyle: "italic" },
  { tag: [t.keyword, t.propertyName], color: "#7fc8f8" },
  { tag: [t.number, t.color, t.unit], color: "#f2c37e" },
  { tag: t.processingInstruction, color: "#6f7394" },
  { tag: t.invalid, color: "#ff8f8f" },
]);

const theme = EditorView.theme(
  {
    "&": { height: "100%", fontSize: "12.5px", backgroundColor: "transparent", color: "var(--color-ink)" },
    ".cm-scroller": { fontFamily: "var(--font-geist-mono, ui-monospace), ui-monospace, SFMono-Regular, Menlo, monospace", lineHeight: "1.6" },
    ".cm-content": { padding: "12px 0", caretColor: "var(--color-ink)" },
    ".cm-gutters": { backgroundColor: "transparent", color: "var(--color-muted-soft)", border: "none", paddingLeft: "6px" },
    ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--color-raised) 70%, transparent)" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--color-muted)" },
    "&.cm-focused": { outline: "none" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "rgba(82, 103, 247, 0.32) !important" },
    ".cm-cursor": { borderLeftColor: "var(--color-ink)" },
    ".cm-foldGutter span": { color: "var(--color-muted-soft)" },
    ".cm-matchingBracket": { backgroundColor: "rgba(143, 156, 255, 0.18)", outline: "none" },
  },
  { dark: true },
);

export function HtmlEditor({
  value,
  onChange,
  label,
  readOnly = false,
  onReady,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  readOnly?: boolean;
  /** Called with the editor's handle once it is on screen, and with null when it goes (a plain prop, since next/dynamic wraps the component). */
  onReady?: (handle: HtmlEditorHandle | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const change = useRef(onChange);
  useEffect(() => {
    change.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          foldGutter(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          highlightActiveLine(),
          html({ autoCloseTags: true }),
          syntaxHighlighting(highlight),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.lineWrapping,
          EditorState.readOnly.of(readOnly),
          EditorView.contentAttributes.of({ "aria-label": label }),
          theme,
          EditorView.updateListener.of((u) => {
            if (u.docChanged) change.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // The editor is made once; later values arrive through the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly]);

  // A value from outside (another template opened, a starter picked) replaces the text.
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);

  useEffect(() => {
    if (!onReady) return;
    onReady({
      insert(text: string) {
        const v = view.current;
        if (!v) return;
        const { from, to } = v.state.selection.main;
        v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
        v.focus();
      },
      focus: () => view.current?.focus(),
    });
    return () => onReady(null);
  }, [onReady]);

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}
