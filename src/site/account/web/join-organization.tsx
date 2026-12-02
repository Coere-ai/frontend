"use client";

import { useActionState } from "react";

import { acceptOrgInvite, shareMemoryOn, type FormState } from "@/app/[lang]/(site)/account/actions";
import { FormStatus } from "@/site/account/auth-shell";

import { ConfirmButton } from "./confirm-button";
import { Part, Row, rowButtonClass } from "./rows";

const initial: FormState = { error: null, notice: null };

/**
 * Joining an organization and sharing memory with it. Both start sending
 * the person's memory to the organization, which a copied device token must
 * not be able to do, so they happen here, signed in. Declining an invite,
 * leaving and turning sharing off stay in Coere.
 */
export function JoinOrganization({
  invites,
  sharing,
}: {
  invites: Array<{ id: string; orgName: string; invitedBy: string | null }>;
  /** The person's organization when they are in one and do not share their memory with it. */
  sharing: { orgName: string } | null;
}) {
  const [accept, acceptAction, accepting] = useActionState(acceptOrgInvite, initial);
  const [share, shareAction, turning] = useActionState(shareMemoryOn, initial);
  if (invites.length === 0 && !sharing) return null;
  return (
    <Part title="Organization" line="Joining an organization or sharing your memory with it starts here. Coere then sends the sections the organization shares. You can stop sharing or leave in Coere.">
      {invites.length > 0 ? (
        <form action={acceptAction}>
          <ul className="divide-y divide-neutral-100 dark:divide-white/10">
            {invites.map((i) => (
              <Row key={i.id} name={i.orgName} detail={i.invitedBy ? `Invited by ${i.invitedBy}` : "Invited"}>
                <ConfirmButton
                  question={`Join ${i.orgName}? Your shared sections go into its graph.`}
                  name="inviteId"
                  value={i.id}
                  disabled={accepting}
                  className={`${rowButtonClass} disabled:opacity-60`}
                >
                  Join
                </ConfirmButton>
              </Row>
            ))}
          </ul>
          <FormStatus error={accept.error} notice={accept.notice} />
        </form>
      ) : null}
      {sharing ? (
        <form action={shareAction} className={invites.length > 0 ? "mt-6" : undefined}>
          <ul className="divide-y divide-neutral-100 dark:divide-white/10">
            <Row name="Share my memory" detail={`Off. ${sharing.orgName} does not get your shared sections.`}>
              <ConfirmButton
                question={`Share your memory with ${sharing.orgName}? Its members see the sections it shares.`}
                name="share"
                value="on"
                disabled={turning}
                className={`${rowButtonClass} disabled:opacity-60`}
              >
                Turn on
              </ConfirmButton>
            </Row>
          </ul>
          <FormStatus error={share.error} notice={share.notice} />
        </form>
      ) : null}
    </Part>
  );
}
