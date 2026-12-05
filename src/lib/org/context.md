# src/lib/org

Organizations: roles, access, invites, members and the actions the extension and dashboard send.

| Name | What it does |
|---|---|
| `access.ts` | What a member may read and add. |
| `admin-ops.ts` | What an organization admin does. |
| `commands.ts` | Reads organization actions from requests. |
| `drop-member.ts` | Demotes or removes a member safely. |
| `invite.ts` | Invites an existing account. |
| `member-ops.ts` | Accept, decline, share and leave. |
| `member-usage.ts` | Member usage that respects who shares statistics. |
| `membership.ts` | The caller's organization and role. |
| `my-invites.ts` | The person's own pending invites. |
| `outcome.ts` | What an organization action answers. |
| `page-data.ts` | What the Console's Organization section shows. |
| `queries.ts` | Small reads of an organization's rows. |
| `roles.ts` | Who may do what. |
| `run-command.ts` | Runs one organization command. |
| `sections.ts` | The memory sections every memory starts with. |
| `slug.ts` | Makes an organization's slug. |
| `*.test.ts` | Tests for the files beside them. |
