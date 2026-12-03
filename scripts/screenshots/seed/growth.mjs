// Seeds the growth round's world for the Growth and Retention pictures:
// how each account came (invites, referrals, organic, utm sources), the
// invites themselves, referrals with their credit, installs reported by
// Coere with some removed and the reasons given, the funnel's sign up
// starts, timings from Coere versions that send them, tokens saved on the
// context imports, memory builds, a few people who came back after a
// month away, memory backup choices and a few deleted accounts. Every number
// comes from a seeded random source or a hash of an id, so every run draws
// the same pictures. All names are invented. Run after the other seeds; the
// growth walkthrough (scripts/e2e/growth.mjs) does not use it, since it
// counts its own invites and referrals from zero.

import { insertRows, momentOf } from "./insert.mjs";
import { MAYA, random } from "./people.mjs";

const DAY = 86_400_000;
const AIS = ["chatgpt", "claude", "gemini", "perplexity", "copilot", "deepseek", "grok", "kimi", "meta_ai"];
const INVITEES = ["Julie", "Priya", "Tomas", "Hana", "Marcus", "Ines", "Kofi", "Lena", "Rafael", "Yuki", "Odile", "Bram", "Noor", "Callum"];
const UTM = ["newsletter", "producthunt", "x", "reddit", "linkedin", "podcast"];
/** The goodbye form's reasons, each with a note or two a person might add. */
const REASONS = {
  did_not_use: ["I only use one AI, so I did not need it.", "Busy month. I will come back to it."],
  not_working: ["It did not pick up my chats on the work laptop."],
  switched: ["Moved to a different browser for now.", "Wanted it to work in the desktop app too."],
  privacy: ["My company asked us to remove extensions we had not cleared yet."],
  slow: ["Too many extensions already. Trying to keep it lean."],
  other: ["Lovely idea. I will come back when my team is on it."],
};
const REASON_ODDS = ["did_not_use", "did_not_use", "did_not_use", "not_working", "switched", "switched", "privacy", "slow", "other"];

/** Each timing kind's share of runs per histogram bucket (TIMING_EDGES_MS in src/lib/growth/savings.ts), and a typical value in each. */
const SHAPES = {
  chat_save: [0.02, 0.1, 0.3, 0.33, 0.16, 0.06, 0.02, 0.01, 0, 0, 0, 0],
  extract_all: [0, 0.01, 0.04, 0.14, 0.33, 0.29, 0.13, 0.05, 0.01, 0, 0, 0],
  memory_build: [0, 0, 0, 0.02, 0.08, 0.22, 0.34, 0.22, 0.09, 0.03, 0, 0],
  context_import: [0.12, 0.38, 0.32, 0.12, 0.05, 0.01, 0, 0, 0, 0, 0, 0],
  transfer: [0, 0.04, 0.2, 0.36, 0.26, 0.1, 0.04, 0, 0, 0, 0, 0],
};
const MIDS = [60, 170, 370, 720, 1450, 2900, 5800, 11000, 21000, 42000, 85000, 150000];

/** Spreads `runs` over the buckets by a shape, with a little noise, and answers the histogram and its ms. */
function histogram(r, shape, runs) {
  const hist = shape.map((w) => Math.round(runs * w * (0.75 + 0.5 * r.next())));
  const ms = hist.reduce((s, n, i) => s + n * MIDS[i], 0);
  return { hist, runs: hist.reduce((a, b) => a + b, 0), ms };
}

export async function seedGrowth(db, { people, now }) {
  const r = random(0x96047);
  const mayaId = people.find((p) => p.email === MAYA.email).id;
  const iso = (t) => new Date(t).toISOString();
  const day = (t) => iso(t).slice(0, 10);

  // A sign up row was made when each profile was inserted; it takes the profile's own day.
  await db.exec(`update public.growth_signups s set created_at = p.created_at from public.profiles p where p.id = s.user_id`);

  const { rows: accounts } = await db.query(
    `select p.id, p.username, p.created_at, p.first_build_at, p.share_usage,
            exists (select 1 from public.devices d where d.user_id = p.id) as has_device
       from public.profiles p order by p.created_at`,
  );

  // Invites: made over the last seven weeks, most opened, about half redeemed by an account made after.
  const invites = INVITEES.map((name, i) => {
    const madeAgo = 48 - i * 3 - r.int(0, 2);
    const created = now - madeAgo * DAY - r.int(1, 8) * 3_600_000;
    const opens = r.chance(0.85) ? r.int(1, 4) : 0;
    return {
      code: (r.next().toString(36).slice(2) + r.next().toString(36).slice(2) + "A1b2C3d4E5f6G7h8").replace(/[^0-9A-Za-z]/g, "").slice(0, 22),
      name,
      company: r.chance(0.5) ? r.pick(["Northwind Studio", "Kestrel Labs", "Harbor & Pine", "Lumen Works", "Oakline Partners"]) : null,
      note: r.chance(0.6) ? "Thank you for the early feedback. This one is on us." : null,
      plan_id: "premium",
      grant_months: r.chance(0.5) ? 12 : null,
      expires_at: iso(created + 30 * DAY),
      opens,
      first_opened_at: opens ? iso(created + r.int(1, 30) * 3_600_000) : null,
      last_opened_at: opens ? iso(created + r.int(31, 90) * 3_600_000) : null,
      lang: r.pick(["en", "en", "en", "es", "fr", "nl"]),
      created_at: iso(created),
      updated_at: iso(created),
      revoked_at: i === 5 ? iso(created + 2 * DAY) : null,
    };
  });
  const madeInvites = await insertRows(db, "public.growth_invites", invites, { returning: "id, created_at, opens, revoked_at" });

  // How each account came: some by an opened invite, more by a referral, the rest organic, some with a utm source.
  const recent = accounts.filter((a) => a.id !== mayaId && Date.parse(a.created_at) > now - 58 * DAY);
  const inviteUses = [];
  const openInvites = madeInvites.filter((v) => v.opens > 0 && !v.revoked_at);
  for (const inv of openInvites) {
    if (!r.chance(0.7)) continue;
    const after = recent.find((a) => Date.parse(a.created_at) > Date.parse(inv.created_at) + 3_600_000 && !inviteUses.some((u) => u.user === a.id));
    if (after) inviteUses.push({ invite: inv.id, user: after.id, at: after.created_at });
  }
  for (const u of inviteUses) {
    await db.query("update public.growth_invites set uses = 1 where id = $1", [u.invite]);
    await db.query("insert into public.growth_invite_redemptions (invite_id, user_id, via, created_at) values ($1, $2, 'sign_up', $3)", [u.invite, u.user, u.at]);
    await db.query("update public.growth_signups set source = 'invite', invite_id = $1 where user_id = $2", [u.invite, u.user]);
  }

  // Referrers: Maya and a handful of people who joined early.
  const referrers = [mayaId, ...accounts.filter((a) => a.id !== mayaId && Date.parse(a.created_at) < now - 40 * DAY).slice(0, 9).map((a) => a.id)];
  const invited = new Set(inviteUses.map((u) => u.user));
  const referrals = [];
  const ledger = [];
  for (const a of recent) {
    if (invited.has(a.id) || !r.chance(0.16)) continue;
    const referrer = r.pick(referrers.filter((x) => x !== a.id));
    const made = Date.parse(a.created_at);
    const blocked = r.chance(0.08);
    const built = a.first_build_at && Date.parse(a.first_build_at) <= made + 30 * DAY && a.has_device;
    const status = blocked ? "blocked" : built ? "rewarded" : made < now - 30 * DAY ? "expired" : "pending";
    const qualifiedAt = status === "rewarded" ? iso(Math.max(made + 3_600_000, Date.parse(a.first_build_at))) : null;
    referrals.push({
      referrer_user_id: referrer,
      referred_user_id: a.id,
      code: Math.floor(r.next() * 0xffffffff).toString(16).padStart(8, "0"),
      status,
      block_reason: blocked ? "same_network" : null,
      created_at: a.created_at,
      updated_at: qualifiedAt ?? a.created_at,
      qualified_at: qualifiedAt,
      rewarded_at: qualifiedAt,
      expired_at: status === "expired" ? iso(made + 30 * DAY) : null,
    });
  }
  const madeReferrals = await insertRows(db, "public.growth_referrals", referrals, { returning: "id, referrer_user_id, referred_user_id, status, rewarded_at, created_at" });
  for (const ref of madeReferrals) {
    await db.query("update public.growth_signups set source = 'referral', referral_id = $1 where user_id = $2", [ref.id, ref.referred_user_id]);
    if (ref.status === "rewarded") ledger.push({ user_id: ref.referrer_user_id, amount_micros: 5_000_000, reason: "referral_reward", referral_id: ref.id, created_at: new Date(ref.rewarded_at).toISOString() });
  }
  // One reward voided after a look, which takes its $5 back.
  const voided = madeReferrals.find((x) => x.status === "rewarded" && x.referrer_user_id !== mayaId);
  if (voided) {
    const at = iso(Date.parse(voided.rewarded_at) + 2 * DAY);
    await db.query("update public.growth_referrals set status = 'voided', status_before_void = 'rewarded', voided_at = $2, void_note = 'Two accounts of one person', updated_at = $2 where id = $1", [voided.id, at]);
    ledger.push({ user_id: voided.referrer_user_id, amount_micros: -5_000_000, reason: "referral_void", referral_id: voided.id, created_at: at });
  }
  await insertRows(db, "public.growth_credit_ledger", ledger);
  await insertRows(
    db,
    "public.growth_referral_codes",
    referrers.map((id, i) => ({ user_id: id, code: `${"0123456789abcdefghjkmnpqrstvwxyz"[i]}${Math.floor(r.next() * 0xfffffff).toString(16).padStart(7, "0")}` })),
  );
  await db.query(
    `update public.growth_signups s set utm_source = x.utm from json_to_recordset($1::json) as x(id uuid, utm text) where s.user_id = x.id and s.source = 'organic'`,
    [JSON.stringify(recent.filter(() => r.chance(0.45)).map((a) => ({ id: a.id, utm: r.pick(UTM) })))],
  );

  // Growth events: invite opens, referral links copied and opened, and sign ups started.
  const events = [];
  for (const inv of madeInvites) for (let k = 0; k < inv.opens; k++) events.push({ kind: "invite_opened", invite_id: inv.id, created_at: iso(Date.parse(inv.created_at) + (k + 1) * r.int(2, 20) * 3_600_000) });
  for (const id of referrers) for (let k = r.int(1, 3); k > 0; k--) events.push({ kind: "referral_copied", user_id: id, created_at: momentOf(now, r.int(0, 50), r) });
  for (const ref of madeReferrals) for (let k = r.int(1, 4); k > 0; k--) events.push({ kind: "referral_opened", created_at: iso(Date.parse(ref.created_at) - r.int(1, 72) * 3_600_000) });
  for (const a of recent) {
    events.push({ kind: "signup_started", created_at: iso(Date.parse(a.created_at) - 600_000) });
    if (r.chance(0.35)) events.push({ kind: "signup_started", created_at: momentOf(now, r.int(0, 57), r) });
  }
  await insertRows(db, "public.growth_events", events.filter((e) => Date.parse(e.created_at) < now));

  // Installs reported by Coere: one for most recent accounts, a little before the account, and more that never made one.
  const installs = [];
  const uuid = () => {
    const h = Array.from({ length: 32 }, () => "0123456789abcdef"[r.int(0, 15)]).join("");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-7${h.slice(13, 16)}-${"89ab"[r.int(0, 3)]}${h.slice(17, 20)}-${h.slice(20, 32)}`;
  };
  const removal = (made, withAccount) => {
    if (!r.chance(withAccount ? 0.12 : 0.34)) return {};
    const at = made + (r.chance(0.5) ? r.int(1, 30) * 3_600_000 : r.int(2, 30) * DAY);
    if (at >= now) return {};
    const reason = r.chance(0.6) ? r.pick(REASON_ODDS) : null;
    return { uninstalled_at: iso(at), uninstall_reason: reason, uninstall_note: reason && r.chance(0.45) ? r.pick(REASONS[reason]) : null, reason_at: reason ? iso(at + 60_000) : null };
  };
  for (const a of recent) {
    if (!r.chance(0.86)) continue;
    const made = Date.parse(a.created_at) - r.int(5, 120) * 60_000;
    installs.push({ install_id: uuid(), created_at: iso(made), first_seen: "install", version: r.pick(["4.0.1", "4.0.2", "4.0.3"]), lang: r.pick(["en-us", "en-gb", "es-es", "fr-fr", "nl-nl", "ja"]), pinged_at: iso(made), user_id: a.id, linked_at: a.created_at, ...removal(made, true) });
  }
  for (let d = 57; d >= 0; d--) {
    for (let k = r.int(0, 3); k > 0; k--) {
      const made = now - d * DAY - r.int(0, 22) * 3_600_000;
      if (made >= now) continue;
      installs.push({ install_id: uuid(), created_at: iso(made), first_seen: "install", version: r.pick(["4.0.1", "4.0.2", "4.0.3"]), lang: r.pick(["en-us", "de-de", "es-es", "fr-fr", "pt-br"]), pinged_at: iso(made), ...removal(made, false) });
    }
  }
  await insertRows(db, "public.growth_installs", installs);

  // Timings from Coere versions that send them: the last five weeks, from the days' own feature counts.
  const { rows: uses } = await db.query(
    `select day::text as day, kind, ai, uses::int as uses, tokens_sent::bigint as tokens_sent from public.activity_daily
      where day >= $1::date and kind in ('extract_chat', 'context_import', 'transfer') and uses > 0 order by day, kind, ai`,
    [day(now - 35 * DAY)],
  );
  const measures = [];
  const byDay = new Map();
  for (const u of uses) {
    const ai = AIS.includes(u.ai) ? u.ai : "";
    const kind = u.kind === "extract_chat" ? "chat_save" : u.kind;
    const runs = Math.max(1, Math.round(u.uses * 0.7));
    const h = histogram(r, SHAPES[kind], runs);
    if (!h.runs) continue;
    const row = { day: u.day, kind, ai, runs: h.runs, ms: h.ms, hist: `{${h.hist.join(",")}}` };
    if (kind === "chat_save") row.chars = h.runs * r.int(6000, 14000);
    if (kind === "context_import") {
      row.memories = h.runs * r.int(6, 14);
      row.injected_tokens = Math.round(Number(u.tokens_sent) * 0.7);
      row.source_tokens = Math.round(row.injected_tokens * (2.4 + r.next() * 2));
    }
    if (kind === "transfer") row.tokens_moved = Math.round(Number(u.tokens_sent) * 0.7);
    const key = `${u.day}|${kind}|${ai}`;
    const prev = byDay.get(key);
    if (prev) {
      // Two AIs folded into one row: add them up.
      for (const k of ["runs", "ms", "chars", "memories", "injected_tokens", "source_tokens", "tokens_moved"]) prev[k] = (prev[k] ?? 0) + (row[k] ?? 0);
      const a = prev.hist.slice(1, -1).split(",").map(Number);
      prev.hist = `{${a.map((n, i) => n + h.hist[i]).join(",")}}`;
    } else {
      byDay.set(key, row);
      measures.push(row);
    }
    // Extract all runs and memory builds, a few a day, timed per chat.
    if (kind === "chat_save" && ai && r.chance(0.35)) {
      const runsX = r.int(2, 6);
      const ex = histogram(r, SHAPES.extract_all, runsX * 12);
      const chats = Math.max(1, ex.runs);
      measures.push({ day: u.day, kind: "extract_all", ai, runs: runsX, ms: ex.ms, chats, failures: r.chance(0.4) ? r.int(1, 3) : 0, hist: `{${ex.hist.join(",")}}` });
      if (ai !== "chatgpt") continue;
      const runsB = r.int(1, 4);
      const b = histogram(r, SHAPES.memory_build, runsB * 20);
      measures.push({ day: u.day, kind: "memory_build", ai: "", runs: runsB, ms: b.ms, chats: Math.max(1, b.runs), memories: runsB * r.int(40, 120), first_builds: r.chance(0.3) ? 1 : 0, hist: `{${b.hist.join(",")}}` });
    }
  }
  // Every row names every column, since a bulk insert of mixed rows would leave a missing one null.
  const zero = { chats: 0, chars: 0, failures: 0, memories: 0, first_builds: 0, source_tokens: 0, injected_tokens: 0, tokens_moved: 0 };
  await insertRows(db, "public.activity_measure_daily", measures.map((m) => ({ ...zero, ...m })));

  // Tokens saved on each context import: the chats behind it, less what Coere sent.
  await db.exec(`
    create or replace function pg_temp.h(t text) returns double precision language sql immutable as
      $$ select ('x' || substr(md5(t), 1, 7))::bit(28)::int / 268435455.0 $$;
    update public.activity_daily_user set tokens_saved = round(tokens_sent * (1.4 + 2.6 * pg_temp.h(user_id::text || day::text || 'saved')))
     where kind = 'context_import' and tokens_sent > 0;
    update public.activity_daily a set tokens_saved = s.saved
      from (select day, ai, sum(tokens_saved) as saved from public.activity_daily_user where kind = 'context_import' group by day, ai) s
     where a.kind = 'context_import' and a.day = s.day and a.ai = s.ai;

    -- What each account had spent when its first build finished.
    update public.profiles p set first_build_mark_micros = least(coalesce(t.cost_micros, 0), round(400000 + 2200000 * pg_temp.h(p.id::text || 'mark')))
      from public.user_totals t where t.user_id = p.id and p.first_build_at is not null;

    -- About half the people keep memory backup on. Maya does.
    update public.profiles set memory_sync = pg_temp.h(id::text || 'sync') < 0.52 or id = '${mayaId}';
  `);

  // Memory builds as feature uses: each first build on its day, and a weekly build for people who stay.
  // Then a few people who went quiet more than a month ago came back lately.
  const { rows: builders } = await db.query(
    `select p.id, p.first_build_at::date::text as first, (select max(u.day)::text from public.activity_daily_user u where u.user_id = p.id) as last
       from public.profiles p where p.share_usage and p.first_build_at is not null`,
  );
  const { rows: gone } = await db.query(
    `select u.user_id as id, max(u.day)::text as last from public.activity_daily_user u join public.profiles p on p.id = u.user_id
      where p.share_usage group by u.user_id having max(u.day) < (now() at time zone 'utc')::date - 31`,
  );
  const extra = [];
  for (const b of builders) {
    extra.push({ user_id: b.id, day: b.first, kind: "memory_built", ai: "", uses: 1 });
    const last = b.last ? Date.parse(b.last) : 0;
    for (let t = Date.parse(b.first) + 7 * DAY; t <= last && t < now; t += 7 * DAY) if (r.chance(0.6)) extra.push({ user_id: b.id, day: day(t), kind: "memory_built", ai: "", uses: 1 });
  }
  for (const g of gone) {
    // A few more days in their first weeks, all of it over a month ago.
    for (let k = r.int(1, 5); k > 0; k--) {
      const t = Date.parse(g.last) + r.int(1, 18) * DAY;
      if (t < now - 32 * DAY) extra.push({ user_id: g.id, day: day(t), kind: "extract_chat", ai: r.pick(AIS), uses: r.int(1, 3) });
    }
    if (r.chance(0.3)) extra.push({ user_id: g.id, day: day(now - r.int(0, 10) * DAY), kind: "extract_chat", ai: r.pick(AIS), uses: r.int(1, 4) });
  }
  const seen = new Set();
  const rows = extra
    .filter((t) => Date.parse(t.day) < now && !seen.has(`${t.user_id}${t.day}${t.kind}${t.ai}`) && seen.add(`${t.user_id}${t.day}${t.kind}${t.ai}`))
    .map((t) => ({ ...t, tokens_saved: 0, tokens_sent: 0 }));
  await insertRows(db, "public.activity_daily_user", rows);
  await db.query(
    `insert into public.activity_daily as a (day, kind, ai, uses, tokens_saved, tokens_sent)
     select day::date, kind, ai, sum(uses), 0, 0 from json_to_recordset($1::json) as x(day text, kind text, ai text, uses bigint) group by 1, 2, 3
     on conflict (day, kind, ai) do update set uses = a.uses + excluded.uses`,
    [JSON.stringify(rows)],
  );

  // A few deleted accounts over the weeks, as the security log records them.
  await insertRows(
    db,
    "public.security_events",
    [41, 33, 26, 19, 12, 8, 3].map((d) => ({ kind: "account_deleted", country: r.pick(["US", "GB", "DE", "NL"]), created_at: momentOf(now, d, r) })),
  );
}
