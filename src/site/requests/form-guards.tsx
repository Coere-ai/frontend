"use client";

import { useEffect, useState } from "react";

import { startRequestForm } from "@/lib/requests/actions";
import { HONEYPOT_FIELD, TOKEN_FIELD } from "@/lib/requests/fields";

/**
 * The signed time this form opened, asked of the server once when it first
 * shows (docs/security.md 13). Until it arrives the field is empty, and a
 * send that fast is refused with a line to try again.
 */
export function useFormToken(): string {
  const [token, setToken] = useState("");
  useEffect(() => {
    let live = true;
    startRequestForm().then(
      (t) => live && setToken(t),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  return token;
}

/**
 * The two hidden fields every request form sends: the signed open time,
 * and the honeypot. The honeypot sits off screen, out of the tab order and
 * hidden from screen readers, with a label a person would never fill.
 */
export function FormGuards({ token }: { token: string }) {
  return (
    <>
      <input type="hidden" name={TOKEN_FIELD} value={token} />
      <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
        <label>
          Leave this empty
          <input type="text" name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" defaultValue="" />
        </label>
      </div>
    </>
  );
}
