import type { Metadata } from "next";

import { avatarOf } from "@/lib/account/avatar-read";
import { listDevices } from "@/lib/account/devices";
import { readHeld, type ExportDb, type Held } from "@/lib/account/export";
import { readUsageChoice, type UsageChoice, type UsageDb } from "@/lib/account/usage-choice";
import { requireUser, signedInJustNow } from "@/lib/auth/user";
import { loadAccountGrowth, type AccountGrowth } from "@/lib/growth/account-view";
import { creditDollars, planLine, referralLink } from "@/lib/growth/account-view-core";
import { readMembership } from "@/lib/org/membership";
import { readMyInvites, type MyInvite } from "@/lib/org/my-invites";
import { readOrgPage } from "@/lib/org/page-data";
import { supabase, supabaseConfigured } from "@/lib/supabase";
import { monthKey } from "@/lib/v1/account-body";
import type { DeviceRow } from "@/lib/v1/devices-body";
import { SignOutButton } from "@/site/account/sign-out-button";
import { Backup } from "@/site/account/web/backup";
import { Browsers } from "@/site/account/web/browsers";
import { DeleteAccount } from "@/site/account/web/delete-account";
import { JoinOrganization } from "@/site/account/web/join-organization";
import { Organization } from "@/site/account/web/organization";
import { Password } from "@/site/account/web/password";
import { Plan } from "@/site/account/web/plan";
import { Profile } from "@/site/account/web/profile";
import { Refer } from "@/site/account/web/refer";
import { Part } from "@/site/account/web/rows";
import { UsageStatistics } from "@/site/account/web/usage-statistics";
import { YourData } from "@/site/account/web/your-data";
import { Avatar } from "@/site/ui/avatar";
import { ButtonLink } from "@/site/ui/button";
import { Container } from "@/site/ui/container";
import { DarkPage } from "@/site/ui/page-theme";
import { requireEnglish } from "@/site/i18n/server";

export const metadata: Metadata = {
  title: "Your account",
  description: "Your profile, how you sign in, your browsers, your memory backup, your data and your account on coere.ai.",
  robots: { index: false, follow: false },
};

/**
 * Per request, always. The page reads the session only once Supabase is
 * configured, so a build without those settings would otherwise serve one
 * static redirect to sign in, which a signed in person bounces off forever.
 */
export const dynamic = "force-dynamic";

/**
 * /account: the steps a device token may not take (docs/accounts.md 7),
 * signed in on coere.ai, and how the person signs in (3.1). It sets the
 * display name, changes the username and the password, signs this browser out,
 * lists and revokes the browsers Coere is connected in, turns the memory
 * backup on, shows what coere.ai keeps and downloads it, sets usage
 * statistics and the cookie choice, accepts an invite and turns Share my
 * memory on, lets an admin invite someone or make an admin, and deletes the
 * account. It needs no Coere, so it
 * works from a phone when a laptop is lost. Everything else stays in the
 * dashboard, which is Coere's own Console.
 */
export default async function AccountPage() {
  // In English only for now; /es/sign-in and the rest are a 404.
  await requireEnglish();
  const user = await requireUser("/account");
  const ready = supabaseConfigured();
  const [devices, profile, membership, fresh, held, usage, invites, growth, avatar] = await Promise.all([
    ready ? listDevices(user.id).catch((): DeviceRow[] => []) : Promise.resolve<DeviceRow[]>([]),
    ready ? supabase().from("profiles").select("username, display_name, memory_sync, include_sensitive").eq("id", user.id).maybeSingle().then((r) => r.data) : Promise.resolve(null),
    ready ? readMembership(user.id).catch(() => null) : Promise.resolve(null),
    signedInJustNow(),
    ready ? readHeld(supabase() as unknown as ExportDb, user.id, monthKey()).catch((): Held | null => null) : Promise.resolve<Held | null>(null),
    ready ? readUsageChoice(supabase() as unknown as UsageDb, user.id) : Promise.resolve<UsageChoice>({ on: true, at: null, ready: false }),
    ready ? readMyInvites(user.id).catch((): MyInvite[] => []) : Promise.resolve<MyInvite[]>([]),
    ready ? loadAccountGrowth(user.id) : Promise.resolve<AccountGrowth | null>(null),
    ready ? avatarOf(user.id) : Promise.resolve(null),
  ]);
  const username = (profile?.username as string | null | undefined) ?? null;
  const org = membership?.role === "admin" ? await readOrgPage(membership).catch(() => null) : null;

  return (
    <DarkPage>
      <section className="pt-16 pb-28 md:pt-24 md:pb-36">
        <Container>
          <div className="mx-auto max-w-[720px]">
            <div className="flex items-center gap-4">
              <Avatar src={avatar} name={(profile?.display_name as string | null) ?? username} size={56} />
              <h1 className="text-[2rem] leading-[1.1] font-medium tracking-[-0.04em] text-neutral-950 dark:text-white md:text-[2.5rem]">Your account</h1>
            </div>
            <p className="mt-4 text-[17px] leading-relaxed text-neutral-500 dark:text-white/65">
              Signed in as <span className="text-neutral-950 break-all dark:text-white">{username ?? "your account"}</span>. Your dashboard runs inside Coere; these steps are here so they work from any browser.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <ButtonLink href="/dashboard" variant="secondary">
                Open the dashboard
              </ButtonLink>
              <SignOutButton variant="secondary" next="/sign-in" coere />
            </div>
            <div className="mt-14 space-y-14">
              <Profile displayName={(profile?.display_name as string | null) ?? null} username={username} />
              {growth ? <Plan line={planLine(growth)} /> : null}
              {growth?.code ? (
                <div id="refer" className="scroll-mt-28">
                  <Refer
                    link={referralLink(growth.code)}
                    invited={growth.invited}
                    joined={growth.joined}
                    qualified={growth.qualified}
                    earned={creditDollars(growth.earnedMicros)}
                    balance={creditDollars(growth.creditMicros)}
                  />
                </div>
              ) : null}
              <Password />
              <Part title="Sign out" line="Sign out of coere.ai in this browser. Coere in this browser signs out too.">
                <SignOutButton variant="secondary" coere />
              </Part>
              <div id="browsers" className="scroll-mt-28">
                <Browsers devices={devices} />
              </div>
              <div id="backup" className="scroll-mt-28">
                <Backup sync={Boolean(profile?.memory_sync)} includeSensitive={Boolean(profile?.include_sensitive)} />
              </div>
              <div id="your-data" className="scroll-mt-28">
                <YourData held={held} sharing={usage.on} />
              </div>
              <div id="usage-statistics" className="scroll-mt-28">
                <UsageStatistics on={usage.on} since={usage.at} />
              </div>
              <div id="organization" className="scroll-mt-28">
                <JoinOrganization
                  invites={membership ? [] : invites.map((i) => ({ id: i.id, orgName: i.orgName, invitedBy: i.invitedBy }))}
                  sharing={membership && !membership.shareMemory ? { orgName: membership.name } : null}
                />
              </div>
              {org ? <Organization name={org.name} members={org.members.map((m) => ({ userId: m.userId, name: m.name, role: m.role }))} /> : null}
              <div id="delete-account" className="scroll-mt-28">
                <DeleteAccount username={username ?? ""} fresh={fresh} signInAgain={<SignOutButton variant="secondary" label="Sign in again" next="/sign-in?next=%2Faccount" />} />
              </div>
            </div>
          </div>
        </Container>
      </section>
    </DarkPage>
  );
}
