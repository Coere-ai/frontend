# src/app/auth/callback

Where Google, through Supabase, sends a person back after Continue with Google.

| Name | What it does |
|---|---|
| `route.ts` | Trades Google's code for the session and goes on, to Request access, or back to sign in. |
