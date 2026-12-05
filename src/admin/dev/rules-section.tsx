"use client";

import { useEffect, useState } from "react";

import { sendToExtension, type BridgeResult } from "@/lib/connect/bridge";
import { publishedLines, readPublishedRules, refreshLine, REFRESH_MESSAGE, RULES_PATH, type PublishedView } from "@/lib/admin/rules-publish";
import { Section } from "@/stats/panel/ui";

import { Button, Status } from "../controls";

/**
 * The Dev page's Rules section (docs/admin.md 14.2): the rules coere.ai
 * serves now, and **Publish rules**, which asks this browser's Coere to
 * fetch them at once (`coere.rules.refresh`). CI signs and publishes the
 * rules; this page holds no key and changes nothing on the server.
 * `extensionIds` are the ids this browser's Coere may have, best first.
 */
export function RulesSection({ extensionIds }: { extensionIds: string[] }) {
  const [view, setView] = useState<PublishedView | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    void fetch(RULES_PATH, { cache: "no-store" })
      .then(async (res) => readPublishedRules(res.status, await res.text()))
      .catch((): PublishedView => ({ kind: "error" }))
      .then((v) => {
        if (live) setView(v);
      });
    return () => {
      live = false;
    };
  }, [tick]);

  const publish = async () => {
    setPending(true);
    setMessage(null);
    const results: BridgeResult[] = [];
    for (const id of extensionIds) {
      const r = await sendToExtension(id, REFRESH_MESSAGE, 10_000);
      results.push(r);
      if (r.ok) break;
    }
    setMessage(refreshLine(results));
    setPending(false);
    setTick((t) => t + 1);
  };

  return (
    <Section
      title="Rules"
      control={
        <Button type="button" onClick={publish} disabled={pending}>
          {pending ? "Publishing" : "Publish rules"}
        </Button>
      }
    >
      <div className="space-y-1 text-[13px] text-[color:var(--color-ink)]">
        {(view ? publishedLines(view) : ["Reading the published rules."]).map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p className="text-[color:var(--color-muted)]">
          CI signs and publishes the rules when their files change on main. Publish rules makes this browser&apos;s Coere fetch them now.
        </p>
      </div>
      <div className="mt-3">
        <Status text={message} />
      </div>
    </Section>
  );
}
