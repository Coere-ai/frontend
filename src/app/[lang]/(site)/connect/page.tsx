import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { currentDevice, deviceKey } from "@/lib/auth/device";
import { usernameOf } from "@/lib/auth/lookup";
import { getUser } from "@/lib/auth/user";
import { CONNECT_INTENT_COOKIE, intentFor } from "@/lib/connect/intent";
import { checkConnectParams, connectPath, type ConnectRefusal } from "@/lib/connect/params";
import { ipHash, logSecurityEvent } from "@/lib/security/events";
import { securityOnce } from "@/lib/security/once";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { AuthShell } from "@/site/account/auth-shell";
import { SignOutButton } from "@/site/account/sign-out-button";
import { ButtonLink } from "@/site/ui/button";

import { ConnectCard } from "./connect-card";
import { requireEnglish } from "@/site/i18n/server";

export const metadata: Metadata = {
  title: "Connect Coere",
  description: "Connect the Coere extension to your account.",
  robots: { index: false, follow: false },
};

/** Why a connect link was turned away, in words a person can act on. */
const REFUSED: Record<ConnectRefusal, string> = {
  extension: "This link came from a browser extension Coere does not know. Open Coere and click Sign in to get a new link.",
  state: "This link is incomplete. Open Coere and click Sign in to get a new one.",
  challenge: "This link is incomplete. Open Coere and click Sign in to get a new one.",
};

/** Whether this browser already made as many accounts as it may (device_sign_up_taken). False when it cannot tell. */
async function deviceMadeAccount(): Promise<boolean> {
  const id = await currentDevice();
  if (!id || !supabaseConfigured()) return false;
  try {
    const { data, error } = await supabase().rpc("device_sign_up_taken", { p_device_key: deviceKey(id) });
    return !error && data === true;
  } catch {
    return false;
  }
}

/**
 * The page the extension opens to get a device token (docs/accounts.md
 * section 4). The address is checked before anything else, then the person
 * signs in or makes an account if they need to, then the page connects:
 * on its own when Coere in this browser says the request is its own, and
 * with the Connect Coere button otherwise (connect-card.tsx).
 */
export default async function ConnectPage({ searchParams }: PageProps<"/[lang]/connect">) {
  // In English only for now; /es/sign-in and the rest are a 404.
  await requireEnglish();
  const checked = checkConnectParams(await searchParams, {
    extensionIds: process.env.COERE_EXTENSION_IDS,
    production: process.env.NODE_ENV === "production",
  });
  const user = await getUser();

  if (!checked.ok) {
    // Once a minute per address: anyone can load bad links in a loop, and a row each would bury the log.
    const head = await headers();
    if (securityOnce.firstIn(`connect_refused:${ipHash(head) ?? "unknown"}`, 60_000)) {
      await logSecurityEvent("connect_refused", { userId: user?.id ?? null, headers: head });
    }
    return (
      <AuthShell eyebrow="Connect Coere" title="This link can't connect Coere" lede={REFUSED[checked.reason]}>
        <ButtonLink href="/" variant="secondary">
          Go home
        </ButtonLink>
      </AuthShell>
    );
  }

  const back = connectPath(checked.params);
  // A signed out visitor goes on to make an account, with Sign in a link
  // away, unless this browser already made one: then to sign in.
  if (!user) redirect(`${(await deviceMadeAccount()) ? "/sign-in" : "/sign-up"}?next=${encodeURIComponent(back)}`);

  const username = await usernameOf(user.id).catch(() => null);
  const intent = intentFor((await cookies()).get(CONNECT_INTENT_COOKIE)?.value, checked.params.state);
  return (
    <AuthShell eyebrow="Connect Coere">
      <ConnectCard
        username={username}
        userId={user.id}
        params={checked.params}
        intent={intent}
        switchBefore={<SignOutButton variant="text" label="Use another account" next={`/sign-in?next=${encodeURIComponent(back)}`} />}
        switchAfter={<SignOutButton variant="text" label="Use another account" next="/sign-in" coere />}
      />
    </AuthShell>
  );
}
