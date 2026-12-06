// Stands in front of apps/cloud in the thin v4 walkthrough, as
// COERE_CLOUD_ORIGIN, and passes every request on as it came. While a
// rules document is set (the walkthrough's kill switch and minimum version
// steps), it answers `GET /api/v1/cloud/rules` with that document instead,
// so the site's front door reads the switches it would read from a
// published file. The site checks the document's shape, not its signature
// (the extension checks that), so a document signed by no key the
// extension holds turns things off on the server and nowhere else.

import { createServer, request } from "node:http";
import { brotliDecompressSync, gunzipSync, inflateSync } from "node:zlib";

const RULES = "/api/v1/cloud/rules";

export async function startCloudProxy(targetPort) {
  let rules = null;
  const seen = { forwarded: 0, rules: 0, answers: [] };
  const server = createServer((req, res) => {
    if (rules && req.method === "GET" && req.url.split("?")[0] === RULES) {
      seen.rules += 1;
      res.writeHead(200, { "content-type": "application/json", "x-coere-rules-seq": String(rules.seq), "cache-control": "no-store" });
      res.end(JSON.stringify(rules));
      return;
    }
    seen.forwarded += 1;
    const up = request({ host: "127.0.0.1", port: targetPort, method: req.method, path: req.url, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      // The chat routes' answers name keys, outcomes and reasons, never chat text: kept for a step's notes.
      if (req.url.startsWith("/api/v1/cloud/chats")) {
        const chunks = [];
        r.on("data", (c) => chunks.push(c));
        r.on("end", () => {
          const raw = Buffer.concat(chunks);
          const enc = String(r.headers["content-encoding"] ?? "");
          let text;
          try {
            text = (enc.includes("br") ? brotliDecompressSync(raw) : enc.includes("gzip") ? gunzipSync(raw) : enc.includes("deflate") ? inflateSync(raw) : raw).toString("utf8");
          } catch {
            text = `(${raw.length} bytes)`;
          }
          seen.answers.push(`${req.method} ${req.url} ${r.statusCode} ${text.slice(0, 300)}`);
        });
      }
      r.pipe(res);
    });
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(up);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    port: server.address().port,
    seen,
    /** Serves this document at /rules, or apps/cloud's own again with null. */
    setRules: (doc) => {
      rules = doc;
    },
    close: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

/** A rules document of the contract's shape (coere-v2 docs/design/v4-thin.md 6.1) with every switch on, then `over`. */
export function rulesDoc(seq, over = {}) {
  return {
    schema: 1,
    seq,
    issued: new Date().toISOString(),
    minVersion: "0.0.0",
    flags: { capture: true, autoCapture: true, import: true, sites: {} },
    sites: {},
    sig: { kid: "walkthrough-unsigned", alg: "ES256", value: "AAAA" },
    ...over,
  };
}
