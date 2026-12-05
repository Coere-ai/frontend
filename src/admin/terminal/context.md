# src/admin/terminal

The admin terminal: a full screen dialog that reads like a shell, for reading data and making changes after a confirm.

| Name | What it does |
|---|---|
| `commands.ts` | Every command, subcommand and flag. |
| `complete.ts` | Tab completion. |
| `confirm.ts` | The y/N confirm before any change. |
| `parse.ts` | Reads a line against the command table. |
| `requests.ts` | The inbox, access and hiring commands. |
| `run.ts` | What each command does. |
| `run.test.ts` | Tests for running commands. |
| `shell.test.ts` | Tests for completion and shell behaviour. |
| `table.ts` | Output shapes: tables, pages and columns. |
| `terminal.css` | The caret and working line styles. |
| `terminal.tsx` | The terminal dialog. |
| `tokenize.ts` | Splits a line into words like a shell. |
