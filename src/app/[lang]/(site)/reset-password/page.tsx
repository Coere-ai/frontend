import type { Metadata } from "next";
import Link from "@/site/i18n/link";
import { redirect } from "next/navigation";

import { safeNext } from "@/lib/auth/next-path";
import { getUser } from "@/lib/auth/user";
import { AuthShell } from "@/site/account/auth-shell";
import { Underlined } from "@/site/ui/underlined";

import { ResetForm } from "./reset-form";
import { requireEnglish } from "@/site/i18n/server";

export const metadata: Metadata = {
  title: "Set a new password",
  description: "Set a new password for your Coere account with a code sent to your email.",
  robots: { index: false, follow: false },
};

/** Set a new password with a code sent to the account's email. A signed in visitor changes it on the account page instead. */
export default async function ResetPasswordPage({ searchParams }: PageProps<"/[lang]/reset-password">) {
  // In English only for now, like sign in.
  await requireEnglish();
  const query = await searchParams;
  const next = safeNext(typeof query.next === "string" ? query.next : null);
  if (await getUser()) redirect("/account");
  const signIn = next === "/dashboard" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`;

  return (
    <AuthShell eyebrow="Account" title="Set a new password" lede="Enter your username or email. We send a code to the email on your account.">
      <ResetForm next={next} />
      <p className="mt-6 text-center text-[14px] text-neutral-500 dark:text-white/60">
        Remembered it?{" "}
        <Link href={signIn} className="group font-medium text-neutral-950 dark:text-white">
          <Underlined>Sign in</Underlined>
        </Link>
      </p>
    </AuthShell>
  );
}
