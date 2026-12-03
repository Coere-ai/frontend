"use client";

import { useEffect } from "react";

import { sendToExtension } from "@/lib/connect/bridge";
import { parseInstallId } from "@/lib/growth/install-id";

/**
 * The sign up page's quiet look for an installed Coere, when the address
 * carried no install id: it asks coere.hello of each candidate id (the one
 * this browser connected, then the store's), 1.5 seconds each at most, and
 * on an answer with an install id opens sign up again with it. Nothing
 * changes on screen while it asks. Without the extension bridge it does
 * nothing.
 */
export function FindInstall({ candidates, next }: { candidates: string[]; next: string }) {
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const id of candidates) {
        const r = await sendToExtension(id, { type: "coere.hello" }, 1500);
        if (!live) return;
        if (!r.ok || typeof r.answer !== "object" || r.answer === null) continue;
        const found = parseInstallId((r.answer as { installId?: unknown }).installId);
        if (found) {
          location.replace(`/sign-up?i=${found.id}&next=${encodeURIComponent(next)}`);
          return;
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [candidates, next]);
  return null;
}
