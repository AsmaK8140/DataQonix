# DataQonix: AI Data Engineering Agent

**From vague requirements to trusted pipelines.**

Live: https://dataqonix.netlify.app

DataQonix thinks like a senior data engineer. It asks the questions people forget, then gives a build-ready plan, and a ready prompt for tools like Snowflake Cortex Code (CoCo) or dbt Copilot.

## Tools

| Tool | What you get |
|---|---|
| Plan a requirement | Clarifying questions, spec, data model, starter SQL or dbt, tests, ready prompt |
| Review SQL | Health score, problems, cheaper rewrite, credit-saving tips, before vs after |
| Data quality | Risky columns, tests (dbt, SQL or Snowflake DMFs), monitoring, runbook |
| Ship to Snowflake | Best run method, warehouse and budget guard, alerts, release checklist, rollback |
| Ask DataQonix | Chat that knows what is on screen, with multiple chats |
| History | Last 20 results, saved in the browser |

Privacy first: it never needs real company data, and it flags emails, keys, account URLs and real-looking table names before anything is sent.

## How it is built

- `site/index.html`: the whole app, one HTML file, no build step.
- `netlify/edge-functions/ask.js`: the AI server at `/api/ask`. It keeps the Gemini key secret, starts the reply at once so long answers do not time out, finds a working Gemini model by itself, and only accepts DataQonix prompts.
- Voice uses the browser's built-in speech.

## Settings in Netlify

- `GEMINI_API_KEY` (required): a free key from Google AI Studio. Use a project with no billing so it can never cost money.
- `GEMINI_MODEL` (optional): model names to try, comma separated.
