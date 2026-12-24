/* Marked words / Mistake words review lists. */
import { api } from "../api.js";
import { store, syncMarks, refreshStats } from "../store.js?v=11";
import { esc, icon, toast } from "../ui.js?v=9";
import { wordCardHtml, bindWordCards } from "./cards.js";

export async function renderReview(container, params) {
  const kind = params.kind === "mistake" ? "mistake" : "marked";
  const data = await api.review(kind);
  const entries = data.entries;
  const isMistake = kind === "mistake";

  const title = isMistake ? "Mistake words" : "Marked words";
  const blurb = isMistake
    ? "Words you answered incorrectly or needed help with. They stay here until you answer them without help."
    : "Words you starred to come back to. Star any word while you practise.";
  const ids = entries.map((e) => e.index).join(",");
  const practiceHref = entries.length
    ? `#${store.base}/play?ids=${ids}&mode=word&title=${encodeURIComponent(title)}`
    : "";

  container.innerHTML = `
    <div class="page page--wide">
      <div class="rounds-top">
        <a class="circle-btn" href="#${store.base}/games" aria-label="Back to games">${icon("back")}</a>
        <span class="rounds-mode"><span aria-hidden="true">${isMistake ? "🩹" : "⭐"}</span> Your lists</span>
      </div>
      <div class="review-head">
        <div>
          <h1>${title}</h1>
          <p>${blurb}</p>
        </div>
        <div class="chip-row">
          <span class="chip">${entries.length} word${entries.length === 1 ? "" : "s"}</span>
          ${entries.length ? `<a class="chip is-active" href="${practiceHref}">Practise these</a>` : ""}
        </div>
      </div>

      ${entries.length ? `
        <div class="your-words" id="words" style="margin-top:26px">
          ${entries.map((e) => wordCardHtml(e)).join("")}
        </div>
      ` : `
        <div class="empty-state">
          <b>${isMistake ? "No mistake words yet" : "Nothing marked yet"}</b>
          ${isMistake
            ? "Answer a word incorrectly (or tap the eye to reveal it) and it will appear here."
            : "Use the star button while playing to save a word here."}
          <div class="complete-actions" style="margin-top:18px">
            <a class="btn btn--primary" href="#${store.base}/rounds">Start a round</a>
          </div>
        </div>
      `}

      ${isMistake ? `
        <div class="mcq-footer" style="margin-top:32px">
          <button class="btn" id="restart-mistakes">${icon("restart")} Restart Mistake Words</button>
          <p class="mcq-note">Empty your Mistake Words list and start again.</p>
        </div>
      ` : `
        <div class="mcq-footer" style="margin-top:32px">
          <button class="btn" id="clear-marked">${icon("trash")} Clear marked words</button>
          <p class="mcq-note">Removes the stars, not your progress.</p>
        </div>
      `}
    </div>`;

  if (entries.length) bindWordCards(container.querySelector("#words"), entries);

  const clearBtn = container.querySelector("#restart-mistakes, #clear-marked");
  clearBtn?.addEventListener("click", async () => {
    await api.clearReview(isMistake ? "mistake" : "marked");
    await Promise.all([refreshStats(), syncMarks()]);
    await renderReview(container, params);
    toast(isMistake ? "Mistake list cleared" : "Stars cleared");
  });
}
