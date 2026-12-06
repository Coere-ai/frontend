"use client";

import { useEffect, useRef, useState } from "react";

import { signOut } from "@/lib/auth/sign-out";
import { sendToExtension } from "@/lib/connect/bridge";
import { consoleSrc, hostAddressShown, onboardingSrc } from "@/lib/dashboard/host/console-tab";
import { isSignOutAsk } from "@/lib/dashboard/host/sign-out-message";
import { earlyFrameId, extensionCookie, firstAnswering, hostStep } from "@/lib/dashboard/host/find-extension";
import { helloMessage, readHello } from "@/site/bridge/messages";
import { DarkPage } from "@/site/ui/page-theme";

import { DownloadCoere, InstallNote } from "./install-note";

/**
 * The dashboard host: finds Coere in this browser with coere.hello, then
 * shows only its Console in a frame that fills the window. The Console
 * runs as the extension itself, so every feature it has works here as it
 * does in its own tab. An id the policy does not name yet is remembered in
 * the cookie and the page loads once more; with no Coere answering, the
 * page says how to get it. When the server already allowed the id that is
 * asked first (the coere_ext cookie, the usual case after /connect), the
 * frame is in the page's first HTML, hidden, so the Console loads while
 * hello runs, and shows once that id answers. /welcome frames the extension's onboarding page
 * the same way. Sign out in the Console's rail asks this page, once the
 * extension has disconnected, to sign the site out too (sign-out-message.ts).
 * The host's own page is in the dark theme like the rest of the site, so
 * the window is near black, never white, until the frame draws itself.
 */

/** Which of the extension's pages the host frames: the Console at a section, or the onboarding with its query. */
export type FrameTarget = { page: "console"; tab: string; tour?: boolean; finish?: boolean } | { page: "onboarding"; query: Record<string, string> };

const srcFor = (id: string, target: FrameTarget): string =>
  target.page === "console" ? consoleSrc(id, target.tab, target.tour === true, target.finish === true) : onboardingSrc(id, target.query);

type View = { kind: "checking" } | { kind: "frame"; id: string } | { kind: "missing" };

/** Each id gets this long to answer; an id with no extension answers at once with an error. */
const HELLO_WAIT_MS = 3000;
/** Holds the id the last reload was for, so a reload can never repeat for the same id. */
const RELOADED_KEY = "coere.dashboard.reloaded";

function readReloaded(): string | null {
  try {
    return sessionStorage.getItem(RELOADED_KEY);
  } catch {
    return null;
  }
}

function writeReloaded(id: string | null): void {
  try {
    if (id) sessionStorage.setItem(RELOADED_KEY, id);
    else sessionStorage.removeItem(RELOADED_KEY);
  } catch {
    // Without session storage the page still works; it may only reload once more.
  }
}

async function answersHello(id: string): Promise<boolean> {
  const sent = await sendToExtension(id, helloMessage(), HELLO_WAIT_MS);
  return sent.ok && readHello(sent.answer) !== null;
}

export function ConsoleHost({ target, frameId, candidates, storeHref = "/install" }: { target: FrameTarget; frameId: string | null; candidates: string[]; storeHref?: string }) {
  const [view, setView] = useState<View>({ kind: "checking" });
  const frame = useRef<HTMLIFrameElement>(null);
  const key = candidates.join(",");
  const shownId = view.kind === "frame" ? view.id : null;
  // The frame that loads while hello runs, hidden; another answer replaces or removes it.
  const loadingId = view.kind === "frame" ? view.id : view.kind === "checking" ? earlyFrameId(frameId, candidates) : null;

  // The framed extension's Sign out: only from this frame, at its own origin, with the one fixed type.
  useEffect(() => {
    if (!shownId) return;
    let signingOut = false;
    const onMessage = (e: MessageEvent) => {
      if (signingOut || !isSignOutAsk(e, { origin: `chrome-extension://${shownId}`, window: frame.current?.contentWindow ?? null })) return;
      signingOut = true;
      const form = new FormData();
      form.set("next", "/sign-in");
      void signOut(form);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [shownId]);

  useEffect(() => {
    let live = true;
    firstAnswering(key ? key.split(",") : [], answersHello).then((found) => {
      if (!live) return;
      const step = hostStep(found, frameId, readReloaded());
      if (step.kind === "reload") {
        writeReloaded(step.id);
        document.cookie = extensionCookie(step.id, location.protocol === "https:");
        location.reload();
        return;
      }
      writeReloaded(null);
      setView(step);
    });
    return () => {
      live = false;
    };
  }, [key, frameId]);

  // Cori's tour and the finish screen play once: the frame has them, so a reload of this page plays neither again.
  const onConsole = target.page === "console";
  useEffect(() => {
    if (!shownId || !onConsole) return;
    const next = hostAddressShown(location.href);
    if (next) history.replaceState(history.state, "", next);
  }, [shownId, onConsole]);

  if (view.kind === "missing") {
    if (target.page === "onboarding") return <InstallNote page="onboarding" />;
    return <DownloadCoere storeHref={storeHref} reload={typeof location === "undefined" ? "/dashboard" : location.pathname + location.search} />;
  }
  const shown = view.kind === "frame";
  // One tree for both states, so the frame that loaded hidden is the one that shows, never loaded twice.
  return (
    <main aria-busy={shown ? undefined : true}>
      <DarkPage className="min-h-screen">
        {shown ? null : (
          <p role="status" className="sr-only">
            Opening Coere
          </p>
        )}
        {loadingId ? (
          <iframe
            key={loadingId}
            ref={frame}
            src={srcFor(loadingId, target)}
            title="Coere"
            allow="clipboard-write"
            className={`fixed inset-0 h-full w-full border-0 bg-night ${shown ? "" : "invisible"}`}
          />
        ) : null}
      </DarkPage>
    </main>
  );
}
