"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";

import { askCoere, decide, type ButtonWhy } from "@/lib/connect/auto";
import { extensionRuntime, sendToExtension } from "@/lib/connect/bridge";
import { deviceName } from "@/lib/connect/device-name";
import { loadedAddress, loadedElsewhere } from "@/lib/connect/loaded-path";
import type { ConnectParams } from "@/lib/connect/params";
import { markTried, triedHere } from "@/lib/connect/tried";

import { connectExtension } from "./actions";
import { AccountCard, Connected, Heading } from "./connect-views";

/** What each way of failing tells the person, in the order they are likely to meet them. */
const PROBLEMS = {
  missing: "Open this page in Chrome with Coere installed, then press Connect Coere.",
  no_answer: "Coere did not answer. Open this page in Chrome with Coere installed, then press Connect Coere.",
  timeout: "Coere did not answer in time. Check it is turned on in this browser, then press Connect Coere.",
  state: "This link is out of date. Click Sign in in Coere to get a new one.",
  exchange: "Coere could not finish connecting. Press Connect Coere to try again.",
  signed_out: "You were signed out. Reload this page to sign in again.",
  refused: "This link can't connect Coere. Click Sign in in Coere to get a new one.",
  unavailable: "Connecting is not available right now. Try again in a minute.",
} as const;

type Problem = keyof typeof PROBLEMS;

/** The line under the account while the button shows, by why it shows. */
const WARNING = "Coere in this browser will use this account. Only connect if you opened this page from Coere.";
const OTHER_ACCOUNT = "Coere in this browser uses another account now. Connect only if you want it to use this one.";

/** checking: asking Coere; ready: the button; working: making and handing over the code; done: connected now; already: connected before. */
type Stage = "checking" | "ready" | "working" | "done" | "already";

/** The extension's answer to `coere.connect`, or the problem it names. */
function readAnswer(answer: unknown): Problem | null {
  const value = answer as { ok?: unknown; reason?: unknown } | null;
  if (value?.ok === true) return null;
  return value?.reason === "state" ? "state" : "exchange";
}

/**
 * The connect step. It first asks Coere in this browser whether this exact
 * request is its own (auto.ts). When it is, and the account is the one
 * Coere expects, it connects with no press. Otherwise it shows the button
 * and the warning, so a link someone else sent cannot connect anything on
 * its own. The server action checks everything again either way.
 */
export function ConnectCard({
  username,
  userId,
  params,
  intent,
  switchBefore,
  switchAfter,
}: {
  username: string | null;
  userId: string;
  params: ConnectParams;
  /** The person signed in or made the account on the way here (intent.ts). */
  intent: boolean;
  /** Use another account, before connecting: leaves Coere as it is. */
  switchBefore: ReactNode;
  /** Use another account, once connected: disconnects Coere too. */
  switchAfter: ReactNode;
}) {
  const [stage, setStage] = useState<Stage>("checking");
  const [why, setWhy] = useState<ButtonWhy | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [, startTransition] = useTransition();
  // One run of the check per page, even when React runs the effect twice.
  const asked = useRef(false);
  // One connect at a time, whether a press or the page started it.
  const busy = useRef(false);

  function connect() {
    if (busy.current) return;
    setProblem(null);
    // Checked first, so a browser that cannot reach Coere never makes a code.
    if (!extensionRuntime()) {
      setStage("ready");
      setProblem("missing");
      return;
    }
    busy.current = true;
    setStage("working");
    startTransition(async () => {
      const made = await connectExtension({ ...params, deviceName: deviceName(navigator.userAgent) });
      const failed = made.ok ? await handOver(made.code) : made.reason;
      busy.current = false;
      if (failed) {
        setProblem(failed);
        setStage("ready");
      } else setStage("done");
    });
  }

  async function handOver(code: string): Promise<Problem | null> {
    const sent = await sendToExtension(params.ext, { type: "coere.connect", code, state: params.state });
    return sent.ok ? readAnswer(sent.answer) : sent.reason;
  }

  useEffect(() => {
    // Arrived here by a client side navigation (from sign in), Coere would see its message come from
    // the page the document loaded at and turn it away, so the page loads itself once as a whole.
    if (loadedElsewhere(loadedAddress(), window.location.pathname)) {
      window.location.reload();
      return;
    }
    if (asked.current) return;
    asked.current = true;
    // With no bridge in this browser both questions answer `missing` at once, and the button shows.
    void askCoere(sendToExtension, params.ext, params.state).then((answers) => {
      const verdict = decide({ ...answers, userId, intent, tried: triedHere(params.state) });
      if (verdict.do === "connected") return setStage("already");
      if (verdict.do === "connect" && markTried(params.state)) return connect();
      setWhy(verdict.do === "button" ? verdict.why : null);
      if (verdict.do === "button" && verdict.why === "timeout") setProblem("timeout");
      setStage("ready");
    });
    // Runs once per page: the params and the person cannot change without a new page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (stage === "done") return <Connected username={username} lede="Your setup opens in Coere." switchAccount={switchAfter} />;
  if (stage === "already") return <Connected username={username} lede="Coere in this browser already uses this account. You can close this tab." switchAccount={switchAfter} />;

  const ready = stage === "ready";
  return (
    <>
      <Heading
        title="Connect Coere to your account"
        lede={ready ? "One press links Coere in this browser to your account." : stage === "working" ? "Linking Coere in this browser to your account." : "Checking with Coere in this browser."}
      />
      <div className="mt-8">
        <AccountCard
          username={username}
          line={ready ? (why === "other_account" ? OTHER_ACCOUNT : WARNING) : null}
          busy={!ready}
          busyLabel={stage === "working" ? "Connecting" : "Checking"}
          error={problem ? PROBLEMS[problem] : null}
          onConnect={connect}
        />
        <div className="mt-6 flex justify-center">{switchBefore}</div>
      </div>
    </>
  );
}
