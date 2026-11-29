// Simple client-side check so users don't paste company data by mistake.
const RULES = [
  { label: "Email address", re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, mask: "<email>" },
  { label: "Snowflake account URL", re: /\b[\w-]+(\.[\w-]+)*\.snowflakecomputing\.com\b/gi, mask: "<account_url>" },
  { label: "API key or secret", re: /\b(AIza[0-9A-Za-z_-]{30,}|sk-[A-Za-z0-9_-]{16,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{30,})\b/g, mask: "<secret>" },
  { label: "Password", re: /\b(password|passwd|pwd)\s*[:=]\s*\S+/gi, mask: "password=<hidden>" },
  { label: "Database.schema.table name", re: /\b[A-Za-z_][\w$]*\.[A-Za-z_][\w$]*\.[A-Za-z_][\w$]*\b/g, mask: "<db.schema.table>" },
  { label: "Long ID number", re: /\b\d{9,}\b/g, mask: "<id>" },
];

export function scanSensitive(text) {
  const found = [];
  for (const r of RULES) {
    const m = text.match(r.re);
    if (m && m.length) found.push({ label: r.label, count: m.length });
  }
  return found;
}

export function maskSensitive(text) {
  return RULES.reduce((t, r) => t.replace(r.re, r.mask), text);
}
