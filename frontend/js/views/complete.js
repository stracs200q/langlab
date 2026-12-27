/* Round completion screen: "Well done!" + YOUR WORDS. */
import { api } from "../api.js";
import { store, effectiveRoundSize } from "../store.js?v=12";
import { esc, icon } from "../ui.js?v=9";
import { wordCardHtml, bindWordCards } from "./cards.js?v=2";

const BOOK = `<svg viewBox="0 0 48 48" aria-hidden="true">
  <rect x="6" y="8" width="16" height="32" rx="4" fill="#1a73c8"/>
  <rect x="26" y="8" width="16" height="32" rx="4" fill="#17a05e"/>
  <path d="M22 12v26" stroke="#ffffff" stroke-width="2"/>
  <text x="14" y="30" font-size="15" font-family="Georgia,serif" font-weight="700" fill="#fff" text-anchor="middle">A</text>
  <text x="34" y="30" font-size="15" font-family="Georgia,serif" font-weight="700" fill="#fff" text-anchor="middle">B</text>
</svg>`;

export async function renderComplete(container, params) {
  const size = effectiveRoundSize(store.level, Number(params.size) || store.prefs.roundSize);
  const roundNo = Number(params.round) || 1;
  const data = await api.round(roundNo, size);
  const entries = data.entries;

  const score = data.result ? data.result.score : Number(params.score) || 0;
  const without = data.result ? data.result.without_help : Number(params.without) || 0;
  const total = data.result ? data.result.total : entries.length;
  const percent = Math.round((without / Math.max(total, 1)) * 100);
  const isLast = roundNo >= data.of;

  container.innerHTML = `
    <div class="page">
      <div class="complete">
        <div class="complete-badge">${BOOK}</div>
        <h1>Well done!</h1>
        <div class="complete-round">Round ${roundNo} / ${data.of} ✓</div>
        <div class="complete-score">Without help: ${without} / ${total}</div>
        <div class="complete-rate">${percent}% answered without a hint · ${score} correct answers</div>

        <div class="your-words-label">YOUR WORDS · ROUND ${roundNo}</div>
        <div class="your-words" id="words">
          ${entries.map((e) => wordCardHtml(e)).join("")}
        </div>

        <div class="complete-actions">
          <a class="btn" href="#${store.base}/play?round=${roundNo}&size=${size}">Try again</a>
          <a class="btn" href="#${store.base}/rounds">All rounds</a>
          ${isLast
            ? `<a class="btn btn--primary" href="#${store.base}/rounds">Back to rounds ${icon("arrowRight")}</a>`
            : `<a class="btn btn--primary" href="#${store.base}/play?round=${roundNo + 1}&size=${size}">Next round ${icon("arrowRight")}</a>`}
        </div>
        <p class="complete-rate" style="margin-top:18px">
          ${esc(store.config.languageName)} · words ${data.from} – ${data.to} of ${store.config.totalEntries}
        </p>
      </div>
    </div>`;

  bindWordCards(container.querySelector("#words"), entries);
}
