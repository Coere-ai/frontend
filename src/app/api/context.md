# src/app/api

API routes. The account pages and admin panel read here, the extension and apps call v1, and outside services post their events.

| Name | What it does |
|---|---|
| `account/` | Downloads for the signed in person: their data and their memory file. |
| `admin/` | Data for the admin panel. Each answers 404 without the admin session. |
| `dev-errors/` | Receives scrubbed browser errors for the admin Dev page. |
| `email/` | Email provider events and the unsubscribe link. |
| `growth/` | Invite opens and the welcome page's Get started. |
| `site/` | The public analytics beacon. |
| `v1/` | The API the extension and apps call with a device token. |
