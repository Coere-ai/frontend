import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { headers } from "next/headers";

import { isSignedIn } from "@/lib/auth/session";
import { addressOf, logSecurityEvent } from "@/lib/security/events";
import { hitLimit, ipSubject } from "@/lib/security/limit";
import { supabaseConfigured } from "@/lib/supabase";

import { TOO_FAST } from "../action";
import { json, notFound, PRIVATE } from "../http";

import { SERVER_DEPS } from "./deps";
import { runTurn, type TurnClient } from "./loop";
import { checkMessages, decisionsIn, MAX_BODY_BYTES } from "./messages";
import { line, type StreamEvent } from "./protocol";
import { assistantSpendRefusal, recordAssistantUsage } from "./spend";
import { isActTool } from "./tools";

/**
 * The assistant route's checks, in order: the admin session (a bare 404
 * without it, as every admin route answers), the caller's own origin, the
 * storage and the API key, the admin write limit and the assistant's own
 * tighter one, then the conversation itself. Then one turn streams back.
 * Nothing of the conversation is stored: it lives in the browser.
 */

let client: Anthropic | null = null;
/** Reads ANTHROPIC_API_KEY from the environment, as the official SDK does. */
const sdk = (): TurnClient => {
  client ??= new Anthropic();
  return { stream: (params, options) => client!.beta.messages.stream(params, options) };
};

function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === new URL(req.url).host;
  } catch {
    return false;
  }
}

export async function handleAssistant(req: Request): Promise<Response> {
  if (!(await isSignedIn())) return notFound();
  if (!sameOrigin(req)) return notFound();
  if (!supabaseConfigured()) return json(503, { error: "Storage is not configured." });
  if (!process.env.ANTHROPIC_API_KEY) return json(503, { error: "The assistant needs ANTHROPIC_API_KEY on the server." });

  const head = await headers();
  const subject = ipSubject(addressOf(head));
  for (const name of ["admin_action.ip", "admin_assistant.ip"] as const) {
    if (!(await hitLimit(name, subject)).allowed) {
      await logSecurityEvent("rate_limited", { headers: head, route: "/admin", reason: "Admin write limit (assistant)" });
      return json(429, { error: TOO_FAST });
    }
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return json(413, { error: "This chat is long. Clear it and ask again." });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "The conversation could not be read." });
  }
  const checked = checkMessages(body);
  if (!checked.ok) return json(400, { error: checked.error });

  // What the admin allowed or denied last time, logged as the terminal's changes are: the tool and the choice, no names.
  for (const d of decisionsIn(checked.messages, isActTool)) console.info(`[admin/assistant] ${d.tool} ${d.allowed ? "allowed" : "denied"}`);

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (e: StreamEvent) => {
        try {
          controller.enqueue(encoder.encode(line(e)));
        } catch {
          // The browser went away; the turn finishes and is dropped.
        }
      };
      try {
        await runTurn({
          client: sdk(),
          deps: SERVER_DEPS,
          spend: { refusal: assistantSpendRefusal, record: recordAssistantUsage },
          messages: checked.messages,
          emit,
          signal: req.signal,
        });
      } catch (err) {
        console.error("[admin/assistant] turn failed:", err instanceof Error ? err.name : "unknown");
        emit({ type: "error", error: "The assistant stopped. Try again in a minute." });
      } finally {
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
  });
  return new Response(stream, { status: 200, headers: { ...PRIVATE, "content-type": "application/x-ndjson; charset=utf-8", "x-accel-buffering": "no" } });
}
