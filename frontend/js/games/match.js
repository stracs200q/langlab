/* Match the Pairs — memory game pairing each picture with its word. */
import { api } from "../api.js";
import { refreshStats, store } from "../store.js?v=11";
import { esc, icon, imageTag, shuffle } from "../ui.js?v=9";
import { renderSessionSummary } from "./summary.js";

export async function renderMatch(container) {
  const data = await api.random(6, "all");
  const entries = data.entries;

  const cards = [];
  entries.forEach((entry) => {
    cards.push({ uid: `i${entry.index}`, pair: entry.index, type: "image", entry });
    cards.push({ uid: `w${entry.index}`, pair: entry.index, type: "word", entry });
  });

  const state = { deck: shuffle(cards), open: [], matched: new Set(), moves: 0, locked: false };

  container.innerHTML = `
    <div class="page page--wide">
      <div class="rounds-top">
        <a class="circle-btn" href="#${store.base}/games" aria-label="Back">${icon("back")}</a>
        <span class="rounds-mode"><span aria-hidden="true">🧩</span> Match the Pairs</span>
      </div>
      <div class="review-head">
        <div>
          <h1>Match the Pairs</h1>
          <p>Turn two cards: one picture, one ${esc(store.config.languageName)} word. Find all ${entries.length} pairs.</p>
        </div>
        <div class="chip-row">
          <span class="chip" id="moves">0 moves</span>
          <button class="chip" id="restart">${icon("restart")} New deck</button>
        </div>
      </div>
      <div class="match-grid" id="board" style="margin-top:24px"></div>
    </div>`;

  const board = container.querySelector("#board");
  const movesEl = container.querySelector("#moves");

  function renderBoard() {
    board.innerHTML = state.deck.map((card) => `
      <button class="match-card is-hidden" data-uid="${card.uid}" aria-label="Hidden card">
        ${card.type === "image"
          ? imageTag(card.entry, "", card.entry.word)
          : `<span>${esc(card.entry.word)}</span>`}
      </button>`).join("");
  }

  function cardByUid(uid) {
    return state.deck.find((c) => c.uid === uid);
  }

  function updateMoves() {
    movesEl.textContent = `${state.moves} move${state.moves === 1 ? "" : "s"}`;
  }

  function finish() {
    setTimeout(() => {
      renderSessionSummary(container, {
        title: "All pairs found!",
        subtitle: `Match the Pairs · ${state.moves} moves`,
        entries,
        correct: entries.length,
        withoutHelp: entries.length,
        total: entries.length,
        restartLabel: "New deck",
        onRestart: () => renderMatch(container),
      });
      refreshStats();
    }, 700);
  }

  board.addEventListener("click", (event) => {
    const btn = event.target.closest(".match-card");
    if (!btn || state.locked) return;
    const uid = btn.dataset.uid;
    if (state.matched.has(uid) || state.open.includes(uid)) return;

    btn.classList.remove("is-hidden");
    btn.classList.add("is-open");
    state.open.push(uid);

    if (state.open.length === 2) {
      state.moves += 1;
      updateMoves();
      const [aUid, bUid] = state.open;
      const a = cardByUid(aUid);
      const b = cardByUid(bUid);
      if (a.pair === b.pair && a.type !== b.type) {
        state.matched.add(aUid);
        state.matched.add(bUid);
        board.querySelectorAll(`[data-uid="${aUid}"],[data-uid="${bUid}"]`).forEach((el) => {
          el.classList.remove("is-open");
          el.classList.add("is-matched");
        });
        state.open = [];
        if (state.matched.size === state.deck.length) finish();
      } else {
        state.locked = true;
        setTimeout(() => {
          [aUid, bUid].forEach((uid2) => {
            const el = board.querySelector(`[data-uid="${uid2}"]`);
            if (el && !state.matched.has(uid2)) {
              el.classList.add("is-hidden");
              el.classList.remove("is-open");
            }
          });
          state.open = [];
          state.locked = false;
        }, 750);
      }
    }
  });

  container.querySelector("#restart").addEventListener("click", () => {
    state.deck = shuffle(cards);
    state.open = [];
    state.matched = new Set();
    state.moves = 0;
    state.locked = false;
    updateMoves();
    renderBoard();
  });

  renderBoard();
  updateMoves();
}
