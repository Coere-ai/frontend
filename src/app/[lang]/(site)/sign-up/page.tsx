import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "@/site/i18n/link";
import { redirect } from "next/navigation";

import { shareUsageAtSignUp } from "@/lib/account/usage-choice";
import { safeNext } from "@/lib/auth/next-path";
import { getUser } from "@/lib/auth/user";
import { AuthShell } from "@/site/account/auth-shell";
import { Underlined } from "@/site/ui/underlined";

import { SignUpForm } from "./sign-up-form";
import { requireEnglish } from "@/site/i18n/server";

export const metadata: Metadata = {
  title: "Create an account",
  description: "Make a Coere account with a username, your email and a password.",
  robots: { index: false, follow: false },
};

const NOTICE_LINK = "font-medium text-neutral-950 underline decoration-neutral-300 underline-offset-[3px] hover:decoration-neutral-950 dark:text-white dark:decoration-white/35 dark:hover:decoration-white";

/**
 * Make an account with a username, an email and a password, confirmed by a
 * code sent to the email. A signed in visitor goes
 * straight on. One line under the form says what starts on: the memory
 * backup, and usage statistics unless the browser sends Global Privacy
 * Control, with where to change both.
 */
export default async function SignUpPage({ searchParams }: PageProps<"/[lang]/sign-up">) {
  // In English only for now; /es/sign-in and the rest are a 404.
  await requireEnglish();
  const query = await searchParams;
  const next = safeNext(typeof query.next === "string" ? query.next : null);
  if (await getUser()) redirect(next);
  const signIn = next === "/dashboard" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`;
  const sharing = shareUsageAtSignUp(await headers());

  return (
    <AuthShell eyebrow="Account" title="Create your account" lede="Pick a username and a password, and give your email. We send a code to it to make sure it is yours.">
      <SignUpForm next={next} />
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
