import type { Metadata } from "next";
import Link from "@/site/i18n/link";
import { redirect } from "next/navigation";

import { safeNext } from "@/lib/auth/next-path";
import { googleAuthOn } from "@/lib/auth/google";
import { googleRefusalCopy } from "@/lib/auth/google-steps";
import { getUser } from "@/lib/auth/user";
import { AuthShell } from "@/site/account/auth-shell";
import { GoogleButton } from "@/site/account/google-button";
import { Underlined } from "@/site/ui/underlined";

import { SignInForm } from "./sign-in-form";
import { requireEnglish } from "@/site/i18n/server";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your Coere account.",
  robots: { index: false, follow: false },
};

/** Sign in with a username or email and a password, and a code on a new device, or with Google while GOOGLE_AUTH=1. A signed in visitor goes straight on. */
export default async function SignInPage({ searchParams }: PageProps<"/[lang]/sign-in">) {
  // In English only for now; /es/sign-in and the rest are a 404.
  await requireEnglish();
  const query = await searchParams;
  const next = safeNext(typeof query.next === "string" ? query.next : null);
  if (await getUser()) redirect(next);
  const signUp = next === "/dashboard" ? "/sign-up" : `/sign-up?next=${encodeURIComponent(next)}`;
  const google = googleAuthOn();
  const googleLine = google ? googleRefusalCopy(typeof query.google === "string" ? query.google : null) : null;
  const reset = next === "/dashboard" ? "/reset-password" : `/reset-password?next=${encodeURIComponent(next)}`;

  return (
    <AuthShell eyebrow="Account" title="Sign in to Coere" lede="Use your username or email and your password. On a new device we also send a code to your email.">
      {googleLine ? (
        <p role="alert" className="mb-6 text-[14px] leading-relaxed text-red-600 dark:text-red-400">
          {googleLine}
        </p>
      ) : null}
      {google ? <GoogleButton next={next} /> : null}
      <SignInForm next={next} />
      <p className="mt-6 text-center text-[14px] text-neutral-500 dark:text-white/60">
        New to Coere?{" "}
        <Link href={signUp} className="group font-medium text-neutral-950 dark:text-white">
          <Underlined>Create an account</Underlined>
        </Link>
      </p>
      <p className="mt-3 text-center text-[13px] text-neutral-400 dark:text-white/55">
        Forgot your password?{" "}
        <Link href={reset} className="group text-neutral-500 hover:text-neutral-950 dark:text-white/70 dark:hover:text-white">
          <Underlined>Set a new one</Underlined>
        </Link>
        .
      </p>
    </AuthShell>
  );
}
