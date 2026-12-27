/* Language selection hub — English and German are both live. */
import { store } from "../store.js?v=12";
import { esc, flagSvg } from "../ui.js?v=9";

const MARKS = [
  { t: "Aa", x: "3%", y: "2%", size: "3.4rem", rot: "-8deg" },
  { t: "Bb", x: "78%", y: "16%", size: "2.6rem", rot: "6deg" },
  { t: "Cc", x: "14%", y: "34%", size: "4.6rem", rot: "10deg" },
  { t: "Dd", x: "70%", y: "44%", size: "3rem", rot: "-12deg" },
  { t: "Ee", x: "24%", y: "72%", size: "3.6rem", rot: "-4deg" },
  { t: "Ff", x: "86%", y: "70%", size: "2.4rem", rot: "8deg" },
  { t: "Gg", x: "48%", y: "20%", size: "2rem", rot: "-6deg" },
];

export function renderLanguages(container) {
  const cfg = store.config;
  const langs = cfg.languages || [];

  container.innerHTML = `
    <div class="page">
      <div class="hub-hero">
        <div class="watermark" aria-hidden="true">
          ${MARKS.map((m, i) => `<span style="left:${m.x};top:${m.y};font-size:${m.size};transform:rotate(${m.rot});
            opacity:${i % 2 === 0 ? 0.12 : 0.08}">${esc(m.t)}</span>`).join("")}
        </div>
        <h1>Choose a language</h1>
        <div class="lang-grid" data-count="${langs.length}">
          ${langs.map((lang) => `
            <a class="lang-card" data-code="${esc(lang.code)}" data-available="${lang.available}"
              href="#/${esc(lang.code)}/levels"
              aria-label="${esc(lang.name)}">
              <span class="flag-circle">${flagSvg(lang.flag)}</span>
              <span class="lang-name">${esc(lang.name)}</span>
            </a>`).join("")}
        </div>
        <div class="lang-note"><i></i>More languages are coming soon.</div>
      </div>
    </div>`;
}
