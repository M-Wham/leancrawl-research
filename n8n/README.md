# n8n

Runs saved research queries on a schedule. The workflow only calls one database
function; the logic (what is due, limits, no backlog) lives in
`supabase/migrations/0003_saved_queries.sql`.

## Setup

1. Start n8n: `docker compose up -d`, then open `http://<homelab>:5678`.
2. Create a credential of type **Custom Auth** named `Supabase service role`:

   ```json
   {
     "headers": {
       "apikey": "<service-role or secret key>",
       "Authorization": "Bearer <service-role or secret key>"
     }
   }
   ```

   With the newer `sb_secret_…` keys, the `apikey` header alone is enough.
   This key bypasses row-level security: keep it in n8n's credential store only.
3. Import `queue-saved-queries.workflow.json` (Workflows > Import from file).
4. In the HTTP node, replace `YOUR-PROJECT-REF` in the URL with your project ref,
   pick the credential, then activate the workflow.

Each run responds with the number of runs queued, for example `2`.
