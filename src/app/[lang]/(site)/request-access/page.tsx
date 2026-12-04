import type { Metadata } from "next";

import { AuthShell } from "@/site/account/auth-shell";
import { requireEnglish } from "@/site/i18n/server";
import { AccessForm } from "@/site/requests/access-form";

export const metadata: Metadata = {
  title: "Request access",
  description: "Ask for access to Coere. We email you a personal invite when it is approved.",
  robots: { index: false, follow: true },
};

/**
 * Request access, for while Coere is invite only (docs/admin.md, Requests).
 * The sign up page's invite only message, the home page's Start for free
 * and the install page link here. An admin approves a request on
 * /admin/access, which emails a personal Coere Premium invite.
 */
export default async function RequestAccessPage() {
  // In English only for now, as the other account pages are.
  await requireEnglish();
  return (
    <AuthShell eyebrow="Early access" title="Request access" lede="Coere is invite only for now. Tell us who you are, and we email you a personal invite when it is approved.">
      <AccessForm signIn="/sign-in" />
    </AuthShell>
  );
}
