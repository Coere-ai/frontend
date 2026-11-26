import type { Held } from "@/lib/account/export";

import { DownloadLink } from "./download-link";
import { Part, Row, rowButtonClass } from "./rows";

/**
 * Your data: what coere.ai keeps for the account, in counts and dates, with
 * Download my data (the whole JSON file) and Download memory file. The
 * backup switch and Delete account stay in their own parts; this links to
 * them rather than adding a second switch.
 */
export function YourData({ held, sharing }: { held: Held | null; sharing: boolean }) {
  return (
    <Part title="Your data" line="What coere.ai keeps for your account. Your chats are never on coere.ai. Download my data gives you all of it as one file.">
      {held ? (
        <ul className="divide-y divide-neutral-100 dark:divide-white/10">
          <Row name="Profile" detail={profileLine(held)} />
          <Row name="Browsers" detail={held.browsers === 1 ? "1 connected browser" : `${count(held.browsers)} connected browsers`}>
            <a href="#browsers" className={rowButtonClass}>
              See browsers
            </a>
          </Row>
          <Row name="Memory copy" detail={held.memory ? `${size(held.memory.bytes)}, ${quantity(held.memory.memories, "memory", "memories")}${held.memory.at ? `, from ${day(held.memory.at)}` : ""}` : "No copy on coere.ai"}>
            {held.memory ? (
              <DownloadLink kind="memory" href="/api/account/memory-file">
                Download memory file
              </DownloadLink>
            ) : (
              <a href="#backup" className={rowButtonClass}>
                Memory backup
              </a>
            )}
          </Row>
          <Row name="AI use this month" detail={`${quantity(held.month.requests, "request", "requests")}, ${quantity(held.month.tokens, "token", "tokens")}`} />
          <Row name="Synced settings" detail={settingsLine(held.settings)} />
          <Row name="Usage statistics" detail={!sharing ? "Not shared" : held.activity ? `${quantity(held.activity.chatsSaved, "chat saved", "chats saved")}, memory sent ${count(held.activity.memorySent)} times, ${quantity(held.activity.tokensSent, "token sent", "tokens sent")}` : "Shared"} />
          <Row name="Download my data" detail="One JSON file of everything above, as stored.">
            <DownloadLink kind="data" href="/api/account/export">
              Download
            </DownloadLink>
          </Row>
          <Row name="Delete account" detail="Removes your account and what it holds.">
            <a href="#delete-account" className={rowButtonClass}>
              Delete account
            </a>
          </Row>
        </ul>
      ) : (
        <p className="text-[15px] text-neutral-500 dark:text-white/65">coere.ai could not read your data just now. Reload the page to try again.</p>
      )}
    </Part>
  );
}

const count = (n: number) => n.toLocaleString("en-US");
const quantity = (n: number, one: string, many: string) => `${count(n)} ${n === 1 ? one : many}`;

function day(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function size(bytes: number): string {
  if (bytes < 1_000) return `${count(bytes)} bytes`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1_000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

function profileLine(h: Held): string {
  const parts = [h.username ?? "No username yet"];
  if (h.displayName) parts.push(h.displayName);
  if (h.joined) parts.push(`joined ${day(h.joined)}`);
  return parts.join(", ");
}

function settingsLine(s: Held["settings"]): string {
  if (!s) return "None synced yet";
  const blocked = s.blockedSites > 0 ? `, with ${quantity(s.blockedSites, "site", "sites")} Browser Use may not open` : "";
  return `${quantity(s.keys, "group", "groups")} of settings${blocked}${s.at ? `, changed ${day(s.at)}` : ""}`;
}
