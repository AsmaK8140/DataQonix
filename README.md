# DataQonix — AI Data Engineering Agent (V1)

**From vague requirements to trusted pipelines.**

DataQonix turns a vague business requirement into a build-ready plan before any code is written:

1. Describe the requirement (e.g. "Monthly revenue by region")
2. Answer 3–5 clarifying questions a senior data engineer would ask
3. Get a plan with:
   - What the manager really wants
   - A clear spec (metrics, rules, edge cases)
   - A fact/dimension data model
   - Starter Snowflake SQL or a dbt model, plus data quality tests
   - A ready prompt for Snowflake CoCo or dbt Copilot

Privacy-first: it never needs real company data, and it warns you if you paste emails, keys, account URLs or real table names.

## Tech

- React + Vite frontend
- Netlify Function (`netlify/functions/ask.mjs`) that calls the Google Gemini API, so the API key stays secret on the server
- Hosted on Netlify

## Deploy

1. Push this repo to GitHub.
2. In Netlify: **Add new project → Import an existing project → GitHub → dataqonix**.
3. Build settings come from `netlify.toml` (build: `npm run build`, publish: `dist`).
4. Add an environment variable: `GEMINI_API_KEY` = your Gemini API key.
5. Deploy.

Optional: set `GEMINI_MODEL` to override the model (comma-separated list to try in order).

## Roadmap

- V2: SQL review and Snowflake cost optimization
- V3: Automated data quality checks
- V4: Run natively inside Snowflake
