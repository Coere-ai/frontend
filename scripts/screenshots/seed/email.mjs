// Seeds the admin Email page (migration 20261203100000_email_auth): a month
// of the email log, the codes for sign ups, sign ins on new devices, new
// passwords and added emails, and the notes that an address already has an
// account. Nearly all were delivered; a few bounced at a mistyped address,
// one was marked as spam and one was refused. Every address is at one of
// the made up organizations' domains, so none is a real person's.

import { insertRows } from "./insert.mjs";
import { FERNHILL, OTHER_ORGS, PROVIDERS, random } from "./people.mjs";

const DAY = 86_400_000;

/** The kinds in the share a month of real sending would have them. */
const KINDS = [
  ["sign_in_code", 0.5],
  ["sign_up_code", 0.3],
  ["reset_code", 0.1],
  ["add_email_code", 0.07],
  ["already_registered", 0.03],
];

/** A mistyped domain for each organization, where a bounce would land. */
const MISTYPED = { [FERNHILL.domain]: "fernhilcreative.co", "harborpine.law": "harborpine.lwa", "brightwaterhealth.org": "brightwaterhealt.org", "tidewater.io": "tidewatter.io", "cedarstone.studio": "cedarstone.studo", "juniperlane.co": "juniperlane.cm" };

export async function seedEmail(db, people, now) {
  const r = random(0xe3a1);
  const pickKind = () => {
    let x = r.next();
    for (const [kind, share] of KINDS) if ((x -= share) < 0) return kind;
    return KINDS[0][0];
  };
  const work = people.filter((p) => !PROVIDERS.includes(p.email.split("@")[1]));
  const domains = [FERNHILL.domain, ...OTHER_ORGS.map((o) => o[2])];
  const rows = [];
  for (let day = 29; day >= 0; day--) {
    // More on weekdays, and a little more each week as the site grows.
    const weekday = new Date(now - day * DAY).getUTCDay() % 6 !== 0;
    const count = Math.round((weekday ? r.int(9, 16) : r.int(4, 8)) * (1 + (29 - day) / 60));
    for (let i = 0; i < count; i++) {
      const kind = pickKind();
      const p = work[r.int(0, work.length - 1)];
      // A sign up's code goes to someone new, at one of the same domains.
      const to = kind === "sign_up_code" ? `${r.pick(["alex", "casey", "morgan", "riley", "jamie", "quinn", "avery", "rowan", "harper", "emery"])}${r.int(1, 99)}@${r.pick(domains)}` : p.email;
      const at = new Date(now - day * DAY - Math.floor(r.next() * (day === 0 ? 0.4 : 0.95) * DAY));
      if (at.getTime() > now) continue;
      const roll = r.next();
      let status = "delivered";
      let error = null;
      let address = to;
      if (day === 0 && now - at.getTime() < 120_000) status = "sent";
      else if (roll < 0.018) {
        status = "bounced";
        const [name, domain] = to.split("@");
        address = `${name}@${MISTYPED[domain] ?? domain}`;
        error = "The address does not exist";
      } else if (roll < 0.022) status = "delayed";
      rows.push({ created_at: at.toISOString(), updated_at: at.toISOString(), kind, to_address: address, user_id: kind === "sign_up_code" ? null : p.id, status, error });
    }
  }
  // One marked as spam and one Resend refused, a few days back.
  const someone = work[2];
  rows.push({ created_at: new Date(now - 4 * DAY - 3_600_000).toISOString(), updated_at: new Date(now - 4 * DAY).toISOString(), kind: "reset_code", to_address: someone.email, user_id: someone.id, status: "complained", error: null });
  rows.push({ created_at: new Date(now - 9 * DAY - 7_200_000).toISOString(), updated_at: new Date(now - 9 * DAY).toISOString(), kind: "sign_in_code", to_address: work[5].email, user_id: work[5].id, status: "failed", error: "Resend answered 429: too many requests" });
  rows.sort((a, b) => a.created_at.localeCompare(b.created_at));
  await insertRows(db, "public.email_log", rows);
}
