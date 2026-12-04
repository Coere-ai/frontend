import type { BridgeResult } from "./bridge";

/**
 * Whether /connect may connect Coere without the press (docs/accounts.md
 * section 4, step 4). The press was there so a link someone else made could
 * not connect this browser on its own. The page now asks Coere in this
 * browser first, through the bridge it already has, and connects by itself
 * only when Coere says this exact request is its own and still waiting.
 * Pure apart from the `send` it is handed, so the rule is tested on its own.
 */

/** How long the page waits for Coere's answers before it shows the button. */
export const AUTO_WAIT_MS = 4000;

/**
 * The question "is this request yours?", asked with the message the
 * extension already takes. `coere.connect` with no code: Coere checks the
 * state against its pending record before it reads the code, so it answers
 * `exchange` when the state is its own and fresh, and `state` when it is
 * not. A code that is not one makes no trade and changes nothing there.
 */
export function probeMessage(state: string) {
  return { type: "coere.connect", code: "", state } as const;
}

export const HELLO_MESSAGE = { type: "coere.hello" } as const;

/** What the probe found: Coere's own waiting request, something else, or no answer. */
export type Probe = "pending" | "not_pending" | "silent";

/** Only the exact answer `{ ok: false, reason: "exchange" }` counts as Coere's own request. */
export function readProbe(sent: BridgeResult): Probe {
  if (!sent.ok) return "silent";
  const answer = sent.answer as { ok?: unknown; reason?: unknown } | null;
  return answer?.ok === false && answer.reason === "exchange" ? "pending" : "not_pending";
}

/** The account Coere uses now (null when signed out), or null for no usable answer at all. */
export type Hello = { userId: string | null } | null;

export function readHello(sent: BridgeResult): Hello {
  if (!sent.ok) return null;
  const answer = sent.answer as { ok?: unknown; build?: unknown; signedIn?: unknown; userId?: unknown } | null;
  if (answer?.ok !== true || answer.build !== 4) return null;
  return { userId: answer.signedIn === true && typeof answer.userId === "string" ? answer.userId : null };
}

export interface CoereAnswers {
  probe: Probe;
  timedOut: boolean;
  hello: Hello;
}

type Send = (extensionId: string, message: unknown, timeoutMs: number) => Promise<BridgeResult>;

/** Asks both questions at once and waits at most `waitMs` for each. Never throws. */
export async function askCoere(send: Send, ext: string, state: string, waitMs = AUTO_WAIT_MS): Promise<CoereAnswers> {
  const failed: BridgeResult = { ok: false, reason: "no_answer" };
  const [probe, hello] = await Promise.all([
    send(ext, probeMessage(state), waitMs).catch(() => failed),
    send(ext, HELLO_MESSAGE, waitMs).catch(() => failed),
  ]);
  return { probe: readProbe(probe), timedOut: !probe.ok && probe.reason === "timeout", hello: readHello(hello) };
}

/** Why the page shows the button after all. */
export type ButtonWhy = "silent" | "timeout" | "not_pending" | "other_account" | "tried";

export type Verdict = { do: "connect" } | { do: "connected" } | { do: "button"; why: ButtonWhy };

/**
 * The rule. Connect at once only when Coere answered that this exact
 * request is its own and waiting, and the account is the one Coere expects:
 * Coere is signed out, or already uses this account, or the person signed
 * in or made the account in this same tab on the way here (`intent`). A
 * request this tab already tried on its own (`tried`) is never sent again
 * without a press, so a reload cannot connect twice. A request Coere no
 * longer holds, while Coere uses this account, has already connected.
 */
export function decide(a: CoereAnswers & { userId: string; intent: boolean; tried: boolean }): Verdict {
  if (a.probe === "silent") return { do: "button", why: a.timedOut ? "timeout" : "silent" };
  if (a.probe === "not_pending") return a.hello?.userId === a.userId ? { do: "connected" } : { do: "button", why: "not_pending" };
  if (a.tried) return { do: "button", why: "tried" };
  const expected = a.intent || (a.hello !== null && (a.hello.userId === null || a.hello.userId === a.userId));
  return expected ? { do: "connect" } : { do: "button", why: "other_account" };
}
