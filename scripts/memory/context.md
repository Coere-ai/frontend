# scripts/memory

Scripts that tidy stored memory, run by hand at deploy.

| Name | What it does |
|---|---|
| `sweep-sensitive.mts` | Removes each stored memory copy that holds a sensitive section once its account has left sensitive sharing. |
