/**
 * Templates to start from (docs/admin.md, Emails): email safe HTML in
 * Coere's look, one table 600 pixels wide, inline styles, the bank's
 * images, and a dark mode that the apps which know it use. "New template"
 * offers them; nothing sends them as they are. Pure.
 */

const FONT = "Geist,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

function shell(o: { title: string; header: string; body: string }): string {
  return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${o.title}</title>
<style>
  body { margin: 0; padding: 0; }
  a { color: #5267f7; }
  @media (max-width: 620px) {
    .card { width: 100% !important; }
    .pad { padding-left: 24px !important; padding-right: 24px !important; }
    .h1 { font-size: 26px !important; }
  }
  @media (prefers-color-scheme: dark) {
    .page { background: #0b0d24 !important; }
    .card { background: #14173a !important; }
    .ink { color: #f2f3ff !important; }
    .soft { color: #b5badf !important; }
    .rule { border-color: #2a2e63 !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:#f4f5fb">
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f5fb;border-collapse:collapse">
  <tr>
    <td align="center" style="padding:32px 12px">
      <table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border-collapse:separate">
        ${o.header}
        ${o.body}
      </table>
      <table role="presentation" class="card" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;border-collapse:collapse">
        <tr>
          <td class="pad soft" align="center" style="padding:24px 40px 8px;font-family:${FONT};font-size:12px;line-height:1.6;color:#6b6f8a">
            You get this email because you asked to hear about Coere.
            <a href="{{unsubscribe_url}}" style="color:#5267f7;text-decoration:underline">Unsubscribe</a>.<br>
            {{postal_address}}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>
`;
}

const para = (t: string) => `<p class="ink" style="margin:0 0 16px;font-family:${FONT};font-size:16px;line-height:1.6;color:#1a1c33">${t}</p>`;

function button(label: string, href: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:8px 0 24px">
              <tr>
                <td align="center" bgcolor="#1b1e86" style="border-radius:10px;background:#1b1e86">
                  <a href="${href}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:15px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:10px">${label}</a>
                </td>
              </tr>
            </table>`;
}

export interface Starter {
  id: string;
  name: string;
  subject: string;
  preheader: string;
  html: string;
}

export const STARTERS: readonly Starter[] = [
  {
    id: "early-users",
    name: "Early users invite",
    subject: "{{first_name|You}}, your place in the early users program",
    preheader: "You are one of the first to try Coere.",
    html: shell({
      title: "Coere early users program",
      header: `<tr>
          <td style="padding:0;line-height:0">
            <img src="https://www.coere.ai/email/banner-premium.png" width="600" height="240" alt="Coere Premium, early users program" style="display:block;border:0;outline:none;text-decoration:none;width:100%;max-width:600px;height:auto">
          </td>
        </tr>`,
      body: `<tr>
          <td class="pad" style="padding:40px 48px 16px">
            <h1 class="h1 ink" style="margin:0 0 20px;font-family:${FONT};font-size:30px;line-height:1.2;font-weight:600;letter-spacing:-0.02em;color:#11135a">Hi {{first_name|there}}, Coere is ready for you.</h1>
            ${para("You joined the waitlist, so you are one of the first to try it. Coere saves your chats from every AI and builds a memory you own. Each new chat starts with what matters.")}
            ${para("As an early user you help shape what comes next. Tell us what works and what does not.")}
            ${button("Get Coere", "{{site_url}}/install")}
            ${para("Install it, make your account from the extension, and let Coere build your memory. It takes about five minutes.")}
          </td>
        </tr>
        <tr>
          <td class="pad" style="padding:0 48px 40px">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">
              <tr>
                <td class="rule" style="border-top:1px solid #e3e5f3;padding-top:24px">
                  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">
                    <tr>
                      <td valign="middle" style="padding-right:16px;line-height:0">
                        <img src="https://www.coere.ai/email/cori.png" width="56" height="56" alt="Cori, Coere's helper" style="display:block;border:0;width:56px;height:56px">
                      </td>
                      <td valign="middle" class="soft" style="font-family:${FONT};font-size:14px;line-height:1.5;color:#4b4f6b">
                        Reply to this email with anything you notice. We read every message.
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>
          </td>
        </tr>`,
    }),
  },
  {
    id: "plain-update",
    name: "Plain update",
    subject: "What is new in Coere",
    preheader: "A short note from the Coere team.",
    html: shell({
      title: "What is new in Coere",
      header: `<tr>
          <td class="pad" style="padding:36px 48px 0">
            <img src="https://www.coere.ai/email/wordmark-dark.png" width="144" height="36" alt="Coere" style="display:block;border:0;outline:none;text-decoration:none;width:144px;height:36px">
          </td>
        </tr>`,
      body: `<tr>
          <td class="pad" style="padding:28px 48px 40px">
            <h1 class="h1 ink" style="margin:0 0 20px;font-family:${FONT};font-size:28px;line-height:1.2;font-weight:600;letter-spacing:-0.02em;color:#11135a">What is new in Coere</h1>
            ${para("Hi {{first_name|there}},")}
            ${para("Write the news here in a few short sentences. Say what changed and why it helps.")}
            ${button("See what is new", "{{site_url}}")}
            ${para("Thanks for being here.<br>The Coere team")}
          </td>
        </tr>`,
    }),
  },
];
