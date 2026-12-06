/**
 * The assistant's email tools (docs/admin.md, Emails): read the templates,
 * read one, count an audience, and three that change something only through
 * an approval card: save a template, send a check copy, and send a
 * campaign. The card shows exactly what would happen; nothing is saved or
 * sent until the admin clicks Allow, and Allow runs the Email page's own
 * server actions with the admin's session.
 *
 * - A draft card shows the cleaned HTML in the same sandboxed preview the
 *   Templates tab uses, and lists every host its links go to and its images
 *   load from. An assistant drafted template may load images only from the
 *   email image bank (https://www.coere.ai/email/...); any other is refused.
 * - A campaign card states the count, the audience, who is left out and,
 *   for a pasted list, its first 5 addresses masked. A send past 50
 *   addresses needs SEND typed on the card by the admin: the proposal never
 *   fills it in. The card's count goes to startCampaign, which refuses if
 *   the audience it builds again is larger.
 *
 * The readers are handed in (EmailToolDeps), so the tests drive every tool
 * with stand ins. No server import here.
 */

import type Anthropic from "@anthropic-ai/sdk";

import { addressesIn, hostsOf, offBankImages, OWN_HOST } from "@/lib/email/campaign/addresses";
import { audienceLabel, CONFIRM_OVER, CONFIRM_WORD, readAudience, type AudienceSpec } from "@/lib/email/campaign/audience";
import { EMAIL_IMAGE_BASE, EMAIL_IMAGES } from "@/lib/email/campaign/images";
import { readTemplateInput } from "@/lib/email/campaign/input";
import { sanitizeEmailHtml } from "@/lib/email/campaign/sanitize";
import { VARIABLES } from "@/lib/email/campaign/variables";

import type { Proposal } from "./protocol";
import { redactText, toolJson } from "./redact";

export interface EmailTemplateSummary {
  id: string;
  name: string;
  subject: string;
  preheader: string | null;
  updatedAt: string;
}

export interface EmailTemplateFull extends EmailTemplateSummary {
  html: string;
  text: string | null;
}

export interface EmailAudienceCount {
  label: string;
  count: number;
  excluded: { suppressed: number; duplicate: number; noEmail: number; suspended: number };
  excludedTotal: number;
  capped: boolean;
  /** The first recipients, each address already masked (sampleOf). */
  sample?: { email: string; firstName: string | null }[];
}

export interface EmailToolDeps {
  /** Null before the campaign migration has run. */
  templates(): Promise<EmailTemplateSummary[] | null>;
  template(id: string): Promise<EmailTemplateFull | null>;
  audience(spec: AudienceSpec): Promise<EmailAudienceCount>;
  setup(): Promise<{ mode: "resend" | "sink" | "off"; from: string | null; postalAddress: string; canSign: boolean; migrated: boolean; plans: { id: string; name: string }[] }>;
}

export type EmailOutcome = { kind: "result"; content: string; isError?: boolean } | { kind: "proposal"; proposal: Omit<Proposal, "toolUseId"> };

type Schema = Anthropic.Beta.BetaTool["input_schema"];
const str = (description: string, extra: Record<string, unknown> = {}) => ({ type: "string", description, ...extra });
const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): Anthropic.Beta.BetaTool => ({
  name,
  description,
  input_schema: { type: "object", properties, required, additionalProperties: false } as Schema,
  eager_input_streaming: true,
});

const AUDIENCE = {
  type: "object",
  description: "Who it goes to. kind waitlist (list all, developers, connect or teams), accounts (plan, an optional plan id; verified_only), invites (people who used a personal invite), or pasted (addresses, up to 500).",
  properties: {
    kind: str("The audience.", { enum: ["waitlist", "accounts", "invites", "pasted"] }),
    list: str("For waitlist: which list. all unless asked.", { enum: ["all", "developers", "connect", "teams"] }),
    plan: str("For accounts: a plan id such as free, premium, ultra or team. Leave out for every plan."),
    verified_only: { type: "boolean", description: "For accounts: only accounts with a verified email. True unless asked." },
    addresses: { type: "array", items: { type: "string" }, description: "For pasted: the addresses, up to 500." },
  },
  required: ["kind"],
  additionalProperties: false,
};

export const EMAIL_READ_TOOLS = ["list_email_templates", "read_email_template", "preview_email_audience"] as const;
export const EMAIL_ACT_TOOLS = ["draft_email_template", "send_email_check", "send_email_campaign"] as const;

export const EMAIL_TOOLS: Anthropic.Beta.BetaTool[] = [
  tool("list_email_templates", "List the admin's email templates on the Email page, newest change first: id, name, subject and preheader.", {}),
  tool("read_email_template", "Read one email template whole: its subject, preheader, HTML and plain text, and the images and variables an email may use.", {
    template_id: str("The template's id from list_email_templates."),
  }, ["template_id"]),
  tool("preview_email_audience", "Count who an audience reaches after Coere leaves out unsubscribed, bounced, spam reported, duplicate and suspended addresses. Changes nothing.", {
    audience: AUDIENCE,
  }, ["audience"]),
  tool(
    "draft_email_template",
    `Ask to save an email template, new (no template_id) or a change to one. Shows the admin an approval card; nothing is saved unless the admin clicks Allow. Write email safe HTML: tables 600 pixels wide, inline styles, no scripts, images only from the bank (${EMAIL_IMAGES.map((i) => i.url).join(", ")}), and {{unsubscribe_url}} and {{postal_address}} in the footer. Variables: ${VARIABLES.map((v) => `{{${v.name}}}`).join(", ")}.`,
    {
      template_id: str("Only to change a template: its id."),
      name: str("The template's name, under 80 characters."),
      subject: str("The subject line, under 200 characters."),
      preheader: str("The line mail apps show after the subject, under 200 characters."),
      html: str("The whole HTML, from <!doctype html> to </html>."),
      text: str("The plain text part. Leave out to have it made from the HTML."),
    },
    ["name", "subject", "html"],
  ),
  tool("send_email_check", "Ask to send one check copy of a saved template to an address the admin gave, with the first name blank. Shows an approval card; nothing is sent unless the admin clicks Allow.", {
    template_id: str("The template's id."),
    to: str("The address the admin asked for the check to go to."),
  }, ["template_id", "to"]),
  tool(
    "send_email_campaign",
    "Ask to send a saved template to an audience as a campaign. Shows an approval card with the template, the subject, the audience, the count, who is left out and the sender. Nothing is sent unless the admin clicks Allow. Count the audience with preview_email_audience first.",
    { template_id: str("The template's id."), audience: AUDIENCE },
    ["template_id", "audience"],
  ),
];

const isAct = (name: string) => (EMAIL_ACT_TOOLS as readonly string[]).includes(name);
export const isEmailTool = (name: string): boolean => isAct(name) || (EMAIL_READ_TOOLS as readonly string[]).includes(name);

class Bad extends Error {}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const answer = (v: unknown): EmailOutcome => ({ kind: "result", content: toolJson(v, { maxItems: 40 }) });
const refuse = (message: string): EmailOutcome => ({ kind: "result", content: message, isError: true });
const NEEDS = "Email campaigns need migration 20261211000000_admin_round. Tell the admin to run it (docs/launch.md 4.2).";

function idOf(i: Record<string, unknown>, key: string): string {
  const v = i[key];
  if (typeof v !== "string" || !UUID.test(v.trim())) throw new Bad(`${key} must be a template id from list_email_templates.`);
  return v.trim().toLowerCase();
}

/** The audience from the model's input, in the shape the Send tab and the server take. */
export function audienceFromTool(raw: unknown): AudienceSpec {
  if (!raw || typeof raw !== "object") throw new Bad("audience is required.");
  const a = raw as Record<string, unknown>;
  if (a.kind === "pasted") {
    const list = Array.isArray(a.addresses) ? a.addresses.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
    if (list.length === 0) throw new Bad("A pasted audience needs addresses.");
    return { kind: "pasted", text: list.join("\n") };
  }
  const spec = readAudience({ kind: a.kind, list: a.list ?? "all", plan: a.plan, verifiedOnly: a.verified_only ?? true });
  if (!spec) throw new Bad("That audience is not one Coere knows.");
  return spec;
}

function left(c: EmailAudienceCount): string {
  const parts = [
    [c.excluded.suppressed, "unsubscribed, bounced or marked as spam"],
    [c.excluded.duplicate, "listed twice"],
    [c.excluded.noEmail, "with no address Coere can send to"],
    [c.excluded.suspended, "suspended"],
  ].filter(([n]) => (n as number) > 0);
  return parts.length ? `Left out: ${parts.map(([n, w]) => `${n} ${w}`).join(", ")}.` : "Nobody is left out.";
}

export async function runEmailTool(name: string, raw: unknown, deps: EmailToolDeps): Promise<EmailOutcome> {
  try {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Bad("The input must be an object.");
    const i = raw as Record<string, unknown>;
    switch (name) {
      case "list_email_templates": {
        const t = await deps.templates();
        if (t === null) return refuse(NEEDS);
        return answer({ templates: t.slice(0, 40).map((x) => ({ id: x.id, name: x.name, subject: x.subject, preheader: x.preheader, changed: x.updatedAt.slice(0, 10) })), href: "/admin/email?tab=templates" });
      }
      case "read_email_template": {
        const t = await deps.template(idOf(i, "template_id"));
        if (!t) return refuse("No template has that id. Use list_email_templates.");
        const html = redactText(t.html, { maxString: 24_000 });
        return {
          kind: "result",
          content: JSON.stringify({
            id: t.id,
            name: t.name,
            subject: t.subject,
            preheader: t.preheader,
            html,
            text: t.text ? redactText(t.text, { maxString: 6_000 }) : null,
            images: EMAIL_IMAGES.map((x) => ({ url: x.url, width: x.width, height: x.height, alt: x.alt, use: x.use })),
            variables: VARIABLES.map((v) => `{{${v.name}}}`),
          }),
        };
      }
      case "preview_email_audience": {
        const spec = audienceFromTool(i.audience);
        const c = await deps.audience(spec);
        return answer({ audience: c.label, count: c.count, excludedTotal: c.excludedTotal, excluded: c.excluded, capped: c.capped });
      }
      case "draft_email_template": {
        const id = i.template_id === undefined || i.template_id === "" ? null : idOf(i, "template_id");
        const checked = readTemplateInput({ id, name: i.name, subject: i.subject, preheader: i.preheader, html: i.html, text: i.text });
        if (!checked.ok) return refuse(checked.error);
        const t = checked.value;
        const before = id ? await deps.template(id) : null;
        if (id && !before) return refuse("No template has that id. Leave template_id out to make a new one.");
        const cleaned = sanitizeEmailHtml(t.html);
        const found = addressesIn(cleaned.html);
        const off = offBankImages(found.images);
        if (off.length) {
          return refuse(`Images must come from the email image bank (${EMAIL_IMAGE_BASE}...). Use one of ${EMAIL_IMAGES.map((x) => x.url).join(", ")} in place of ${off.slice(0, 3).map((u) => redactText(u, { maxString: 80 })).join(", ")}.`);
        }
        const kb = (new TextEncoder().encode(t.html).length / 1024).toFixed(1);
        const linkHosts = hostsOf(found.links);
        const setup = await deps.setup().catch(() => null);
        return {
          kind: "proposal",
          proposal: {
            title: before ? `Change the template ${before.name}` : `Save a new template, ${t.name}`,
            lines: [
              `Name: ${t.name}`,
              `Subject: ${t.subject}`,
              ...(t.preheader ? [`Preheader: ${t.preheader}`] : []),
              `HTML: ${kb} KB${cleaned.removed.length ? `. Coere takes out ${cleaned.removed.join(", ")}.` : "."}`,
              linkHosts.length ? `Links go to: ${linkHosts.join(", ")}.` : "No links.",
              found.images.length ? `Images load from: ${OWN_HOST} (the email image bank).` : "No images.",
              t.text ? "With its own plain text." : "The plain text is made from the HTML.",
              "Nothing is sent. The preview below is the cleaned HTML, as the Templates tab shows it.",
            ],
            danger: false,
            preview: { subject: t.subject, preheader: t.preheader ?? "", html: cleaned.html, postal: setup?.postalAddress ?? "" },
            run: { kind: "save_email_template", fields: { id: t.id ?? "", name: t.name, subject: t.subject, preheader: t.preheader ?? "", html: t.html, text: t.text ?? "" } },
            href: "/admin/email?tab=templates",
          },
        };
      }
      case "send_email_check": {
        const id = idOf(i, "template_id");
        const to = typeof i.to === "string" ? i.to.trim().toLowerCase() : "";
        if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(to) || to.length > 254) throw new Bad("to must be one whole email address.");
        const [t, setup] = await Promise.all([deps.template(id), deps.setup()]);
        if (!t) return refuse("No template has that id. Use list_email_templates.");
        if (setup.mode === "off") return refuse("Email is not set up on this site yet, so nothing can be sent.");
        return {
          kind: "proposal",
          proposal: {
            title: `Send a check copy of ${t.name}`,
            lines: [`One email to ${to}, from ${setup.from ?? "the site"}.`, `Subject: [Check] ${t.subject}`, "It carries a working unsubscribe link, as every campaign email does."],
            danger: false,
            run: { kind: "send_email_check", templateId: t.id, to },
            href: "/admin/email?tab=templates",
          },
        };
      }
      case "send_email_campaign": {
        const id = idOf(i, "template_id");
        const spec = audienceFromTool(i.audience);
        const [t, setup] = await Promise.all([deps.template(id), deps.setup()]);
        if (!setup.migrated) return refuse(NEEDS);
        if (!t) return refuse("No template has that id. Use list_email_templates.");
        if (setup.mode === "off") return refuse("Email is not set up on this site yet, so nothing can be sent.");
        if (!setup.canSign) return refuse("Unsubscribe links cannot be signed: SECURITY_SALT is not set. Nothing can be sent.");
        const c = await deps.audience(spec);
        if (c.count === 0) return refuse(`${c.label} reaches nobody after the exclusions. ${left(c)}`);
        const plans = Object.fromEntries(setup.plans.map((p) => [p.id, p.name]));
        const word = c.count > CONFIRM_OVER;
        const first = spec.kind === "pasted" && c.sample?.length ? [`First addresses: ${c.sample.slice(0, 5).map((x) => x.email).join(", ")}.`] : [];
        return {
          kind: "proposal",
          proposal: {
            title: `Send ${t.name} to ${c.count.toLocaleString("en-US")} ${c.count === 1 ? "address" : "addresses"}`,
            lines: [
              `Template: ${t.name}`,
              `Subject: ${t.subject}`,
              `Audience: ${audienceLabel(spec, plans)}, ${c.count.toLocaleString("en-US")} ${c.count === 1 ? "address" : "addresses"}.`,
              ...first,
              left(c),
              `From: ${setup.from ?? "the site"}`,
              setup.postalAddress ? `Postal address: ${setup.postalAddress}` : "No postal address is set. The law in the US and many other places asks for one; set it on the Setup tab first.",
              "It sends in batches while the Email page's Send tab is open. An email that went cannot be called back.",
              ...(word ? [`More than ${CONFIRM_OVER} addresses: type ${CONFIRM_WORD} below to allow it.`] : []),
            ],
            danger: true,
            ...(word ? { typeToConfirm: CONFIRM_WORD } : {}),
            run: { kind: "start_email_campaign", templateId: t.id, audience: spec, count: c.count, confirm: "", noun: "word" },
            href: "/admin/email?tab=send",
          },
        };
      }
      default:
        return refuse(`There is no email tool called ${redactText(name, { maxString: 40 })}.`);
    }
  } catch (err) {
    if (err instanceof Bad) return refuse(JSON.stringify({ INVALID_INPUT: err.message }));
    return refuse("That read failed. Try again in a minute, or tell the admin to look on the Email page.");
  }
}
