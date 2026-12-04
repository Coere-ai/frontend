"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { deleteTemplate, saveTemplate, sendTemplateCheck } from "@/app/(app)/admin/email/campaign-actions";
import type { AdminResult } from "@/lib/admin/action";
import { htmlToText } from "@/lib/email/campaign/plain-text";
import { sanitizeEmailHtml } from "@/lib/email/campaign/sanitize";
import { STARTERS } from "@/lib/email/campaign/starters";
import { VARIABLES } from "@/lib/email/campaign/variables";
import type { StudioPayload } from "@/lib/email/campaign/studio";
import { ago } from "@/lib/dashboard/format";
import { Segmented } from "@/stats/panel/ui";

import { Button, fieldClass, fieldStyle, Label, Status } from "../controls";
import { useAdminData } from "../use-admin-data";

import { copyText, ImageBank } from "./image-bank";
import type { HtmlEditorHandle } from "./html-editor";
import { EmailPreview } from "./preview";
import { PromptBox } from "./prompt-box";

/**
 * The Templates tab: the admin's templates and the site's own emails on the
 * left, and the editor: name, subject and preheader, the HTML in CodeMirror
 * beside a live preview, and under them the image bank, the variables, the
 * prompt for your own AI and the plain text. Save cleans the HTML on the
 * server and says what it took out; Send a check to me sends one copy.
 */

const HtmlEditor = dynamic(() => import("./html-editor").then((m) => m.HtmlEditor), {
  ssr: false,
  loading: () => <p className="p-4 text-[12px] text-[color:var(--color-muted)]">Loading the editor…</p>,
});

interface ListPayload {
  needsMigration: boolean;
  templates: { id: string; name: string; subject: string; preheader: string | null; updatedAt: string }[];
  builtIn: { id: string; name: string; subject: string; line: string }[];
}

interface Draft {
  id: string | null;
  name: string;
  subject: string;
  preheader: string;
  html: string;
  text: string;
  readOnly: boolean;
}

const fromStarter = (i: number): Draft => {
  const s = STARTERS[i] ?? STARTERS[0]!;
  return { id: null, name: s.name, subject: s.subject, preheader: s.preheader, html: s.html, text: "", readOnly: false };
};

const TOOLS = [
  { value: "images", label: "Images" },
  { value: "variables", label: "Variables" },
  { value: "prompt", label: "Prompt for your AI" },
  { value: "text", label: "Plain text" },
];

const muted = "text-[12px] text-[color:var(--color-muted)]";

function ListButton({ on, title, line, onClick }: { on: boolean; title: string; line: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={on ? "true" : undefined}
      className="w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-[color:var(--color-canvas-soft)]"
      style={on ? { background: "var(--color-raised)", boxShadow: "inset 0 1px 0 var(--color-highlight), 0 0 0 1px var(--color-border)" } : undefined}
    >
      <span className="block truncate text-[13px] text-[color:var(--color-ink)]">{title}</span>
      <span className="mt-0.5 block truncate text-[12px] text-[color:var(--color-muted)]">{line}</span>
    </button>
  );
}

export function TemplatesTab({ studio, onSendTemplate }: { studio: StudioPayload | null; onSendTemplate: (id: string) => void }) {
  const list = useAdminData<ListPayload>("/api/admin/email/templates", { poll: false });
  const [picked, setPicked] = useState<string>("new");
  const [draft, setDraft] = useState<Draft>(() => fromStarter(0));
  const [saved, setSaved] = useState<string>(() => JSON.stringify(fromStarter(0)));
  const [tool, setTool] = useState("images");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkTo, setCheckTo] = useState("");
  const editor = useRef<HtmlEditorHandle | null>(null);
  const onEditor = useCallback((h: HtmlEditorHandle | null) => {
    editor.current = h;
  }, []);

  const dirty = JSON.stringify(draft) !== saved;
  const set = useCallback(<K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v })), []);
  const onHtml = useCallback((v: string) => set("html", v), [set]);

  // The first saved template opens on its own once the list is in.
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !list.data) return;
    opened.current = true;
    const first = list.data.templates[0];
    if (first) void open(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data]);

  async function open(id: string) {
    if (dirty && !window.confirm("Leave this template? Changes not saved are lost.")) return;
    setMessage(null);
    const res = await fetch(`/api/admin/email/templates/${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
    const t = (await res?.json().catch(() => null)) as (Draft & { text: string | null; preheader: string | null; error?: string }) | null;
    if (!res?.ok || !t || t.error) {
      setMessage(t?.error ?? "Could not open that template.");
      return;
    }
    const d: Draft = { id: t.readOnly ? null : t.id, name: t.name, subject: t.subject, preheader: t.preheader ?? "", html: t.html, text: t.text ?? "", readOnly: Boolean(t.readOnly) };
    setPicked(id);
    setDraft(d);
    setSaved(JSON.stringify(d));
  }

  function startNew(i: number) {
    if (dirty && !window.confirm("Start a new template? Changes not saved are lost.")) return;
    const d = fromStarter(i);
    setPicked("new");
    setDraft(d);
    setSaved(JSON.stringify({ ...d, html: "" }));
    setMessage(null);
  }

  async function run(act: () => Promise<AdminResult>, after?: (r: AdminResult) => void) {
    setBusy(true);
    const r = await act().catch((): AdminResult => ({ ok: false, error: "That did not reach the server. Try again." }));
    setBusy(false);
    setMessage(r.ok ? r.notice : r.error);
    after?.(r);
  }

  const payload = () => ({ id: draft.id, name: draft.name, subject: draft.subject, preheader: draft.preheader, html: draft.html, text: draft.text });
  const removed = useMemo(() => sanitizeEmailHtml(draft.html).removed, [draft.html]);
  const madeText = useMemo(() => htmlToText(sanitizeEmailHtml(draft.html).html), [draft.html]);
  const postal = studio?.postalAddress ?? "";
  const readOnly = draft.readOnly;
  const needsMigration = list.data?.needsMigration ?? studio?.migrated === false;

  return (
    <div className="grid gap-6 xl:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="min-w-0 space-y-5">
        <div className="space-y-2">
          <p className="px-1 text-[12px] text-[color:var(--color-muted)]">Your templates</p>
          <div className="space-y-1">
            {(list.data?.templates ?? []).map((t) => (
              <ListButton key={t.id} on={picked === t.id} title={t.name} line={`Changed ${ago(t.updatedAt)}`} onClick={() => void open(t.id)} />
            ))}
            {list.data && list.data.templates.length === 0 ? <p className={`px-3 py-2 ${muted}`}>None yet. Start from one below.</p> : null}
          </div>
        </div>
        <div className="space-y-2">
          <p className="px-1 text-[12px] text-[color:var(--color-muted)]">New template</p>
          <div className="space-y-1">
            {STARTERS.map((s, i) => (
              <ListButton key={s.id} on={picked === "new" && draft.name === s.name && !draft.id} title={`From ${s.name}`} line={s.subject.replace(/\{\{[^}]+\}\}/g, "…")} onClick={() => startNew(i)} />
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <p className="px-1 text-[12px] text-[color:var(--color-muted)]">Sent by the site, read only</p>
          <div className="space-y-1">
            {(list.data?.builtIn ?? []).map((t) => (
              <ListButton key={t.id} on={picked === t.id} title={t.name} line={t.line} onClick={() => void open(t.id)} />
            ))}
          </div>
        </div>
      </aside>

      <div className="min-w-0 space-y-5">
        {needsMigration ? (
          <p role="note" className="rounded-xl border p-4 text-[13px] text-[color:var(--color-ink)]" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
            Saving templates turns on once migration 20261211000000_admin_round has run. You can still write and preview here.
          </p>
        ) : null}

        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div>
            <Label htmlFor="tpl-name">Name</Label>
            <input id="tpl-name" value={draft.name} readOnly={readOnly} maxLength={80} onChange={(e) => set("name", e.target.value)} className={fieldClass} style={fieldStyle} />
          </div>
          <div>
            <Label htmlFor="tpl-subject">Subject</Label>
            <input id="tpl-subject" value={draft.subject} readOnly={readOnly} maxLength={200} onChange={(e) => set("subject", e.target.value)} className={fieldClass} style={fieldStyle} />
          </div>
          <div className="md:col-span-2">
            <Label htmlFor="tpl-preheader">Preheader, the line mail apps show after the subject</Label>
            <input id="tpl-preheader" value={draft.preheader} readOnly={readOnly} maxLength={200} onChange={(e) => set("preheader", e.target.value)} className={fieldClass} style={fieldStyle} />
          </div>
        </div>

        <div className="grid gap-4 2xl:grid-cols-2">
          <section aria-label="HTML" className="flex min-w-0 flex-col">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-[13px] text-[color:var(--color-muted)]">HTML</h3>
              <span className="text-[12px] text-[color:var(--color-muted-soft)] tabular-nums">{(new Blob([draft.html]).size / 1024).toFixed(1)} KB</span>
            </div>
            <div className="h-[560px] overflow-hidden rounded-xl border 2xl:h-[812px]" style={{ borderColor: "var(--color-border)", background: "var(--color-sidebar)" }}>
              <HtmlEditor key={`${picked}-${readOnly}`} value={draft.html} onChange={onHtml} label="Template HTML" readOnly={readOnly} onReady={onEditor} />
            </div>
            {removed.length ? <p className="mt-2 text-[12px] text-[color:var(--color-muted)]">Coere takes these out before saving and sending: {removed.join(", ")}.</p> : null}
          </section>
          <section aria-label="Preview" className="min-w-0">
            <h3 className="mb-2 text-[13px] text-[color:var(--color-muted)]">Preview for Maya, a sample recipient</h3>
            <EmailPreview subject={draft.subject} preheader={draft.preheader} html={draft.html} postal={postal} height={640} />
          </section>
        </div>

        <div className="flex flex-wrap items-end gap-3 rounded-xl border p-4" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
          {readOnly ? (
            <p className={muted}>The site sends this email on its own. It changes with the code, in src/lib/email/templates.ts.</p>
          ) : (
            <>
              <Button type="button" strong disabled={busy || needsMigration || (!dirty && Boolean(draft.id))} onClick={() => void run(() => saveTemplate(payload()), (r) => {
                if (r.ok && r.id) {
                  const d = { ...draft, id: r.id };
                  setDraft(d);
                  setSaved(JSON.stringify(d));
                  setPicked(r.id);
                  list.reload();
                }
              })}>
                {busy ? "Working" : draft.id ? (dirty ? "Save changes" : "Saved") : "Save template"}
              </Button>
              {draft.id ? (
                <Button type="button" disabled={busy || dirty} onClick={() => onSendTemplate(draft.id!)}>
                  Send to a list
                </Button>
              ) : null}
              <div className="flex min-w-[260px] flex-1 flex-wrap items-end gap-2 sm:justify-end">
                <div className="min-w-[200px] flex-1 sm:max-w-[280px]">
                  <Label htmlFor="tpl-check">Send a check to me</Label>
                  <input id="tpl-check" type="email" autoComplete="email" placeholder="you@coere.ai" value={checkTo} onChange={(e) => setCheckTo(e.target.value)} className={fieldClass} style={fieldStyle} />
                </div>
                <Button type="button" disabled={busy || !checkTo || studio?.mode === "off"} onClick={() => void run(() => sendTemplateCheck(payload(), checkTo))}>
                  Send check
                </Button>
                {draft.id ? (
                  <Button type="button" disabled={busy} onClick={() => {
                    if (!window.confirm(`Delete the template ${draft.name}? Campaigns already sent keep their own copy.`)) return;
                    void run(() => deleteTemplate(draft.id), (r) => {
                      if (r.ok) {
                        const d = fromStarter(0);
                        setDraft(d);
                        setSaved(JSON.stringify(d));
                        setPicked("new");
                        list.reload();
                      }
                    });
                  }}>
                    Delete
                  </Button>
                ) : null}
              </div>
            </>
          )}
          <div className="basis-full">
            <Status text={message} />
          </div>
        </div>

        <section id="email-template-tools" aria-label="Template tools" className="admin-anchor space-y-3">
          <Segmented value={tool} onChange={setTool} options={TOOLS} />
          {tool === "images" ? (
            <div className="space-y-2">
              <p className={muted}>Pictures served from www.coere.ai/email, drawn at twice their size for sharp screens. Insert puts an image tag with its size and alt text where the cursor is.</p>
              <ImageBank onInsert={readOnly ? undefined : (tag) => editor.current?.insert(tag)} />
            </div>
          ) : null}
          {tool === "variables" ? <Variables onInsert={readOnly ? undefined : (v) => editor.current?.insert(v)} /> : null}
          {tool === "prompt" ? <PromptBox /> : null}
          {tool === "text" ? (
            <div className="space-y-2">
              <Label htmlFor="tpl-text">The plain text part. Leave it empty and Coere makes it from the HTML, as shown.</Label>
              <textarea
                id="tpl-text"
                value={draft.text}
                readOnly={readOnly}
                onChange={(e) => set("text", e.target.value)}
                placeholder={madeText}
                rows={14}
                className={`${fieldClass} font-mono leading-relaxed`}
                style={fieldStyle}
              />
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}

function Variables({ onInsert }: { onInsert?: (v: string) => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="overflow-hidden rounded-xl border" style={{ borderColor: "var(--color-border)", background: "var(--color-surface)" }}>
      <ul>
        {VARIABLES.map((v, i) => {
          const tag = v.name === "first_name" ? "{{first_name|there}}" : `{{${v.name}}}`;
          return (
            <li key={v.name} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${i ? "border-t" : ""}`} style={{ borderColor: "var(--color-rule-subtle)" }}>
              <code className="w-48 shrink-0 font-mono text-[12px] text-[color:var(--color-ink)]">{tag}</code>
              <span className="min-w-[200px] flex-1 text-[12px] text-[color:var(--color-muted)]">{v.line}</span>
              <span className="flex gap-2">
                <button
                  type="button"
                  className="rounded-md border px-2 py-1 text-[12px] transition-colors hover:bg-[color:var(--color-raised)]"
                  style={{ borderColor: "var(--color-border)", color: "var(--color-ink)", background: "var(--color-canvas-soft)" }}
                  onClick={async () => {
                    if (await copyText(tag)) setCopied(v.name);
                  }}
                >
                  {copied === v.name ? "Copied" : "Copy"}
                </button>
                {onInsert ? (
                  <button
                    type="button"
                    className="rounded-md border px-2 py-1 text-[12px] transition-colors hover:bg-[color:var(--color-raised)]"
                    style={{ borderColor: "var(--color-border)", color: "var(--color-ink)", background: "var(--color-canvas-soft)" }}
                    onClick={() => onInsert(tag)}
                  >
                    Insert
                  </button>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
