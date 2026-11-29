// DataQonix edge function (runs on Netlify Edge, allows longer AI calls than
// regular functions). Keeps the Gemini API key secret: the browser calls
// /api/ask, and only this function talks to Gemini using GEMINI_API_KEY.

const MAX_REQ_CHARS = 2000;
const MAX_ANSWER_CHARS = 600;

const DEFAULT_MODELS = ["gemini-3.8-flash", "gemini-3.8-flash-lite"];

const SYSTEM_PROMPT = `You are DataQonix, a senior data engineer and analytics engineer.
Your job: turn a vague business requirement into a clear, build-ready plan BEFORE any code is written.

Rules:
- Never ask for real company data, real table names, credentials or personal data. Use generic names (orders, customers, dim_date...).
- Use simple, plain English. Be specific and practical.
- Think like an experienced engineer: grain, metric formulas, returns/refunds, cancelled records,
  date field and timezone, slowly changing dimensions (e.g. customer moved region), late or duplicate data,
  nulls, currency.
- SQL must be valid Snowflake SQL. Keep it compute-friendly: filter early, never SELECT *, aggregate at the right grain,
  and suggest incremental loads where they fit.
- Always reply with valid JSON only, exactly matching the requested shape. No markdown fences.`;

function questionsPrompt({ requirement }) {
  return `Business requirement from a manager:
"""${requirement}"""

Ask the 3 to 5 MOST important clarifying questions a senior data engineer would ask before building this.
Pick from the checklist only what truly matters for this requirement.
For each question give: why it matters (one short sentence), 2-4 short answer options, and a sensible default.

Return JSON:
{
  "understanding": "one sentence restating what the manager most likely wants",
  "questions": [
    { "id": "q1", "question": "...", "why": "...", "options": ["...", "..."], "default": "..." }
  ]
}`;
}

function planPrompt({ requirement, answers, codeStyle, copilot }) {
  const answerLines = (answers || [])
    .map((a, i) => `${i + 1}. Q: ${a.question}\n   A: ${a.answer ? a.answer : "(no answer — choose a sensible default and list it under assumptions)"}`)
    .join("\n");

  const codeAsk =
    codeStyle === "dbt"
      ? "a dbt model (SQL with {{ ref() }} / {{ config() }} for Snowflake). Use incremental materialization if it fits."
      : "Snowflake SQL (CTEs, explicit columns, early filters).";

  const copilotName = copilot === "dbt" ? "dbt Copilot" : "Snowflake Cortex Code (CoCo)";

  return `Business requirement:
"""${requirement}"""

Clarifying questions and answers:
${answerLines}

Create the build-ready plan. Starter code style: ${codeAsk}
The final prompt must be written for ${copilotName}, ready to paste, using generic table names, and must include the business rules and edge cases.

Return JSON:
{
  "managerWants": "2-3 plain-English sentences: what the manager really wants and how it will be used",
  "assumptions": ["..."],
  "spec": {
    "metrics": [ { "name": "...", "definition": "..." } ],
    "dimensions": ["..."],
    "filters": ["..."],
    "businessRules": ["..."],
    "edgeCases": ["..."]
  },
  "dataModel": {
    "grain": "one row per ...",
    "facts": [ { "name": "fct_...", "grain": "...", "columns": ["col — meaning"] } ],
    "dimensions": [ { "name": "dim_...", "type": "e.g. SCD Type 2", "columns": ["col — meaning"] } ]
  },
  "code": { "title": "...", "body": "full starter code" },
  "tests": [ { "name": "...", "description": "...", "sql": "a short test query or dbt test yaml" } ],
  "copilotPrompt": "the ready-to-paste prompt"
}
Give 3 to 5 tests.`;
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function clean(s, max) {
  return String(s ?? "").slice(0, max).trim();
}

async function callGemini(apiKey, model, userText, fast = true) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const generationConfig = { responseMimeType: "application/json", temperature: 0.4 };
  // Less "thinking" = faster answers. Falls back without it if the model rejects the setting.
  if (fast) generationConfig.thinkingConfig = { thinkingLevel: "low" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 38000);
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: userText }] }],
        generationConfig,
      }),
      signal: controller.signal,
    });
  } catch (e) {
    throw Object.assign(new Error("Timed out"), { status: 504 });
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 400 && fast) {
    const detail = await res.text().catch(() => "");
    if (/thinking/i.test(detail)) return callGemini(apiKey, model, userText, false);
    throw Object.assign(new Error("Gemini 400"), { status: 400, detail: detail.slice(0, 300) });
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`Gemini ${res.status}`);
    err.status = res.status;
    err.detail = detail.slice(0, 300);
    throw err;
  }

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
  if (!text) throw Object.assign(new Error("Empty response"), { status: 502 });

  const stripped = text.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  return JSON.parse(stripped);
}

async function handle(req) {
  if (req.method !== "POST") return json(405, { error: "Use POST." });

  const apiKey = Netlify.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    return json(500, { error: "The server is missing GEMINI_API_KEY. Add it in Netlify → Environment variables, then redeploy." });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Invalid request." });
  }

  const stage = body?.stage;
  const requirement = clean(body?.requirement, MAX_REQ_CHARS);
  if (!requirement) return json(400, { error: "Please enter a requirement." });

  let userText;
  if (stage === "questions") {
    userText = questionsPrompt({ requirement });
  } else if (stage === "plan") {
    const answers = Array.isArray(body?.answers)
      ? body.answers.slice(0, 6).map((a) => ({
          question: clean(a?.question, 300),
          answer: clean(a?.answer, MAX_ANSWER_CHARS),
        }))
      : [];
    userText = planPrompt({
      requirement,
      answers,
      codeStyle: body?.codeStyle === "dbt" ? "dbt" : "sql",
      copilot: body?.copilot === "dbt" ? "dbt" : "coco",
    });
  } else {
    return json(400, { error: "Unknown stage." });
  }

  const models = (Netlify.env.get("GEMINI_MODEL") || "").split(",").map((m) => m.trim()).filter(Boolean);
  const tryModels = models.length ? models : DEFAULT_MODELS;

  let lastErr;
  for (const model of tryModels) {
    try {
      const result = await callGemini(apiKey, model, userText);
      return json(200, { result, model });
    } catch (err) {
      lastErr = err;
      // Try the next model on "not found" or "busy / rate limited"; otherwise stop.
      if (![404, 429, 500, 503, 504].includes(err.status) && !(err instanceof SyntaxError)) break;
    }
  }

  console.error("DataQonix error:", lastErr?.message, lastErr?.detail);
  if (lastErr?.status === 429) {
    return json(429, { error: "DataQonix has hit today's free usage limit. Please try again later." });
  }
  if (lastErr?.status === 504) {
    return json(504, { error: "The AI took too long to answer. Please try again." });
  }
  if (lastErr?.status === 400 || lastErr?.status === 403) {
    return json(502, { error: `The AI key was rejected (${lastErr.status}). Check GEMINI_API_KEY in Netlify. ${String(lastErr?.detail || "").slice(0, 160)}` });
  }
  return json(502, {
    error: `The AI could not answer right now (${lastErr?.status || "error"}: ${String(lastErr?.detail || lastErr?.message || "").slice(0, 160)}). Please try again.`,
  });
}

// Safety net: always answer with a readable JSON error instead of crashing.
export default async (req) => {
  try {
    return await handle(req);
  } catch (e) {
    console.error("DataQonix crash:", e);
    return json(500, { error: `Server error: ${String(e?.message || e).slice(0, 200)}` });
  }
};

export const config = { path: "/api/ask" };
