# demos/stage/tab

The code that runs inside one tab of a live demo. It makes a replica chat site or an extension page work in a web page, with chrome.* served by the demo.

| Name | What it does |
|---|---|
| `chrome.ts` | The demo's own chrome object, which sends each call to the shared extension in the top page. |
| `console.ts` | Entry that loads Coere's dashboard from coere-v2 in a demo tab. |
| `dress.ts` | Dresses a replica site for the camera with the person's account name and the site's footnote. |
| `ext-setup.ts` | Sets up chrome.* before an extension page's own code runs. |
| `onboarding.ts` | Entry that loads Coere's onboarding page from coere-v2 in a demo tab. |
| `popup.ts` | Entry that loads Coere's toolbar popup from coere-v2 in a demo tab. |
| `site-data.ts` | Serves a replica site's chat data API in the page, so Coere reads chats the way it does on the real site. |
| `site.ts` | Runs Coere's real content script on a replica chat site in a demo tab. |
