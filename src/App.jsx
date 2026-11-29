import { useEffect, useState } from "react";
import { scanSensitive, maskSensitive } from "./sensitive.js";

const SAMPLES = [
  {
    icon: "📈",
    title: "Monthly revenue by region",
    desc: "For the leadership dashboard",
    text: "Monthly revenue by region for the leadership dashboard",
  },
  {
    icon: "👥",
    title: "Active & churned customers",
    desc: "Daily actives and quarterly churn",
    text: "Daily active customers, and how many churned this quarter",
  },
  {
    icon: "📦",
    title: "Late deliveries report",
    desc: "Orders delivered after the promised date",
    text: "Weekly report of late deliveries by warehouse and carrier",
  },
];

const STEPS = ["Requirement", "Questions", "Plan"];
const DRAFT_KEY = "dataqonix-draft-v1";

function loadDraft() {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
  } catch {
    return null;
  }
}

async function askServer(payload) {
  const res = await fetch("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  let data = {};
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    if (data.error) throw new Error(data.error);
    if (res.status === 404) throw new Error("The AI service is not set up yet (404). Please redeploy.");
    if (res.status === 502 || res.status === 504) throw new Error(`The AI took too long to answer (${res.status}). Please try again.`);
    throw new Error(`Something went wrong (${res.status}). Please try again.`);
  }
  return data.result;
}

/* ---------- Small components (kept at module scope) ---------- */

function CopyButton({ text, label = "Copy" }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <button className="btn btn-ghost btn-sm" onClick={copy} type="button">
      {done ? "Copied ✓" : label}
    </button>
  );
}

function Progress({ step }) {
  return (
    <div className="progress">
      {STEPS.map((name, i) => {
        const n = i + 1;
        const state = n < step ? "done" : n === step ? "active" : "todo";
        return (
          <div className="progress-item" key={name}>
            <div className={`pill ${state}`}>
              <span className="pill-num">{state === "done" ? "✓" : n}</span>
              {name}
            </div>
            {n < STEPS.length && <div className={`progress-line ${n < step ? "done" : ""}`} />}
          </div>
        );
      })}
    </div>
  );
}

function Segmented({ value, onChange, options }) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className={value === o.value ? "seg active" : "seg"}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function List({ items }) {
  if (!items || !items.length) return <p className="muted">—</p>;
  return (
    <ul className="list">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}

function CodeBlock({ code }) {
  return (
    <div className="code-wrap">
      <div className="code-head">
        <CopyButton text={code} label="Copy code" />
      </div>
      <pre className="code">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Section({ letter, title, copyText, children }) {
  return (
    <section className="card section">
      <div className="section-head">
        <h3>
          <span className="section-letter">{letter}</span>
          {title}
        </h3>
        {copyText && <CopyButton text={copyText} />}
      </div>
      {children}
    </section>
  );
}

function Loading({ text }) {
  return (
    <div className="card loading">
      <div className="spinner" />
      <p>{text}</p>
    </div>
  );
}

/* ---------- Plan helpers ---------- */

function specText(p) {
  const s = p.spec || {};
  return [
    "METRICS",
    ...(s.metrics || []).map((m) => `- ${m.name}: ${m.definition}`),
    "DIMENSIONS",
    ...(s.dimensions || []).map((x) => `- ${x}`),
    "FILTERS",
    ...(s.filters || []).map((x) => `- ${x}`),
    "BUSINESS RULES",
    ...(s.businessRules || []).map((x) => `- ${x}`),
    "EDGE CASES",
    ...(s.edgeCases || []).map((x) => `- ${x}`),
  ].join("\n");
}

function modelText(p) {
  const d = p.dataModel || {};
  return [
    `Grain: ${d.grain || ""}`,
    ...(d.facts || []).map((f) => `${f.name} (fact, ${f.grain})\n${(f.columns || []).map((c) => `  - ${c}`).join("\n")}`),
    ...(d.dimensions || []).map((x) => `${x.name} (${x.type})\n${(x.columns || []).map((c) => `  - ${c}`).join("\n")}`),
  ].join("\n\n");
}

function testsText(p) {
  return (p.tests || []).map((t) => `-- ${t.name}: ${t.description}\n${t.sql}`).join("\n\n");
}

function allText(p, requirement) {
  return [
    `DataQonix plan\nRequirement: ${requirement}`,
    `A) WHAT THE MANAGER WANTS\n${p.managerWants}`,
    p.assumptions?.length ? `ASSUMPTIONS\n${p.assumptions.map((a) => `- ${a}`).join("\n")}` : "",
    `B) SPEC\n${specText(p)}`,
    `C) DATA MODEL\n${modelText(p)}`,
    `D) STARTER CODE — ${p.code?.title || ""}\n${p.code?.body || ""}\n\nTESTS\n${testsText(p)}`,
    `E) READY PROMPT\n${p.copilotPrompt}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/* ---------- Main app ---------- */

export default function App() {
  const draft = loadDraft();
  const [step, setStep] = useState(draft?.step || 1);
  const [requirement, setRequirement] = useState(draft?.requirement || "");
  const [codeStyle, setCodeStyle] = useState(draft?.codeStyle || "sql");
  const [copilot, setCopilot] = useState(draft?.copilot || "coco");
  const [qData, setQData] = useState(draft?.qData || null);
  const [answers, setAnswers] = useState(draft?.answers || {});
  const [plan, setPlan] = useState(draft?.plan || null);
  const [loading, setLoading] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState(null);

  useEffect(() => {
    try {
      localStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ step, requirement, codeStyle, copilot, qData, answers, plan })
      );
    } catch {
      /* storage unavailable */
    }
  }, [step, requirement, codeStyle, copilot, qData, answers, plan]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [step]);

  const startQuestions = async (text) => {
    setError("");
    setLoading("Reading your requirement and preparing smart questions…");
    try {
      const result = await askServer({ stage: "questions", requirement: text });
      setQData(result);
      const defaults = {};
      (result.questions || []).forEach((q) => (defaults[q.id] = ""));
      setAnswers(defaults);
      setPlan(null);
      setStep(2);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading("");
    }
  };

  const onAsk = () => {
    const text = requirement.trim();
    if (!text) {
      setError("Please describe the requirement first, or pick a sample.");
      return;
    }
    const found = scanSensitive(text);
    if (found.length) {
      setWarning({ found, text });
      return;
    }
    startQuestions(text);
  };

  const buildPlan = async () => {
    setError("");
    setLoading("Building your plan — this takes about 20–40 seconds…");
    try {
      const payload = (qData?.questions || []).map((q) => ({
        question: q.question,
        answer: answers[q.id] || "",
      }));
      const joined = payload.map((p) => p.answer).join("\n");
      const masked = scanSensitive(joined).length ? payload.map((p) => ({ ...p, answer: maskSensitive(p.answer) })) : payload;
      const result = await askServer({ stage: "plan", requirement, answers: masked, codeStyle, copilot });
      setPlan(result);
      setStep(3);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading("");
    }
  };

  const startOver = () => {
    setStep(1);
    setRequirement("");
    setQData(null);
    setAnswers({});
    setPlan(null);
    setError("");
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="container topbar-inner">
          <div className="brand">
            <img src="/logo.svg" alt="" className="brand-logo" />
            <span className="brand-name">DataQonix</span>
          </div>
          <span className="badge">
            <span className="dot" /> AI Data Engineering Agent · V1
          </span>
        </div>
      </header>

      <section className="hero">
        <div className="container">
          <h1>Turn vague requirements into build-ready plans</h1>
          <p className="hero-sub">
            Answer 3–5 sharp questions and get a clear spec, data model, starter SQL or dbt, tests and a ready AI
            prompt.
          </p>
          <div className="hero-badges">
            <span className="chip">🔒 No company data needed</span>
            <span className="chip">❄️ Snowflake &amp; dbt ready</span>
            <span className="chip">💬 CoCo prompt included</span>
          </div>
        </div>
      </section>

      <main className="container main">
        <Progress step={step} />

        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}

        {loading && <Loading text={loading} />}

        {!loading && step === 1 && (
          <div className="grid">
            <div className="card">
              <h2>What did your manager ask for?</h2>
              <p className="muted">Describe it in your own words. Use generic names only — no real tables, data or IDs.</p>

              <label className="label" htmlFor="req">
                Requirement
              </label>
              <textarea
                id="req"
                className="textarea"
                rows={4}
                maxLength={2000}
                placeholder="e.g. Monthly revenue by region for the leadership dashboard"
                value={requirement}
                onChange={(e) => setRequirement(e.target.value)}
              />
              <div className="hint">{requirement.length}/2000</div>

              <div className="pickers">
                <div>
                  <div className="label">Starter code</div>
                  <Segmented
                    value={codeStyle}
                    onChange={setCodeStyle}
                    options={[
                      { value: "sql", label: "Snowflake SQL" },
                      { value: "dbt", label: "dbt model" },
                    ]}
                  />
                </div>
                <div>
                  <div className="label">Ready prompt for</div>
                  <Segmented
                    value={copilot}
                    onChange={setCopilot}
                    options={[
                      { value: "coco", label: "Snowflake CoCo" },
                      { value: "dbt", label: "dbt Copilot" },
                    ]}
                  />
                </div>
              </div>

              <button className="btn btn-primary btn-block" onClick={onAsk} type="button">
                Ask clarifying questions →
              </button>

              <div className="samples-title">Or try a sample</div>
              <div className="samples">
                {SAMPLES.map((s) => (
                  <button key={s.title} className="sample" type="button" onClick={() => setRequirement(s.text)}>
                    <span className="sample-icon">{s.icon}</span>
                    <span className="sample-title">{s.title}</span>
                    <span className="sample-desc">{s.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            <aside className="side">
              <div className="card">
                <h3>How it works</h3>
                <ol className="how">
                  <li>
                    <b>Describe the requirement</b>
                    <span>Paste the ask in plain words, or pick a sample.</span>
                  </li>
                  <li>
                    <b>Answer a few questions</b>
                    <span>DataQonix asks what a senior engineer would ask.</span>
                  </li>
                  <li>
                    <b>Get your plan</b>
                    <span>Spec, data model, starter code, tests and a ready AI prompt.</span>
                  </li>
                </ol>
              </div>
              <div className="card note">
                <h3>🔒 Privacy first</h3>
                <p className="muted">
                  DataQonix only needs the requirement. It checks for emails, keys, account URLs and real table names
                  before anything is sent.
                </p>
              </div>
            </aside>
          </div>
        )}

        {!loading && step === 2 && qData && (
          <div className="card">
            <h2>A few quick questions</h2>
            {qData.understanding && <p className="understanding">{qData.understanding}</p>}
            <p className="muted">Leave any answer empty and DataQonix will choose a sensible default.</p>

            <div className="questions">
              {(qData.questions || []).map((q, i) => (
                <div className="question" key={q.id || i}>
                  <div className="q-title">
                    <span className="q-num">{i + 1}</span>
                    {q.question}
                  </div>
                  {q.why && <div className="q-why">Why it matters: {q.why}</div>}
                  <div className="options">
                    {(q.options || []).map((o) => (
                      <button
                        key={o}
                        type="button"
                        className={answers[q.id] === o ? "opt active" : "opt"}
                        onClick={() => setAnswers({ ...answers, [q.id]: o })}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                  <input
                    className="input"
                    placeholder={q.default ? `Default: ${q.default}` : "Your answer"}
                    value={answers[q.id] || ""}
                    maxLength={600}
                    onChange={(e) => setAnswers({ ...answers, [q.id]: e.target.value })}
                  />
                </div>
              ))}
            </div>

            <div className="actions">
              <button className="btn btn-ghost" type="button" onClick={() => setStep(1)}>
                ← Back
              </button>
              <button className="btn btn-primary" type="button" onClick={buildPlan}>
                Build my plan →
              </button>
            </div>
          </div>
        )}

        {!loading && step === 3 && plan && (
          <div className="plan">
            <div className="plan-head">
              <div>
                <h2>Your build-ready plan</h2>
                <p className="muted">Requirement: {requirement}</p>
              </div>
              <div className="plan-actions">
                <CopyButton text={allText(plan, requirement)} label="Copy all" />
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => setStep(2)}>
                  Edit answers
                </button>
                <button className="btn btn-primary btn-sm" type="button" onClick={startOver}>
                  New requirement
                </button>
              </div>
            </div>

            <Section letter="A" title="What the manager really wants" copyText={plan.managerWants}>
              <p>{plan.managerWants}</p>
              {plan.assumptions?.length > 0 && (
                <div className="assumptions">
                  <b>Assumptions</b>
                  <List items={plan.assumptions} />
                </div>
              )}
            </Section>

            <Section letter="B" title="Clear spec" copyText={specText(plan)}>
              <div className="spec-grid">
                <div>
                  <h4>Metrics</h4>
                  <ul className="list">
                    {(plan.spec?.metrics || []).map((m, i) => (
                      <li key={i}>
                        <b>{m.name}:</b> {m.definition}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h4>Dimensions</h4>
                  <List items={plan.spec?.dimensions} />
                </div>
                <div>
                  <h4>Filters</h4>
                  <List items={plan.spec?.filters} />
                </div>
                <div>
                  <h4>Business rules</h4>
                  <List items={plan.spec?.businessRules} />
                </div>
              </div>
              <h4>Edge cases</h4>
              <List items={plan.spec?.edgeCases} />
            </Section>

            <Section letter="C" title="Data model" copyText={modelText(plan)}>
              <p>
                <b>Grain:</b> {plan.dataModel?.grain}
              </p>
              <div className="tables">
                {(plan.dataModel?.facts || []).map((t) => (
                  <div className="table-card fact" key={t.name}>
                    <div className="table-name">
                      {t.name} <span className="tag">fact</span>
                    </div>
                    <div className="table-sub">{t.grain}</div>
                    <List items={t.columns} />
                  </div>
                ))}
                {(plan.dataModel?.dimensions || []).map((t) => (
                  <div className="table-card" key={t.name}>
                    <div className="table-name">
                      {t.name} <span className="tag">{t.type || "dimension"}</span>
                    </div>
                    <List items={t.columns} />
                  </div>
                ))}
              </div>
            </Section>

            <Section letter="D" title={`Starter code${plan.code?.title ? ` — ${plan.code.title}` : ""}`}>
              <CodeBlock code={plan.code?.body || ""} />
              <h4>Data quality tests</h4>
              {(plan.tests || []).map((t, i) => (
                <div className="test" key={i}>
                  <div>
                    <b>{t.name}</b> — <span className="muted">{t.description}</span>
                  </div>
                  {t.sql && <CodeBlock code={t.sql} />}
                </div>
              ))}
            </Section>

            <Section
              letter="E"
              title={`Ready prompt for ${copilot === "dbt" ? "dbt Copilot" : "Snowflake CoCo"}`}
              copyText={plan.copilotPrompt}
            >
              <pre className="prompt">{plan.copilotPrompt}</pre>
            </Section>
          </div>
        )}
      </main>

      <footer className="footer">
        <div className="container">
          DataQonix V1 · AI output can be wrong — always review before using in production.
        </div>
      </footer>

      {warning && (
        <div className="modal-backdrop">
          <div className="modal card">
            <h3>⚠️ This may contain sensitive data</h3>
            <p className="muted">We found:</p>
            <ul className="list">
              {warning.found.map((f) => (
                <li key={f.label}>
                  {f.label} ({f.count})
                </li>
              ))}
            </ul>
            <p className="muted">Please don't share real company data. You can mask it automatically.</p>
            <div className="actions">
              <button className="btn btn-ghost" type="button" onClick={() => setWarning(null)}>
                Go back and edit
              </button>
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => {
                  const masked = maskSensitive(warning.text);
                  setRequirement(masked);
                  setWarning(null);
                  startQuestions(masked);
                }}
              >
                Mask and continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
