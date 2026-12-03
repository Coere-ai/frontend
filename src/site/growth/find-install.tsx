"use client";

import { useEffect } from "react";

import { sendToExtension } from "@/lib/connect/bridge";
import { parseInstallId } from "@/lib/growth/install-id";
import { helloAddress } from "@/lib/growth/sign-up-gate";

/**
 * The sign up page's quiet look for an installed Coere, once the gate
 * refused this visit: it asks coere.hello of each candidate id (the one
 * this browser connected, then the store's), 1.5 seconds each at most. On
 * an answer with an install id it hands the id to the server (`passOn`),
 * which takes it as an update's install ping would, and only when the
 * server took it opens sign up again with it, marked `h=1`. The page never
 * renders this on a marked visit, so it reloads itself at most once, and
 * never to an id the server would refuse. Nothing changes on screen while
 * it asks. Without the extension bridge it does nothing.
 */
export function FindInstall({
  candidates,
  next,
  passOn,
}: {
  candidates: string[];
  next: string;
  passOn: (installId: string, version: string | null) => Promise<boolean>;
}) {
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const id of candidates) {
        const r = await sendToExtension(id, { type: "coere.hello" }, 1500);
        if (!live) return;
        if (!r.ok || typeof r.answer !== "object" || r.answer === null) continue;
        const answer = r.answer as { installId?: unknown; version?: unknown };
        const found = parseInstallId(answer.installId);
        if (!found) continue;
        const taken = await passOn(found.id, typeof answer.version === "string" ? answer.version : null).catch(() => false);
        if (live && taken) location.replace(helloAddress(found.id, next));
        return;
      }
    })();
    return () => {
      live = false;
    };
  }, [candidates, next, passOn]);
  return null;
}
