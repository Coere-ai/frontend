import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "@/site/i18n/link";
import { redirect } from "next/navigation";

import { cookies } from "next/headers";

import { shareUsageAtSignUp } from "@/lib/account/usage-choice";
import { googleAuthOn } from "@/lib/auth/google";
import { safeNext } from "@/lib/auth/next-path";
import { getUser } from "@/lib/auth/user";
import { parseExtensionIds } from "@/lib/connect/params";
import { readGrowth } from "@/lib/growth/cookie";
import { checkInstall, inviteState, noteGrowthEvent } from "@/lib/growth/growth-db";
import { inviteLockAnswer, inviteOnlyCopy } from "@/lib/growth/invite-lock";
import { inviteLockOn } from "@/lib/growth/invite-lock-store";
import { mayAskHello, refusalCopy } from "@/lib/growth/sign-up-gate";
import { storeRule } from "@/lib/growth/store";
import { addressOf } from "@/lib/security/address";
import { ipSubject } from "@/lib/security/limit-core";
import { securityOnce } from "@/lib/security/once";
import { EXTENSION_COOKIE } from "@/lib/supabase/cookie-options";
import { AuthShell } from "@/site/account/auth-shell";
import { GoogleButton } from "@/site/account/google-button";
import { FindInstall } from "@/site/growth/find-install";
import { InstallFirst } from "@/site/growth/install-first";
import { InviteOnly } from "@/site/growth/invite-only";
import { AccessForm } from "@/site/requests/access-form";
import { Underlined } from "@/site/ui/underlined";

import { enterInvite, passOnInstall } from "./actions";
import { SignUpForm } from "./sign-up-form";
import { requireEnglish } from "@/site/i18n/server";

export const metadata: Metadata = {
  title: "Create an account",
  description: "Make a Coere account with a username, your email and a password.",
  robots: { index: false, follow: false },
};

const NOTICE_LINK = "font-medium text-neutral-950 underline decoration-neutral-300 underline-offset-[3px] hover:decoration-neutral-950 dark:text-white dark:decoration-white/35 dark:hover:decoration-white";

const EXTENSION_ID = /^[a-p]{32}$/;

/** The ids FindInstall asks: this browser's connected Coere, then the store's (none outside production with the list unset). */
async function helloCandidates(): Promise<string[]> {
  const held = (await cookies()).get(EXTENSION_COOKIE)?.value;
  const listed = parseExtensionIds(process.env.COERE_EXTENSION_IDS).filter((id) => EXTENSION_ID.test(id));
  return [...new Set([...(held && EXTENSION_ID.test(held) ? [held] : []), ...listed])];
}

/**
 * Make an account with a username, an email and a password, confirmed by a
 * code sent to the email. A signed in visitor goes
 * straight on. One line under the form says what starts on: the memory
 * backup, and usage statistics unless the browser sends Global Privacy
 * Control, with where to change both.
 *
 * While invite only is on, the page first needs a live invite in this
 * browser; without one it says so, with no form, and takes an invite code
 * by hand (docs/accounts.md 3.1.5).
 *
 * The form shows only with the id of an installed Coere (docs/accounts.md
 * 3.1.4): from ?i=, or inside a /connect next, which is how the extension's
 * connect tab arrives. Otherwise the page says why, with a way forward, and
 * quietly asks the installed Coere for its id once (FindInstall). With no
 * installed Coere and no invite, sign up is Request access: the request
 * form, filled with what the visitor typed (`email`, `name`), and Install
 * Coere for those who want it first. The sign up action keeps the same rule
 * on the server (sign-up-steps.ts).
 */
export default async function SignUpPage({ searchParams }: PageProps<"/[lang]/sign-up">) {
  // In English only for now; /es/sign-in and the rest are a 404.
  await requireEnglish();
  const query = await searchParams;
  const next = safeNext(typeof query.next === "string" ? query.next : null);
  if (await getUser()) redirect(next);
  const signIn = next === "/dashboard" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`;
  const head = await headers();
  const sharing = shareUsageAtSignUp(head);
  const [gate, growth, locked] = await Promise.all([
    checkInstall(typeof query.i === "string" ? query.i : null, next),
    readGrowth().catch(() => null),
    inviteLockOn(),
  ]);

  // Invite only comes first (docs/accounts.md 3.1.5), so a visitor with no
  // invite is never sent to install Coere for an account they cannot make.
  // The sign up action checks it again; this page is never the only gate.
  if (locked) {
    const lock = inviteLockAnswer({ locked, invite: await inviteState(growth?.invite?.code ?? null), referral: growth?.ref?.code ?? null });
    if (!lock.ok) {
      if (securityOnce.firstIn(`signup_gate:invite_only:${ipSubject(addressOf(head))}`, 3600_000)) await noteGrowthEvent("signup_gate_shown", "invite_only");
      const copy = inviteOnlyCopy(lock.why);
      return (
        <AuthShell eyebrow="Account" title={copy.title} lede={copy.lede}>
          <InviteOnly signIn={signIn} enter={enterInvite} />
        </AuthShell>
      );
    }
  }

  // No Coere and no invite in this browser: sign up is a request for access.
  if (!gate.ok && (gate.why === "no_install" || gate.why === "malformed") && !growth?.invite) {
    if (securityOnce.firstIn(`signup_gate:${gate.why}:${ipSubject(addressOf(head))}`, 3600_000)) await noteGrowthEvent("signup_gate_shown", gate.why);
    const typed = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
    return (
      <AuthShell eyebrow="Early access" title="Request access" lede="Coere is in early access. Tell us who you are and we email you an invite.">
        {googleAuthOn() && query.google !== "1" ? <GoogleButton next={next} /> : null}
        {query.google === "1" ? <p className="mb-6 text-[14px] leading-relaxed text-neutral-600 dark:text-white/70">This Google account has no Coere account yet, and we made none. Send the request below and we email you an invite.</p> : null}
        <AccessForm signIn={signIn} defaults={{ name: typed(query.name, 60), email: typed(query.email, 254) }} installHref={storeRule()} />
        {mayAskHello(gate, query) ? <FindInstall candidates={await helloCandidates()} next={next} passOn={passOnInstall} /> : null}
      </AuthShell>
    );
  }

  if (!gate.ok) {
    // Once an hour per address and reason.
    if (securityOnce.firstIn(`signup_gate:${gate.why}:${ipSubject(addressOf(head))}`, 3600_000)) await noteGrowthEvent("signup_gate_shown", gate.why);
    const copy = refusalCopy(gate.why);
    return (
      <AuthShell eyebrow="Account" title={copy.title} lede={copy.lede}>
        <InstallFirst storeHref={storeRule()} invite={Boolean(growth?.invite)} signIn={signIn} />
        {mayAskHello(gate, query) ? <FindInstall candidates={await helloCandidates()} next={next} passOn={passOnInstall} /> : null}
      </AuthShell>
    );
  }

  return (
    <AuthShell eyebrow="Account" title="Create your account" lede="Pick a username and a password, and give your email. We send a code to it to make sure it is yours.">
      {googleAuthOn() ? <GoogleButton next={next} installId={gate.id} /> : null}
      <SignUpForm next={next} installId={gate.id} invite={Boolean(growth?.invite)} referral={Boolean(growth?.ref)} signIn={signIn} storeHref={storeRule()} />
      <p className="mt-6 text-[14px] leading-relaxed text-neutral-500 dark:text-white/60">
        Your new account starts with the{" "}
        <Link href="/privacy#backup" className={NOTICE_LINK}>
          memory backup
        </Link>{" "}
        on and{" "}
        <Link href="/privacy#usage" className={NOTICE_LINK}>
          usage statistics
        </Link>{" "}
        {sharing ? "shared" : "off, since your browser asks sites not to share your data"}. Change either on{" "}
        <Link href="/account" className={NOTICE_LINK}>
          your account page
        </Link>{" "}
        at any time. See the{" "}
        <Link href="/privacy" className={NOTICE_LINK}>
          privacy policy
        </Link>
        .
      </p>
      <p className="mt-6 text-center text-[14px] text-neutral-500 dark:text-white/60">
        Already have an account?{" "}
        <Link href={signIn} className="group font-medium text-neutral-950 dark:text-white">
          <Underlined>Sign in</Underlined>
        </Link>
      </p>
    </AuthShell>
  );
}
