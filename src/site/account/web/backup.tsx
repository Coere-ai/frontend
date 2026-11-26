"use client";

import { useActionState } from "react";

import { setBackupSwitch, type FormState } from "@/app/[lang]/(site)/account/actions";
import { FormStatus } from "@/site/account/auth-shell";

import { switchLabel, switchQuestion, type BackupField } from "./backup-switch";
import { ConfirmButton } from "./confirm-button";
import { Part, Row, rowButtonClass } from "./rows";

const initial: FormState = { error: null, notice: null };

/**
 * The two memory backup switches. Coere's Settings can turn them off; only
 * this page turns them on, signed in on coere.ai, so a token copied from a
 * browser cannot start sending memory here (docs/accounts.md 8.12).
 * Turning the backup off deletes the copy, so it asks first. A switch reads
 * Turning on or Turning off while it saves, and says so when it did not.
 */
export function Backup({ sync, includeSensitive }: { sync: boolean; includeSensitive: boolean }) {
  return (
    <Part title="Memory backup" line="With the backup on, Coere keeps a copy of your memory file on coere.ai. Turning it off removes that copy.">
      <ul className="divide-y divide-neutral-100 dark:divide-white/10">
        <Row name="Back up memory to coere.ai" detail={sync ? "On" : "Off"}>
          <Switch field="sync" on={sync} />
        </Row>
        <Row name="Include sensitive memories in the backup" detail={!sync ? "Waits until the backup is on" : includeSensitive ? "On" : "Off"}>
          {sync ? <Switch field="includeSensitive" on={includeSensitive} /> : null}
        </Row>
      </ul>
    </Part>
  );
}

function Switch({ field, on }: { field: BackupField; on: boolean }) {
  const [state, action, pending] = useActionState(setBackupSwitch, initial);
  const question = switchQuestion(field, on);
  const label = switchLabel(on, pending);
  return (
    <form action={action} className="flex flex-col items-end gap-1">
      <input type="hidden" name={field} value={on ? "off" : "on"} />
      {question ? (
        <ConfirmButton question={question} disabled={pending} className={`${rowButtonClass} disabled:opacity-60`}>
          {label}
        </ConfirmButton>
      ) : (
        <button type="submit" disabled={pending} className={`${rowButtonClass} disabled:opacity-60`}>
          {label}
        </button>
      )}
      <FormStatus error={state.error} />
    </form>
  );
}
