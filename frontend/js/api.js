/* Thin API client for the FastAPI backend. Every call carries the active language. */
const jsonHeaders = { "Content-Type": "application/json" };

let currentLang = "de";
let currentLevel = "a1";

function setLang(lang) {
  currentLang = lang === "en" ? "en" : "de";
}

function setLevel(level) {
  currentLevel = level === "a2" ? "a2" : "a1";
}

function withLang(path) {
  if (!path.startsWith("/api/")) return path;
  let out = path;
  if (!/([?&])lang=/.test(out)) {
    out = `${out}${out.includes("?") ? "&" : "?"}lang=${currentLang}`;
  }
  if (!/([?&])level=/.test(out)) {
    out = `${out}${out.includes("?") ? "&" : "?"}level=${currentLevel}`;
  }
  return out;
}

async function request(path, options = {}) {
  const res = await fetch(withLang(path), options);
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json();
      const raw = body.detail ?? body.error ?? detail;
      if (Array.isArray(raw)) {
        detail = raw.map((item) => item?.msg || String(item)).join(", ");
      } else if (raw && typeof raw === "object") {
        detail = raw.msg || JSON.stringify(raw);
      } else {
        detail = String(raw);
      }
    } catch {
      /* non-JSON error */
    }
    throw new Error(`${res.status} ${detail}`);
  }
  return res.json();
}

const qs = (params) => new URLSearchParams(
  Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== "")
).toString();

export const api = {
  setLang,
  setLevel,
  lang: () => currentLang,
  level: () => currentLevel,
  config: () => request("/api/config"),
  stats: () => request("/api/stats"),
  round: (round, size) => request(`/api/rounds/${round}?${qs({ size })}`),
  rounds: (size) => request(`/api/rounds?${qs({ size })}`),
  random: (limit, mode = "all") => request(`/api/random?${qs({ limit, mode })}`),
  entries: (params) => request(`/api/entries?${qs(params)}`),
  entry: (index) => request(`/api/entries/${index}`),
  attempt: (payload) => request("/api/attempts", { method: "POST", headers: jsonHeaders, body: JSON.stringify(payload) }),
  completeRound: (payload) => request("/api/rounds/complete", { method: "POST", headers: jsonHeaders, body: JSON.stringify(payload) }),
  mark: (entryId, marked) => request("/api/marks", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ entryId, marked }) }),
  marks: () => request("/api/marks"),
  review: (kind) => request(`/api/review?${qs({ kind })}`),
  clearReview: (kind) => request(`/api/review/clear?${qs({ kind })}`, { method: "POST" }),
  credits: () => request("/api/credits"),
  assets: () => request("/api/assets/status"),
  setRoundSize: (roundSize) => request("/api/settings", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ roundSize }) }),
  reset: () => request("/api/reset?all=1", { method: "POST" }),
};
