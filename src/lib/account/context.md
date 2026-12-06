# src/lib/account

What a signed in person changes on /account: devices, names, password, backups, usage statistics, data export and deleting the account.

| Name | What it does |
|---|---|
| `delete-account.ts` | Deletes an account in an order that leaves nothing behind. |
| `delete-request.ts` | The checks before an account is deleted. |
| `devices.ts` | Reads and revokes the person's connected browsers. |
| `avatar-read.ts` | Reads the profile pictures of a list of accounts. |
| `avatar.ts` | Which profile picture addresses may be kept and shown, and the initials fallback. |
| `display-name.ts` | The rule for the display name an organization sees. |
| `download-line.ts` | The line shown when a download makes no file. |
| `export.ts` | Builds Download my data and Download memory file. |
| `memory-backup-request.ts` | Reads the body of the memory backup switches request. |
| `memory-backup.ts` | Writes the memory backup switches, removing the stored file when turned off. |
| `password-change.ts` | Changes the password after the current one is typed again. |
| `usage-choice.ts` | The usage statistics choice and what turning it off does. |
| `username.ts` | Sets or changes the username. |
| `*.test.ts` | Tests for the files beside them. |
