# demos/stage

The player every live demo runs on. It opens tabs in the demo page, moves a scripted hand through them, and answers the extension's messages from the film's own data.

| Name | What it does |
|---|---|
| `host.ts` | What the demo's top page offers the tabs inside it, so every tab shares one extension. |
| `input.ts` | The scripted hand: pointer moves, presses, keys and typed text, sent as a browser sends them. |
| `look.ts` | What the page draws over the tabs: the pointer, the title cards and the caption line. |
| `player.ts` | Plays one film in its page on a loop, with chapter, pause and caption options read from the address. |
| `query.ts` | Finds elements in a tab by CSS, role and name, or text, including inside shadow roots. |
| `stage.ts` | The moves a film's script uses: open a tab, glide, click, type, wait and show a card. |
| `world.ts` | The extension's side of a demo, answering the real code's chrome.runtime messages from the film's data. |
| `tab/` | The code that runs inside each demo tab: the chat sites and the extension's own pages. |
