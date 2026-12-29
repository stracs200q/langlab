/* Games hub — "Let's play with words." */
import { api } from "../api.js";
import { store } from "../store.js?v=12";
import { esc, icon } from "../ui.js?v=9";

/* One distinct icon per game, so no two cards repeat the same picture. */
const MODE_ICONS = {
  easiest: "type",
  improve: "cards",
  sentences: "time",
  meaning: "picture",
  littlewords: "letters",
  rain: "rain",
  fill: "pencil",
  shadowing: "headphones",
  match: "tiles",
  search: "search",
};

function gameCard(mode) {
  return `<a class="game-card" href="#${esc(mode.route)}">
    ${mode.badge ? `<span class="badge ${mode.badge === "NEW" ? "badge--blue" : "badge--gold"}">${mode.badge === "NEW" ? "★ NEW" : "★ " + esc(mode.badge)}</span>` : ""}
    <span class="game-icon" aria-hidden="true">${icon(MODE_ICONS[mode.id] || "help")}</span>
    <span>
      <h3>${esc(mode.title)}</h3>
      <p>${esc(mode.description)}</p>
    </span>
    <span class="kbd-hint" aria-hidden="true">▶</span>
  </a>`;
}

export async function renderHub(container) {
  const modes = store.config.modes;
  const start = modes.find((m) => m.group === "start");
  const fresh = modes.filter((m) => m.group === "new");

  /* Count starred words for the active language + level scope only. */
  let markedCount = Number(store.stats.marked) || 0;
  try {
    const marks = await api.marks();
    markedCount = marks.marked.length;
  } catch {
    /* keep the scoped stats count when the marks call fails */
  }
  const langName = store.config.languageName || (store.lang === "en" ? "English" : "German");
  const levelLabel = String(store.level || "a1").toUpperCase();
  const markedHref = `#${store.base}/play?marked=1&level=${store.level}&title=${encodeURIComponent("Marked Words")}`;
  const readingHref = `#${store.base}/reading?level=${encodeURIComponent(store.level || "a1")}`;

  container.innerHTML = `
    <div class="page page--wide">
      <div class="hub-head">
        <div>
          <div class="eyebrow">Small steps, lasting words</div>
          <h1 class="display">Grow <em>Your Words</em></h1>
          <p class="lead">Short focused sessions to train memory and recall.</p>
        </div>
      </div>

      <a class="banner" href="#${esc(start.route)}">
        <span class="banner-media" aria-hidden="true">
          <svg viewBox="0 0 32 32">
            <path fill="var(--green)" d="M15.3 20.6c-.7-4-.6-7.3.2-9.9h1.7c.7 2.7.7 6-.1 9.9z"/>
            <path fill="var(--green)" d="M15.6 16.4c-3.9.2-6.4-1.6-7.1-5.1 3.7-.5 6.3 1.4 7.1 5.1z"/>
            <path fill="var(--green-strong)" d="M16.5 13.8c3.8.3 6.1-1.3 6.8-4.6-3.4-.6-6.1 1.1-6.8 4.6z"/>
            <path fill="var(--green)" opacity=".7" d="M16.1 10.9c-.2-2.9 1.2-5 3.7-6.1.5 2.9-.9 5.1-3.7 6.1z"/>
            <rect x="8.4" y="20.4" width="15.2" height="3.2" rx="1.4" fill="#b06a49"/>
            <path fill="#c9835f" d="M10.2 23.6h11.6l-1.5 6.4H11.7z"/>
          </svg>
        </span>
        <span class="banner-body">
          <span class="banner-kicker">Start here</span>
          <h2>${esc(start.title)}</h2>
          <span class="banner-tags">
            <span>${icon("eye")} See</span>
            <span>${icon("speaker")} Hear</span>
            <span>${icon("play")} Type</span>
          </span>
          <span class="banner-note">${esc(start.description)}</span>
        </span>
        <span class="banner-arrow" aria-hidden="true">${icon("arrowRight")}</span>
      </a>

      <div class="section-head">
        <h2 class="section-title">New games available</h2>
      </div>
      <div class="game-grid">
        <a class="game-card" href="${esc(markedHref)}">
          <span class="badge badge--blue">★ ${markedCount}</span>
          <span class="game-icon" aria-hidden="true">${icon("star")}</span>
          <span>
            <h3>Marked Words</h3>
            <p>${markedCount
              ? `${markedCount} starred word${markedCount === 1 ? "" : "s"} in ${esc(langName)} ${esc(levelLabel)}.`
              : `No starred words in ${esc(langName)} ${esc(levelLabel)} yet.`}</p>
          </span>
          <span class="kbd-hint" aria-hidden="true">▶</span>
        </a>
        ${fresh.map(gameCard).join("")}
        <a class="game-card game-card--reading" href="${esc(readingHref)}">
          <span class="game-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5Z"/><path d="M8 7.5h8M8 11h6"/></svg>
          </span>
          <span>
            <h3>Reading</h3>
            <p>Read one short text at a time, from 1 to 100.</p>
          </span>
          <span class="kbd-hint" aria-hidden="true">▶</span>
        </a>
      </div>
    </div>`;
}
