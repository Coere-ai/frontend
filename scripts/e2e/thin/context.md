# scripts/e2e/thin

The parts of the thin v4 walkthrough (`../thin-v4.mjs`): the whole stack on this computer, the browser, and the person's journey step by step.

| Name | What it does |
|---|---|
| `browser.mjs` | Starts Chromium with the fake thin build, the site and the fake AI sites mapped to local servers, and small waits. |
| `cloud-proxy.mjs` | Stands in front of apps/cloud and can answer the rules document, for the kill switch and minimum version steps. |
| `gate.mjs` | A relay between Chrome and the site that can cut the network to coere.ai and bring it back. |
| `journey.mjs` | The twelve steps of the journey, each doing what the person does and reading what happened. |
| `redirect.mjs` | Loaded into the site's process: sends the Claude and Jev proxies' last hop to the local fakes. |
| `stack.mjs` | Starts the fake Supabase, the fake Claude and Jev, apps/cloud, the site, the https proxy, the gate and the fake AI sites, and stops them. |
| `upstream.mjs` | coere-v2's fake Claude and fake Jev over plain http, with a delay knob for Sonnet. |
