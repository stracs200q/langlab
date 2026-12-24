/* Word Rain — catch the falling word that matches the picture. */
import { api } from "../api.js";
import { refreshStats, store } from "../store.js?v=11";
import { esc, icon, imageTag, pickDistractors, shuffle } from "../ui.js?v=9";
import { renderSessionSummary } from "./summary.js";

export async function renderRain(container) {
  const [qRes, pRes] = await Promise.all([api.random(8, "all"), api.random(50, "all")]);
  const rounds = qRes.entries;
  const pool = [...pRes.entries, ...rounds];
  const state = { index: 0, correct: 0 };
  let raf = null;
  let roundActive = false;

  container.innerHTML = `
    <div class="page page--wide">
      <div class="rounds-top">
        <a class="circle-btn" href="#${store.base}/games" aria-label="Back">${icon("back")}</a>
        <span class="rounds-mode"><span aria-hidden="true">🌧️</span> Word Rain</span>
      </div>
      <div class="levels-head">
        <h1>Word Rain</h1>
        <p>Click the ${esc(store.config.languageName)} word that names the picture before it reaches the bottom.</p>
      </div>
      <div class="rain-hud">
        <span id="hud-round">Round 1 of ${rounds.length}</span>
        <span id="hud-score">0 correct</span>
        <button class="chip" id="restart">${icon("restart")} Restart</button>
      </div>
      <div class="rain-stage" id="rain"></div>
    </div>`;

  const rain = container.querySelector("#rain");
  const hudRound = container.querySelector("#hud-round");
  const hudScore = container.querySelector("#hud-score");

  function clearAnimation() {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
  }

  function startRound() {
    clearAnimation();
    const question = rounds[state.index];
    const options = shuffle([question, ...pickDistractors(pool, question, 2)]).slice(0, 3);
    hudRound.textContent = `Round ${state.index + 1} of ${rounds.length}`;
    hudScore.textContent = `${state.correct} correct`;

    rain.innerHTML = `
      <div class="rain-target">
        ${imageTag(question, "", question.word)}
        <div class="stage-caption" style="margin-top:6px">Which word is this?</div>
      </div>`;

    const width = rain.clientWidth || 700;
    const height = rain.clientHeight || 430;
    const chips = options.map((entry, i) => {
      const el = document.createElement("button");
      el.className = "rain-chip";
      el.textContent = entry.word;
      el.dataset.index = String(entry.index);
      const x = 20 + ((width - 200) / 3) * i + Math.random() * 30;
      const y = -60 - i * 60;
      const speed = 52 + Math.random() * 26;
      el.style.left = `${x}px`;
      el.style.top = "0px";
      el.style.transform = `translateY(${y}px)`;
      rain.appendChild(el);
      return { el, y, speed, entry };
    });

    roundActive = true;
    const started = performance.now();
    let last = started;

    const tick = (now) => {
      if (!roundActive) return;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      let escaped = null;
      chips.forEach((chip) => {
        chip.y += chip.speed * dt;
        chip.el.style.transform = `translateY(${chip.y}px)`;
        if (chip.y > height - 20 && chip.entry.index === question.index) escaped = chip;
      });
      if (escaped || now - started > 11000) {
        endRound(false, escaped ? "It landed — no points this round." : "Time is up.");
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    chips.forEach((chip) => {
      chip.el.addEventListener("click", () => {
        if (!roundActive) return;
        if (chip.entry.index === question.index) {
          chip.el.classList.add("is-good");
          state.correct += 1;
          endRound(true, "Caught it!");
        } else {
          chip.el.classList.add("is-bad");
          endRound(false, `That was „${chip.entry.word}“.`);
        }
      });
    });
  }

  function endRound(ok, message) {
    roundActive = false;
    clearAnimation();
    const note = document.createElement("div");
    note.className = `feedback ${ok ? "feedback--ok" : "feedback--bad"}`;
    note.style.position = "absolute";
    note.style.left = "50%";
    note.style.bottom = "18px";
    note.style.transform = "translateX(-50%)";
    note.style.background = "var(--panel)";
    note.style.padding = "8px 16px";
    note.style.borderRadius = "999px";
    note.innerHTML = ok ? `${icon("check")} ${esc(message)}` : `${icon("close")} ${esc(message)}`;
    rain.appendChild(note);
    hudScore.textContent = `${state.correct} correct`;

    setTimeout(() => {
      state.index += 1;
      if (state.index >= rounds.length) {
        renderSessionSummary(container, {
          title: "Well done!",
          subtitle: "Word Rain",
          entries: rounds,
          correct: state.correct,
          withoutHelp: state.correct,
          total: rounds.length,
          restartLabel: "Rain again",
          onRestart: () => renderRain(container),
        });
        refreshStats();
        return;
      }
      startRound();
    }, ok ? 700 : 1100);
  }

  container.querySelector("#restart").addEventListener("click", () => {
    clearAnimation();
    state.index = 0;
    state.correct = 0;
    startRound();
  });

  startRound();
  return clearAnimation;
}
