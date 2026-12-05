# src/lib/email

How coere.ai sends email: the provider, the local sink, the built in templates, the send log and campaigns.

| Name | What it does |
|---|---|
| `campaign/` | Admin email campaigns: templates, audiences, rendering, sending and unsubscribe. |
| `classic.ts` | The plain card layout the request form emails use. |
| `config.ts` | Decides how this server sends email: provider, local sink or off. |
| `email.test.ts` | Tests for sending, the log and the webhook. |
| `resend.ts` | The email provider's API, called with fetch. |
| `send.ts` | Sends one email and logs it for the admin Email page. |
| `sink.ts` | Writes emails to local files in development and check runs. |
| `templates.ts` | Every email Coere sends on its own, in text and HTML. |
| `webhook.ts` | Checks the signature on the provider's delivery events. |
