# Pending fixes for the next Netlify deploy

These fixes are saved on branch `claude/netlify-v2`. They go live together, in one deploy, when this branch is pushed to `main`.

| # | Fix | Status |
|---|-----|--------|
| 1 | Hide the small scrollbar next to the result tabs (Plan, Review, Quality, Ship) and on the mobile top menu | Done on branch, not live yet |
| 2 | Show tables as real tables even when Gemini writes them without the outer pipes or the `---` line (Review → Problems looked like one long paragraph) | Done on branch, not live yet |
| 3 | Ask the AI, in every tool, to write each table row on its own line | Done on branch, not live yet |
| 4 | Server: if Gemini is busy or sends a broken answer, try once more on its own; allow longer answers (16k tokens); spot answers that were cut off | Done on branch, not live yet |
| 5 | Review → Optimized SQL: when Gemini sends the query as plain text on one line, show it as a formatted SQL code block (one clause per line) | Done on branch, not live yet |
| 6 | Result tabs: softer focus style, no boxed lines on the left and right of the selected tab | Done on branch, not live yet |
