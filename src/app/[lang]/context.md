# src/app/[lang]

The public site under a language segment. Every page is built once per language.

| Name | What it does |
|---|---|
| `(site)/` | Every public page, inside the navbar and footer. |
| `layout.tsx` | Root layout: sets the page language and builds one copy per language. |
