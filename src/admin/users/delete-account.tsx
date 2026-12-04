"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";

import { deleteAccount } from "@/app/(app)/admin/users/actions";
import { confirmMatches, confirmNoun, type DeletionPreview } from "@/lib/admin/account-deletion";

import { definitionOf } from "../metrics/registry";
import { getJson } from "../tools/server";
import { Button, Card, fieldClass, fieldStyle, Label, Status } from "../controls";

/**
 * Delete account on one account's page. The first button reads what goes
 * (GET /api/admin/users/<id>/deletion); the admin types the username (or
 * the email or id when there is none) and the button reads Delete account.
 * The server checks the match again and runs the self service deletion.
 */
export function DeleteAccountCard({ userId }: { userId: string }) {
  const router = useRouter();
  const field = useId();
  const [preview, setPreview] = useState<DeletionPreview | null>(null);
  const [typed, setTyped] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const open = () =>
    start(async () => {
      setMessage(null);
      try {
        setPreview(await getJson<DeletionPreview>(`/api/admin/users/${userId}/deletion`));
      } catch (err) {
        setMessage(err instanceof Error ? err.message : "Could not read the account.");
      }
    });

  const go = () =>
    start(async () => {
      if (!preview) return;
      const r = await deleteAccount({ userId: preview.id, confirm: typed }).catch(() => ({ ok: false as const, error: "That did not reach the server. Try again." }));
      if (r.ok) {
        setMessage(r.notice);
        router.push("/admin/users");
      } else setMessage(r.error);
    });

  const matches = preview ? confirmMatches(typed, preview) : false;

  return (
    <Card title="Delete account" def={definitionOf("users.delete-account")}>
      {!preview ? (
        <Button type="button" disabled={pending} onClick={open}>
          Delete account
        </Button>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (matches && !preview.refusal) go();
          }}
          className="space-y-3"
        >
          <ul className="space-y-1 text-[13px] leading-[1.5] text-[color:var(--color-ink)]">
            {preview.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
          {preview.refusal ? (
            <p className="text-[13px]" style={{ color: "var(--color-negative)" }}>
              {preview.refusal}
            </p>
          ) : (
            <>
              <div>
                <Label htmlFor={field}>
                  Type <span className="font-mono text-[color:var(--color-ink)]">{preview.confirmWord}</span> to confirm
                </Label>
                <input
                  id={field}
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={320}
                  aria-label={`Type the ${confirmNoun(preview)} to confirm`}
                  className={fieldClass}
                  style={fieldStyle}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => {
                    setPreview(null);
                    setTyped("");
                  }}>
                  Cancel
                </Button>
                <Button strong disabled={pending || !matches}>
                  Delete account
                </Button>
              </div>
            </>
          )}
        </form>
      )}
      <Status text={message} />
    </Card>
  );
}
