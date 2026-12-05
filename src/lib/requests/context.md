# src/lib/requests

The public request forms: Contact, Request access and careers applications.

| Name | What it does |
|---|---|
| `actions.ts` | The forms' server actions. |
| `fields.ts` | Field names and answer shapes the forms share. |
| `forms.ts` | Each form's fields and checks. |
| `guard.ts` | Spam guards short of the rate limit. |
| `requests.test.ts` | Tests for the forms and their submit paths. |
| `resume.ts` | Checks an uploaded resume. |
| `store.ts` | The real database, bucket, limiter and email behind the forms. |
| `submit.ts` | What each form does once it arrives. |
| `upkeep.ts` | Finds resume files no application uses any more. |
