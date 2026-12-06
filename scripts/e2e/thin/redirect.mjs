// Loaded with `node --import` into the site's and apps/cloud's processes
// for the thin v4 walkthrough only (scripts/e2e/thin-v4.mjs): a request to
// a host named in COERE_E2E_HOSTS goes to the local stand in instead, so
// the site's own Claude and Jev proxies run as they are (the gate, holds,
// metering and call replay) and only the last hop is fake. Nothing else
// changes. Never part of the site.

const hosts = (() => {
  try {
    return JSON.parse(process.env.COERE_E2E_HOSTS ?? "{}");
  } catch {
    return {};
  }
})();

if (Object.keys(hosts).length > 0) {
  const real = globalThis.fetch;
  globalThis.fetch = function redirected(input, init) {
    const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
    const to = hosts[url.host];
    if (!to) return real.call(this, input, init);
    const moved = `${to}${url.pathname}${url.search}`;
    return typeof input === "string" || input instanceof URL ? real.call(this, moved, init) : real.call(this, new Request(moved, input), init);
  };
}
