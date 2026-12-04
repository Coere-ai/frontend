import { EMAIL_IMAGES, formatBytes } from "./images";
import { VARIABLES } from "./variables";

/**
 * The prompt the admin copies into their own AI to have it write an email
 * for this system (docs/admin.md, Emails): what the email must be, the rules
 * for HTML that mail apps show well, the variables, Coere's colours, type
 * and voice, every image in the bank with its address, size and use, and
 * where the answer goes. `brief` is what the admin wants the email to say,
 * added at the end when given. Pure.
 */
export function aiPrompt(brief = ""): string {
  const images = EMAIL_IMAGES.map(
    (i) => `- ${i.url}\n  Show at width="${i.width}" height="${i.height}" (the file is ${i.fileWidth} by ${i.fileHeight}, ${formatBytes(i.bytes)}). Alt text: "${i.alt}". ${i.use}`,
  ).join("\n");
  const vars = VARIABLES.map((v) => `- {{${v.name}}}: ${v.line}`).join("\n");
  const ask = brief.trim() ? brief.trim() : "[Say here what the email is for, who gets it, and what they should do after reading it.]";

  return `You are writing one marketing email for Coere, sent from Coere's admin panel through Resend. Answer with three things, in this order and nothing else:

1. Subject: one line, under 60 characters.
2. Preheader: one line, under 90 characters. Mail apps show it beside the subject.
3. The complete HTML of the email, in one code block, from <!doctype html> to </html>.

What the email is about:
${ask}

About Coere
Coere is a Chrome extension that saves a person's chats from ChatGPT, Claude, Gemini and other AIs on their own computer, builds a memory they own from them, and adds the right context to each new chat. Cori is Coere's friendly helper, a small blue character. The site is https://www.coere.ai.

Voice
- Short plain sentences. Friendly, calm and direct. Say what it is and what to do.
- No em dashes, and no dashes as punctuation. No hype words, no exclamation marks in a row.
- One clear call to action, as a button.
- Never write the words test, fake, demo or example where a reader sees them.

Email safe HTML rules (follow every one)
- Lay the email out with tables (role="presentation", cellpadding="0", cellspacing="0", border="0"), one centered table 600 pixels wide inside a full width table. No flexbox, no grid, no positioning, no floats.
- Put every style inline on the element (style="..."). A <style> block in the <head> may only hold the two media queries below; mail apps that strip it must still show the email well.
- On narrow screens the 600 pixel table must shrink: give it class="card" and style="width:600px;max-width:600px", and add in the <style> block: @media (max-width: 620px) { .card { width: 100% !important; } .pad { padding-left: 24px !important; padding-right: 24px !important; } }
- Images: always absolute https addresses from the image bank below, with width and height attributes, alt text, and style="display:block;border:0;outline:none;text-decoration:none;max-width:100%;height:auto". Never put words that matter only inside an image.
- Buttons: a table cell with bgcolor="#1b1e86" and a link inside it styled as the button (display:inline-block; padding 14px 26px; white text; border-radius 10px). No image buttons.
- Dark mode: add <meta name="color-scheme" content="light dark"> and <meta name="supported-color-schemes" content="light dark">, give the page, card and text classes (page, card, ink, soft) and add @media (prefers-color-scheme: dark) rules with !important: page #0b0d24, card #14173a, main text #f2f3ff, soft text #b5badf. Keep good contrast both ways. Images drawn on Coere blue work on both.
- Fonts: font-family: Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif. Body text 16px with line-height 1.6; headings 26 to 30px, weight 600.
- No JavaScript, no <script>, no event attributes (onclick and the like), no forms or inputs, no iframes, no video, no external CSS (<link> or @import), no web fonts loaded from elsewhere, no SVG. Coere removes them anyway.
- Every link is a full https address or one of the variables below.
- End with a footer that holds the unsubscribe link and the postal address: <a href="{{unsubscribe_url}}">Unsubscribe</a> and {{postal_address}}, in 12px soft grey text.
- Keep the whole HTML under 100 KB.

Variables (write them exactly like this; Coere fills them for each person)
${vars}
A fallback goes after a bar: {{first_name|there}} reads "there" when the name is unknown.

Coere's colours
- Coere blue (buttons, headers, strong accents): #1b1e86
- Deep blue (headings, dark headers): #11135a
- Bright accent (links, small marks): #5267f7
- Pale blue (soft panels, light headers): #f3f4ff
- Page background: #f4f5fb. Card: #ffffff. Main text: #1a1c33. Soft text: #4b4f6b. Footer text: #6b6f8a. Rules: #e3e5f3.

Image bank (use only these images)
${images}

Where this goes
The admin pastes the subject, the preheader and the HTML into Coere's admin panel: Email, Templates, New template. The panel shows a live preview at desktop and phone width, in light and dark, and sends a check copy before anything goes to a list.`;
}
