// DataQonix AI server (Netlify Edge Function, path /api/ask).
//
// Why it exists: the browser must never see the AI key. The page sends its prompt here,
// and only this function talks to Google Gemini, using the GEMINI_API_KEY environment variable.
//
// How it avoids the old time-out problem: Netlify wants an answer to START within 40 seconds.
// So we start the reply at once and keep it alive with spaces while Gemini thinks,
// then send the JSON when it is ready. (Leading spaces are fine for JSON.parse.)
//
// Safety lock: only DataQonix's own prompts are accepted, with a size limit,
// so nobody can use this endpoint as a free general chatbot on your key.

const MAX_PROMPT_CHARS = 16000;
const ALLOWED_START = /^You are (DataQonix|"Ask DataQonix")/;
const DEFAULT_MODELS = ["gemini-flash-latest", "gemini-flash-lite-latest"];
const TOTAL_BUDGET_MS = 110000; // stop trying after this, and tell the user to retry

const SYSTEM = "Follow the instructions in the user message exactly. Use simple English. " +
  "When the message asks for JSON, reply with one valid JSON object only: no markdown fences, no text before or after it.";

const env = (k) => (globalThis.Netlify?.env?.get?.(k) ?? globalThis.process?.env?.[k] ?? "");

class AIError extends Error {
  constructor(status, message, detail = "") { super(message); this.status = status; this.detail = detail; }
}

function parseJSON(text) {
  const t = String(text).replace(/^\s*```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  try { return JSON.parse(t); } catch {}
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch {} }
  throw new AIError(502, "The AI answer was not valid JSON.");
}

let discovered = null; // cached list of model names this key can use
async function discoverModels(key) {
  if (discovered) return discovered;
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key } });
    if (!r.ok) return [];
    const d = await r.json();
    const names = (d.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => String(m.name || "").replace(/^models\//, ""))
      .filter((n) => /flash/i.test(n) && !/(image|tts|audio|live|embed|vision|preview-tts)/i.test(n));
    // Prefer "latest" aliases, then newest-looking names.
    names.sort((x, y) => (/latest/.test(y) - /latest/.test(x)) || y.localeCompare(x, undefined, { numeric: true }));
    discovered = names.slice(0, 3);
    return discovered;
  } catch { return []; }
}

async function callGemini(key, model, prompt, json, timeoutMs, lowThinking = true) {
  const generationConfig = { temperature: 0.4, maxOutputTokens: 16384 };
  if (json) generationConfig.responseMimeType = "application/json";
  if (lowThinking) generationConfig.thinkingConfig = { thinkingLevel: "low" };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig,
      }),
      signal: ctrl.signal,
    });
  } catch {
    throw new AIError(504, "The AI took too long to answer.");
  } finally { clearTimeout(timer); }

  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    // Some models do not accept the "thinking" setting: retry once without it.
    if (res.status === 400 && lowThinking && /thinking/i.test(detail)) return callGemini(key, model, prompt, json, timeoutMs, false);
    throw new AIError(res.status, `Gemini ${res.status}`, detail);
  }
  const data = await res.json();
  const text = (data?.candidates?.[0]?.content?.parts || [])
    .filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("").trim();
  if (!text) throw new AIError(502, "The AI sent an empty answer.");
  if (json && data?.candidates?.[0]?.finishReason === "MAX_TOKENS") throw new AIError(502, "The AI answer was cut off.");
  return json ? { result: parseJSON(text) } : { text };
}

async function answer(prompt, json) {
  const key = env("GEMINI_API_KEY");
  if (!key) throw new AIError(500, "The server is missing GEMINI_API_KEY. Add it in Netlify → Environment variables, then deploy again.");

  const fromEnv = env("GEMINI_MODEL").split(",").map((m) => m.trim()).filter(Boolean);
  let models = fromEnv.length ? fromEnv : [...DEFAULT_MODELS];
  const start = Date.now();
  let lastErr, triedDiscovery = false;
  const retried = new Set();

  for (let i = 0; i < models.length; i++) {
    const left = TOTAL_BUDGET_MS - (Date.now() - start);
    if (left < 8000) break;
    try {
      return await callGemini(key, models[i], prompt, json, Math.min(left, 90000));
    } catch (err) {
      lastErr = err;
      // Busy or a broken answer: try the same model once more before moving on.
      if ([500, 502, 503].includes(err.status) && !retried.has(models[i]) && TOTAL_BUDGET_MS - (Date.now() - start) > 30000) {
        retried.add(models[i]); i--; continue;
      }
      // Model name not found: ask Google which models this key can use, and try those.
      if (err.status === 404 && !triedDiscovery) {
        triedDiscovery = true;
        const found = (await discoverModels(key)).filter((m) => !models.includes(m));
        models = models.concat(found);
      }
      if (![404, 429, 500, 502, 503, 504].includes(err.status)) break;
    }
  }
  console.error("DataQonix AI error:", lastErr?.status, lastErr?.message, lastErr?.detail);
  if (lastErr?.status === 429) throw new AIError(429, "DataQonix has used its free AI limit for now. Please try again in a few minutes, or tomorrow.");
  if (lastErr?.status === 400 || lastErr?.status === 401 || lastErr?.status === 403)
    throw new AIError(502, "The AI key was rejected. Check GEMINI_API_KEY in Netlify → Environment variables.");
  if (lastErr?.status === 504) throw new AIError(504, "The AI took too long to answer. Please try again.");
  throw new AIError(502, "The AI could not answer right now. Please try again.");
}

const reply = (status, body) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});

export default async (req) => {
  if (req.method !== "POST") return reply(405, { error: "Use POST.", status: 405 });
  let body;
  try { body = await req.json(); } catch { return reply(400, { error: "Invalid request.", status: 400 }); }

  const prompt = String(body?.prompt ?? "");
  const json = body?.mode === "json";
  if (!prompt.trim()) return reply(400, { error: "Empty request.", status: 400 });
  if (prompt.length > MAX_PROMPT_CHARS) return reply(413, { error: "That is too long. Please shorten your text and try again.", status: 413 });
  if (!ALLOWED_START.test(prompt)) return reply(403, { error: "This server only answers DataQonix requests.", status: 403 });

  // Start the reply now, keep it alive with spaces, then send the JSON.
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const ping = setInterval(() => { try { controller.enqueue(enc.encode(" ")); } catch {} }, 8000);
      let out;
      try { out = await answer(prompt, json); }
      catch (e) { out = { error: e instanceof AIError ? e.message : "Server error. Please try again.", status: e?.status || 500 }; }
      clearInterval(ping);
      controller.enqueue(enc.encode(JSON.stringify(out)));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
};

export const config = { path: "/api/ask" };
