/* Word Rain — catch the falling word that matches the picture. */
import { api } from "../api.js";
import { refreshStats, store } from "../store.js?v=12";
import { esc, icon, imageTag, pickDistractors, shuffle } from "../ui.js?v=9";
import { renderSessionSummary } from "./summary.js?v=2";

export async function renderRain(container) {
  const [qRes, pRes] = await Promise.all([api.random(8, "all"), api.random(60, "all")]);
  const rounds = qRes.entries;
  const pool = [...pRes.entries, ...rounds];
  const state = { index: 0, correct: 0 };
  let raf = null;
  let roundActive = false;

  container.innerHTML = `
    <div class="page page--wide">
      <div class="rounds-top">
        <span class="rounds-mode"><span aria-hidden="true">🌧️</span> Word Rain</span>
      </div>
      <div class="levels-head">
        <h1>Word Rain</h1>
        <p>Click the ${esc(store.config.languageName)} word that names the picture before it reaches the bottom.</p>
      </div>
      <div class="rain-hud">
        <span id="hud-round">Round 1 of ${rounds.length}</span>
        <span id="hud-score">0 correct</span>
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

    /* Prompt image only: no caption line under the picture. */
    rain.innerHTML = `
      <div class="rain-target">
        ${imageTag(question, "", question.word)}
      </div>`;

    const width = rain.clientWidth || 700;
    const height = rain.clientHeight || 560;
    const margin = 10;
    const laneOrder = shuffle([0, 1, 2]);
    const placed = [];
    const chips = [];

    options.forEach((entry, i) => {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "rain-chip";
      el.textContent = entry.word;
      el.dataset.index = String(entry.index);
      el.style.visibility = "hidden";
      el.style.left = "0px";
      el.style.top = "0px";
      rain.appendChild(el);

      const cw = Math.min(el.offsetWidth || 150, Math.max(80, width - margin * 2));
      const ch = el.offsetHeight || 50;
      const minX = margin;
      const maxX = Math.max(minX, width - cw - margin);
      const laneSize = width / 3;
      const laneCenter = laneSize * (laneOrder[i] + 0.5);

      /* Random delay + random speed every round: no fixed pattern repeats. */
      const delay = i * (0.9 + Math.random() * 0.4) + Math.random() * 0.3;
      const speed = 62 + Math.random() * 36;
      const startY = -ch - 8 - Math.random() * 60;

      /* Start near the rim of the assigned lane, then nudge within the lane. */
      let x = Math.min(
        maxX,
        Math.max(minX, laneCenter - cw / 2 + (Math.random() - 0.5) * laneSize * 0.9)
      );

      /* Overlap guard: retry random positions that would collide at spawn. */
      const overlaps = (candidate) => placed.some((p) =>
        Math.abs(candidate - p.x) < (cw + p.w) / 2 + 12 &&
        Math.abs(startY - p.startY) < (ch + p.h) / 2 + 12
      );
      if (overlaps(x)) {
        for (let attempt = 0; attempt < 40; attempt += 1) {
          const candidate = minX + Math.random() * (maxX - minX);
          if (!overlaps(candidate)) { x = candidate; break; }
        }
      }

      el.style.left = `${x}px`;
      el.style.transform = `translateY(${startY}px)`;
      el.style.visibility = "visible";

      placed.push({ x, w: cw, h: ch, startY });
      chips.push({ el, x, y: startY, w: cw, h: ch, speed, delay, wait: delay, entry });
    });

    roundActive = true;
    const started = performance.now();
    let last = started;
    const deadline = Math.max(...chips.map((c) => c.delay + (height + c.h + 80) / c.speed)) + 0.8;

    const tick = (now) => {
      if (!roundActive) return;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      let escaped = null;
      chips.forEach((chip) => {
        if (chip.wait > 0) {
          chip.wait -= dt;
          if (chip.wait > 0) return;
        }
        chip.y += chip.speed * dt;
        chip.el.style.transform = `translateY(${chip.y}px)`;
        if (chip.y > height - 24 && chip.entry.index === question.index) escaped = chip;
      });
      if (escaped || now - started > deadline * 1000) {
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

  startRound();
  return clearAnimation;
}
