/* CEFR / level overview — only real numbers from the shipped datasets. */
import { store } from "../store.js?v=11";
import { esc, icon } from "../ui.js?v=9";

export async function renderLevels(container) {
  const cfg = store.config;
  const levels = cfg.levels || [];

  const liveCards = levels.map((lvl) => {
    const blurb = lvl.code === "a1" ? "Beginner · start learning" : "Elementary · next steps";
    const active = store.level === lvl.code;
    return `
        <a class="level-card level-card--${esc(lvl.code)} level-card--link${active ? " is-active" : ""}" href="#${store.base}/games?level=${esc(lvl.code)}"
          aria-label="${esc(lvl.label)} ${esc(cfg.languageName)} · ${lvl.entries} words · ${lvl.rounds} rounds">
          <div>
            <div class="level-code">${esc(lvl.label)}</div>
            <span class="level-label">${blurb}${active ? " · current level" : ""}</span>
          </div>
          <div class="level-stats">
            <div class="level-stat"><span>Words</span><b>${lvl.entries}</b></div>
            <div class="level-stat"><span>Rounds</span><b>${lvl.rounds}</b></div>
          </div>
        </a>`;
  }).join("");

  const waitingCards = ["B1", "B2", "C1"].map((code) => `
        <div class="level-card level-card--${code.toLowerCase()}">
          <div>
            <div class="level-code" style="color:var(--muted)">${code}</div>
            <span class="level-label">Not in this dataset</span>
          </div>
          <div class="level-stats">
            <div class="level-stat"><span>Words</span><b>—</b></div>
            <div class="level-stat"><span>Rounds</span><b>—</b></div>
          </div>
        </div>`).join("");

  container.innerHTML = `
    <div class="page page--wide">
      <div class="rounds-top">
        <a class="circle-btn" href="#/languages" aria-label="Back">${icon("back")}</a>
        <span class="rounds-mode"><span aria-hidden="true">🌱</span> Vocabulary overview</span>
      </div>
      <div class="levels-head levels-head--center">
        <h1>Pick your ${store.lang === "en" ? "English" : "Deutsch"} level</h1>
      </div>

      <div class="levels-grid">
        ${liveCards}
        ${waitingCards}
        <div class="level-card level-card--c2">
          <div>
            <div class="level-code" style="color:var(--line-strong)">C2</div>
            <span class="level-label">Coming soon</span>
          </div>
          <div class="level-stats">
            <div class="level-stat"><span>Words</span><b>—</b></div>
            <div class="level-stat"><span>Rounds</span><b>—</b></div>
          </div>
        </div>
      </div>

    </div>`;
}
