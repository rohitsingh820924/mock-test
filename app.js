const PAPERS = [
  { id: "bci-1", file: "data/bci-1.json", label: "Basic Computer Instructor — Paper I" },
  { id: "bci-2", file: "data/bci-2.json", label: "Basic Computer Instructor — Paper II" },
  {
    id: "sci-1",
    file: "data/sci-1.json",
    label: "Senior Computer Instructor — Paper I",
    warning: "Answer key mismatch: the source answer key PDF is for booklet series 119A, but this question paper is series 119B (a differently shuffled edition). Correct answers here may be wrong for a substantial number of questions — treat scoring on this paper as unreliable until a matching 119B key is available.",
  },
  { id: "sci-2", file: "data/sci-2.json", label: "Senior Computer Instructor — Paper II" },
];

const DURATION_SECONDS = 2 * 60 * 60; // 2 hours, matches the real exam
const NEGATIVE_MARK_FRACTION = 1 / 3;

const MOBILE_BREAKPOINT = 640;

const state = {
  paper: null,       // loaded { id, title, questions }
  mode: "test",        // 'test' | 'revision'
  answers: {},        // { [questionId]: 'A'|'B'|'C'|'D' }
  currentIndex: 0,
  remainingSeconds: DURATION_SECONDS,
  timerHandle: null,
  reviewFilter: "all",
  paletteOpen: true,
};

const el = (id) => document.getElementById(id);

function showView(name) {
  el("view-home").style.display = name === "home" ? "" : "none";
  el("view-quiz").style.display = name === "quiz" ? "" : "none";
  el("view-results").style.display = name === "results" ? "" : "none";
  window.scrollTo(0, 0);
}

function bestScoreKey(paperId) {
  return `mocktest:best:${paperId}`;
}

function loadBestScore(paperId) {
  const raw = localStorage.getItem(bestScoreKey(paperId));
  return raw ? JSON.parse(raw) : null;
}

function saveBestScoreIfHigher(paperId, score, outOf) {
  const prev = loadBestScore(paperId);
  if (!prev || score > prev.score) {
    localStorage.setItem(bestScoreKey(paperId), JSON.stringify({ score, outOf }));
  }
}

function renderHome() {
  const grid = el("paper-grid");
  grid.innerHTML = "";
  PAPERS.forEach((p) => {
    const card = document.createElement("div");
    card.className = "paper-card";
    const best = loadBestScore(p.id);
    card.innerHTML = `
      <h2>${p.label}</h2>
      <div class="meta">100 questions · 2 hours · negative marking 1/3</div>
      ${p.warning ? `<div class="paper-warning">⚠ ${p.warning}</div>` : ""}
      ${best ? `<div class="best-score">Best score: ${best.score} / ${best.outOf}</div>` : ""}
      <div class="card-actions">
        <button class="btn btn-primary" data-start="${p.id}">Start test</button>
        <button class="btn btn-secondary" data-revise="${p.id}">Revise answers</button>
      </div>
    `;
    grid.appendChild(card);
  });
  grid.querySelectorAll("[data-start]").forEach((btn) => {
    btn.addEventListener("click", () => startPaper(btn.getAttribute("data-start"), "test"));
  });
  grid.querySelectorAll("[data-revise]").forEach((btn) => {
    btn.addEventListener("click", () => startPaper(btn.getAttribute("data-revise"), "revision"));
  });
}

async function startPaper(paperId, mode) {
  const meta = PAPERS.find((p) => p.id === paperId);
  try {
    const res = await fetch(meta.file);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    state.paper = data;
    state.mode = mode;
    state.answers = {};
    state.currentIndex = 0;
    state.remainingSeconds = DURATION_SECONDS;
    el("quiz-title").textContent = data.title;

    const badge = el("mode-badge");
    badge.textContent = mode === "revision" ? "Revision" : "Test";
    badge.classList.toggle("revision", mode === "revision");

    const warningEl = el("quiz-warning");
    if (meta.warning) {
      warningEl.textContent = "⚠ " + meta.warning;
      warningEl.style.display = "";
    } else {
      warningEl.style.display = "none";
    }

    const revision = mode === "revision";
    el("progress-track").style.display = revision ? "none" : "";
    el("clear-btn").style.display = revision ? "none" : "";
    el("submit-btn").style.display = revision ? "none" : "";

    state.paletteOpen = window.innerWidth > MOBILE_BREAKPOINT;
    showView("quiz");
    renderPalette();
    renderQuestion();
    updatePaletteToggle();
    if (revision) {
      clearInterval(state.timerHandle);
      const timerEl = el("timer");
      timerEl.textContent = "No time limit";
      timerEl.classList.remove("low-time");
    } else {
      startTimer();
    }
  } catch (err) {
    alert(
      "Could not load the question data (" + err.message + ").\n\n" +
      "If you opened this file directly in the browser, local JSON fetches are blocked. " +
      "Run a local server instead, e.g.:\n\n  python3 -m http.server\n\nthen open http://localhost:8000"
    );
  }
}

function startTimer() {
  clearInterval(state.timerHandle);
  updateTimerDisplay();
  state.timerHandle = setInterval(() => {
    state.remainingSeconds--;
    updateTimerDisplay();
    if (state.remainingSeconds <= 0) {
      clearInterval(state.timerHandle);
      finishTest();
    }
  }, 1000);
}

function updateTimerDisplay() {
  const s = Math.max(0, state.remainingSeconds);
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const sec = String(s % 60).padStart(2, "0");
  const timerEl = el("timer");
  timerEl.textContent = `${h}:${m}:${sec}`;
  timerEl.classList.toggle("low-time", s <= 300);
}

function renderPalette() {
  const palette = el("question-palette");
  palette.innerHTML = "";
  state.paper.questions.forEach((q, idx) => {
    const btn = document.createElement("button");
    btn.className = "palette-btn";
    btn.textContent = q.id;
    btn.addEventListener("click", () => {
      state.currentIndex = idx;
      if (window.innerWidth <= MOBILE_BREAKPOINT) state.paletteOpen = false;
      renderQuestion();
    });
    palette.appendChild(btn);
  });
  updatePaletteState();
}

function updatePaletteState() {
  const buttons = el("question-palette").children;
  state.paper.questions.forEach((q, idx) => {
    const btn = buttons[idx];
    btn.classList.toggle("answered", !!state.answers[q.id]);
    btn.classList.toggle("current", idx === state.currentIndex);
  });
  const answeredCount = Object.keys(state.answers).length;
  const pct = (answeredCount / state.paper.questions.length) * 100;
  el("progress-fill").style.width = pct + "%";
  updatePaletteToggle();
}

function updatePaletteToggle() {
  const total = state.paper.questions.length;
  const current = state.currentIndex + 1;
  const label = state.mode === "revision"
    ? `Question map (${current}/${total})`
    : `Question map (${Object.keys(state.answers).length}/${total} answered)`;
  el("palette-toggle-label").textContent = label;
  el("palette-toggle").classList.toggle("open", state.paletteOpen);
  el("question-palette").classList.toggle("collapsed", !state.paletteOpen);
}

function renderQuestion() {
  const q = state.paper.questions[state.currentIndex];
  const revision = state.mode === "revision";
  el("q-number").textContent = `Question ${state.currentIndex + 1} of ${state.paper.questions.length}`;
  el("q-text").textContent = q.text;

  const optionsEl = el("q-options");
  optionsEl.innerHTML = "";
  ["A", "B", "C", "D"].forEach((letter) => {
    const optText = q.options[letter];
    if (optText === undefined) return;
    const label = document.createElement("label");
    label.className = "option";
    const isCorrect = letter === q.answer;
    if (revision) {
      label.classList.add("static");
      if (isCorrect) label.classList.add("revision-correct");
    } else if (state.answers[q.id] === letter) {
      label.classList.add("selected");
    }
    const inputHtml = revision
      ? ""
      : `<input type="radio" name="option" value="${letter}" ${state.answers[q.id] === letter ? "checked" : ""} />`;
    const correctTag = revision && isCorrect ? `<span class="correct-tag">✓ Correct answer</span>` : "";
    label.innerHTML = `
      ${inputHtml}
      <span><span class="opt-label">${letter}.</span>${escapeHtml(optText)}${correctTag}</span>
    `;
    if (!revision) {
      label.addEventListener("click", () => {
        state.answers[q.id] = letter;
        renderQuestion();
        updatePaletteState();
      });
    }
    optionsEl.appendChild(label);
  });

  el("prev-btn").disabled = state.currentIndex === 0;
  el("next-btn").style.visibility = state.currentIndex === state.paper.questions.length - 1 ? "hidden" : "visible";
  updatePaletteState();
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function clearCurrentAnswer() {
  const q = state.paper.questions[state.currentIndex];
  delete state.answers[q.id];
  renderQuestion();
}

function goPrev() {
  if (state.currentIndex > 0) {
    state.currentIndex--;
    renderQuestion();
  }
}

function goNext() {
  if (state.currentIndex < state.paper.questions.length - 1) {
    state.currentIndex++;
    renderQuestion();
  }
}

function confirmSubmit() {
  const answeredCount = Object.keys(state.answers).length;
  const total = state.paper.questions.length;
  const unanswered = total - answeredCount;
  const msg = unanswered > 0
    ? `You have ${unanswered} unanswered question(s). Submit anyway?`
    : "Submit the test now?";
  if (confirm(msg)) finishTest();
}

function finishTest() {
  clearInterval(state.timerHandle);
  const results = state.paper.questions.map((q) => {
    const picked = state.answers[q.id] || null;
    let status;
    if (!picked) status = "unattempted";
    else if (picked === q.answer) status = "correct";
    else status = "wrong";
    return { ...q, picked, status };
  });

  const correct = results.filter((r) => r.status === "correct").length;
  const wrong = results.filter((r) => r.status === "wrong").length;
  const unattempted = results.filter((r) => r.status === "unattempted").length;
  const score = Math.round((correct - wrong * NEGATIVE_MARK_FRACTION) * 100) / 100;

  el("score-value").textContent = score;
  el("score-out-of").textContent = `out of ${state.paper.questions.length}`;
  el("stat-correct").textContent = correct;
  el("stat-wrong").textContent = wrong;
  el("stat-unattempted").textContent = unattempted;

  saveBestScoreIfHigher(state.paper.id, score, state.paper.questions.length);

  state.lastResults = results;
  state.reviewFilter = "all";
  el("review-filter-bar").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.filter === "all"));
  renderReview();
  showView("results");
}

function renderReview() {
  const list = el("review-list");
  list.innerHTML = "";
  const filtered = state.lastResults.filter((r) => state.reviewFilter === "all" || r.status === state.reviewFilter);
  filtered.forEach((r) => {
    const item = document.createElement("div");
    item.className = "review-item";
    const tagClass = r.status;
    const tagText = r.status === "correct" ? "Correct" : r.status === "wrong" ? "Wrong" : "Unattempted";
    let optionsHtml = "";
    ["A", "B", "C", "D"].forEach((letter) => {
      const optText = r.options[letter];
      if (optText === undefined) return;
      let cls = "review-option";
      if (letter === r.answer) cls += " is-correct";
      else if (letter === r.picked) cls += " is-wrong-pick";
      optionsHtml += `<div class="${cls}">${letter}. ${escapeHtml(optText)}</div>`;
    });
    item.innerHTML = `
      <span class="review-tag ${tagClass}">${tagText}</span>
      <div class="q-text">Q${r.id}. ${escapeHtml(r.text)}</div>
      ${optionsHtml}
    `;
    list.appendChild(item);
  });
}

function initEventListeners() {
  el("prev-btn").addEventListener("click", goPrev);
  el("next-btn").addEventListener("click", goNext);
  el("clear-btn").addEventListener("click", clearCurrentAnswer);
  el("submit-btn").addEventListener("click", confirmSubmit);

  el("palette-toggle").addEventListener("click", () => {
    state.paletteOpen = !state.paletteOpen;
    updatePaletteToggle();
  });

  el("quit-quiz-link").addEventListener("click", (e) => {
    e.preventDefault();
    const proceed = state.mode === "revision" || confirm("Quit this test? Your progress will be lost.");
    if (proceed) {
      clearInterval(state.timerHandle);
      showView("home");
      renderHome();
    }
  });

  el("results-back-link").addEventListener("click", (e) => {
    e.preventDefault();
    showView("home");
    renderHome();
  });

  el("review-filter-bar").addEventListener("click", (e) => {
    if (e.target.tagName !== "BUTTON") return;
    state.reviewFilter = e.target.dataset.filter;
    el("review-filter-bar").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === e.target));
    renderReview();
  });
}

renderHome();
initEventListeners();
showView("home");
