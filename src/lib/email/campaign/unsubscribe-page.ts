import { maskEmail } from "./audience";

/**
 * The small page the unsubscribe link shows: one card, light or dark as the
 * person's system is, in the site's words. Self contained, with no script
 * and nothing loaded from elsewhere. Pure.
 */

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const WORDS: Record<"done" | "already" | "bad" | "later", { title: string; lines: string[] }> = {
  done: { title: "You are unsubscribed", lines: ["You will get no more emails like this one from Coere.", "Emails about your account, such as sign in codes, still come."] },
  already: { title: "You were already unsubscribed", lines: ["You get no emails like this one from Coere.", "Emails about your account, such as sign in codes, still come."] },
  bad: { title: "This link did not work", lines: ["It may have been cut short when it was copied. Open the link from the email again.", "Or write to us and we will take you off the list."] },
  later: { title: "That did not work just now", lines: ["Nothing changed. Try the link again in a minute."] },
};

export function unsubscribePage(outcome: keyof typeof WORDS, email: string | null): string {
  const w = WORDS[outcome];
  const who = email && (outcome === "done" || outcome === "already") ? `<p class="who">${esc(maskEmail(email))}</p>` : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>${esc(w.title)} | Coere</title>
<style>
  :root { --bg: #f4f5fb; --card: #ffffff; --ink: #11135a; --text: #3b3f5c; --soft: #6b6f8a; --rule: #e3e5f3; --accent: #5267f7; }
  @media (prefers-color-scheme: dark) { :root { --bg: #0b0d24; --card: #14173a; --ink: #f2f3ff; --text: #c9cdf0; --soft: #9196c2; --rule: #2a2e63; --accent: #8f9cff; } }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px 16px; background: var(--bg);
    font-family: Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; }
  main { width: 100%; max-width: 440px; background: var(--card); border: 1px solid var(--rule); border-radius: 16px; padding: 36px 32px; }
  .brand { margin: 0 0 28px; font-size: 18px; font-weight: 650; letter-spacing: -0.02em; color: var(--ink); }
  .brand span { color: #5267f7; }
  h1 { margin: 0 0 12px; font-size: 24px; line-height: 1.25; font-weight: 600; letter-spacing: -0.015em; color: var(--ink); }
  p { margin: 0 0 10px; font-size: 15px; line-height: 1.55; color: var(--text); }
  .who { font-size: 13px; color: var(--soft); margin-bottom: 18px; }
  a { color: var(--accent); }
  .foot { margin-top: 24px; padding-top: 18px; border-top: 1px solid var(--rule); font-size: 13px; color: var(--soft); }
</style>
</head>
<body>
<main>
  <p class="brand">Coere<span>.</span></p>
  <h1>${esc(w.title)}</h1>
  ${who}
  ${w.lines.map((l) => `<p>${esc(l)}</p>`).join("\n  ")}
  <p class="foot"><a href="https://www.coere.ai">www.coere.ai</a></p>
</main>
</body>
</html>`;
}
