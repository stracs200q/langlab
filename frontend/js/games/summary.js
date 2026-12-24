/* Shared end-of-session summary for the practice games. */
import { esc, icon } from "../ui.js?v=9";
import { wordCardHtml, bindWordCards } from "../views/cards.js";
import { refreshStats, store } from "../store.js?v=11";

export function renderSessionSummary(container, {
  title = "Well done!",
  subtitle = "",
  entries = [],
  correct = 0,
  withoutHelp = 0,
  total = 0,
  restartLabel = "Try again",
  onRestart = null,
}) {
  const percent = Math.round((withoutHelp / Math.max(total, 1)) * 100);
  container.innerHTML = `
    <div class="page">
      <div class="complete">
        <div class="complete-badge">
          <svg viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="20" fill="#eef5ff"/>
            <path d="m15 24.5 6 6 12-13" fill="none" stroke="#14a56b" stroke-width="4"
              stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </div>
        <h1>${esc(title)}</h1>
        ${subtitle ? `<div class="complete-round">${esc(subtitle)}</div>` : ""}
        <div class="complete-score">Without help: ${withoutHelp} / ${total}</div>
        <div class="complete-rate">${percent}% · ${correct} correct answers</div>

        ${entries.length ? `
          <div class="your-words-label">YOUR WORDS</div>
          <div class="your-words" id="session-words">${entries.map((e) => wordCardHtml(e)).join("")}</div>
        ` : ""}

        <div class="complete-actions">
          <button class="btn" id="session-restart">${icon("restart")} ${esc(restartLabel)}</button>
          <a class="btn" href="#${store.base}/rounds">All rounds</a>
          <a class="btn btn--primary" href="#${store.base}/games">Back to games ${icon("arrowRight")}</a>
        </div>
      </div>
    </div>`;

  if (entries.length) bindWordCards(container.querySelector("#session-words"), entries);
  const restart = container.querySelector("#session-restart");
  if (onRestart) restart.addEventListener("click", onRestart);
  else restart.addEventListener("click", () => location.reload());
  refreshStats();
}
