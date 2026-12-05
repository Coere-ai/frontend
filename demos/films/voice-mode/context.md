# demos/films/voice-mode

The live demo of Voice mode: on ChatGPT the person holds a key, asks Cori out loud, and hears him answer.

| Name | What it does |
|---|---|
| `config.json` | The film's title, Coere version and edition, and any pages of its own to bundle. |
| `cori.ts` | Cori's answers on ChatGPT from the service worker's own Cori host. |
| `film.ts` | The film's script, after coere-v2's voice-mode film. |
| `levels.json` | The loudness of coere-v2's recorded question, frame by frame, for the voice meter. |
| `levels.mts` | Writes levels.json from coere-v2's recorded question. |
| `sites.mjs` | The replica ChatGPT chat the film opens. |
| `voice.ts` | Voice mode's back end in the demo page, with coere-v2's own router. |
