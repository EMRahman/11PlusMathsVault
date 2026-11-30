import { checkAnswer } from './validate.js';
import { getProgress, getSettings, recordResult, isBookmarked, toggleBookmark, getBookmarks } from './state.js';
import { TOPICS, esc, shuffle, time, difficulty, questionBody, answerText } from './content.js';
import { followUp, listPapers, paperQuestions, practiceBank, pacedMinutes } from './practice.js';
import { printWorksheet } from './print.js';
import { getTutorial } from './tutorials.js';
import { showQuestionBrowser } from './browse.js';

let bank = [], questions = [], states = {}, index = 0, config = {}, timer;
let seconds = 0, deadline = 0, lastTick = 0, submitted = false;
const area = () => document.getElementById(config.container || 'desk-question-area');
const exam = () => config.kind?.startsWith('exam');
const current = () => states[questions[index]?.id] ??= { input: '', hints: 0, firstAnswer: null, finished: false, flagged: false };
const POOL_MODE = { practice: 'desk', 'exam-desk': 'desk', 'practice-set': 'set', 'exam-set': 'set' };
const STAGE = { 'exam-set': 'SET', 'exam-desk': 'NWSSEE', 'mock-set': 'SET', 'mock-desk': 'NWSSEE' };
const isMock = kind => kind === 'mock-set' || kind === 'mock-desk';
const isTimed = kind => kind?.startsWith('exam') || isMock(kind);
const allChoices = list => list.length > 0 && list.every(q => q.mode === 'set' && q.options);
const tempting = (q, answer) => answer && q.distractor_notes && Object.hasOwn(q.distractor_notes, answer) ? `<p class="why-tempting"><strong>Why that answer is tempting:</strong> ${esc(q.distractor_notes[answer])}</p>` : '';
const RULES = {
  SET: 'No calculator. No rough paper: use the space on the question paper. Mark A to E on a separate answer sheet. There is no negative marking, so answer every question.',
  NWSSEE: 'No calculator. No rough paper: use the space on the question paper. Only your final answer is marked, with no marks for working. If you make a mistake, cross it out neatly; don\u2019t rub it out.',
};
const save = () => config.onSave?.(JSON.parse(JSON.stringify(states)), seconds);

export function dispose() {
  if (timer && config.kind === 'daily') save();
  clearInterval(timer); timer = null;
  padObserver?.disconnect(); padObserver = null;
  repaintPad = null;
}
export function repaintWorkpad() { repaintPad?.(); }
export function init(all) {
  dispose(); bank = all; config = { container: 'desk-question-area', kind: 'practice' }; submitted = false;
  const sizeEl = document.getElementById('desk-setsize-filter');
  sizeEl.value = String(getSettings().deskSetSize);
  if (!sizeEl.value) sizeEl.value = '10';
  document.getElementById('desk-session-type').onchange = prompt;
  for (const id of ['desk-topic-filter', 'desk-difficulty-filter', 'desk-bookmark-filter', 'desk-setsize-filter', 'desk-exam-minutes', 'desk-mock-paper']) document.getElementById(id).onchange = prompt;
  prompt();
}
function pool() {
  const val = id => document.getElementById(id).value;
  const mode = POOL_MODE[val('desk-session-type')] || 'desk';
  const bookmarks = getBookmarks();
  return practiceBank(bank).filter(q => q.mode === mode && (!val('desk-topic-filter') || q.topic === val('desk-topic-filter')) && (!val('desk-difficulty-filter') || q.difficulty === Number(val('desk-difficulty-filter'))) && (val('desk-bookmark-filter') !== 'bookmarked' || bookmarks.includes(q.id)));
}
function filtered() {
  const all = pool(), size = document.getElementById('desk-setsize-filter').value;
  return shuffle(all).slice(0, size === 'all' ? all.length : Number(size));
}
function browse(session) {
  dispose();
  const list = session?.questions || pool();
  document.getElementById('desk-filter-bar').classList.remove('session-running');
  showQuestionBrowser(area(), list, {
    buttonClass: 'btn--primary-desk', selectedId: session?.selectedId, onBack: prompt,
    onSelect: startIndex => {
      mount(bank, {
        kind: list[startIndex].mode === 'set' ? 'practice-set' : 'practice',
        container: 'desk-question-area', questions: list, startIndex, browsing: true,
        saved: session?.states, savedSeconds: session?.seconds, keepPads: Boolean(session),
        onBrowse: () => browse({ questions: list, states: structuredClone(states), seconds, selectedId: questions[index].id }),
      });
      document.getElementById('desk-filter-bar').classList.add('session-running');
    },
  });
}
function setHidden(ids, hidden) { for (const id of ids) document.getElementById(id).hidden = hidden; }
function mockPaperSelect(sel) {
  const select = document.getElementById('desk-mock-paper'), previous = select.value;
  const papers = listPapers(bank).filter(p => p.stage === STAGE[sel]);
  select.innerHTML = papers.map(p => `<option value="${esc(p.id)}">${p.reserved ? `Paper ${p.number} (dress rehearsal: kept unseen)` : `Paper ${p.number}`}</option>`).join('');
  if (papers.some(p => p.id === previous)) select.value = previous;
  return select.value;
}
function prompt() {
  dispose();
  document.getElementById('desk-filter-bar').classList.remove('session-running');
  const sel = document.getElementById('desk-session-type').value, mock = isMock(sel), timed = isTimed(sel);
  config = { container: 'desk-question-area', kind: sel };
  setHidden(['desk-topic-filter', 'desk-difficulty-filter', 'desk-bookmark-filter', 'desk-setsize-filter'], mock);
  document.getElementById('desk-mock-paper').hidden = !mock;
  document.getElementById('desk-exam-duration').hidden = !mock;
  const paperId = mock ? mockPaperSelect(sel) : null;
  const prepared = mock ? paperQuestions(bank, paperId) : filtered(), count = prepared.length;
  const minutes = mock ? Number(document.getElementById('desk-exam-minutes').value) : timed ? pacedMinutes(count, STAGE[sel]) : 0;
  const choices = allChoices(prepared);
  const modeKicker = mock ? 'Fixed Mock Paper' : timed ? 'Timed Exam Set' : 'Guided Practice';
  const rules = timed ? `<div class="exam-rules"><h3>Exam rules</h3><p>${esc(RULES[STAGE[sel]])}</p>${mock ? '<p>The schools publish the paper length (40 to 50 minutes) but not the number of questions. This mock\u2019s length is an estimate from tutoring sites.</p>' : ''}</div>` : '';
  const summaryLine = !timed ? `${count} questions match your selection. The timer is a guide; there is no time limit.`
    : mock ? (count ? `${count} questions · ${minutes} minutes. These are original practice sets, not official exam papers.` : 'No mock paper is available yet. These are original practice sets, not official exam papers.')
    : `${count} questions · ${minutes} minutes at exam pace. These are original practice sets, not official exam papers.`;
  area().innerHTML = `<div class="desk-start-prompt">
    <div class="desk-start-prompt__header">
      <div>
        <span class="eyebrow">${modeKicker}</span>
        <h2>${mock ? 'Sit a fixed mock paper' : timed ? 'Practise a paper at your own level' : 'Learn a method, then try it yourself'}</h2>
      </div>
      <div class="desk-preview-badges">
        <span class="preview-chip">${count} ${count === 1 ? 'question' : 'questions'}</span>
        <span class="preview-chip preview-chip--neutral">${timed ? `${minutes} min timer` : 'Untimed · with hints'}</span>
        ${choices ? '<span class="preview-chip preview-chip--neutral">A–E choices</span>' : '<span class="preview-chip preview-chip--neutral">Written answers</span>'}
      </div>
    </div>
    <p>${timed ? 'Skip, flag and return to questions. Answers and explanations stay hidden until you submit or the timer ends.' : 'Use a hint when you need one. Try again before opening the worked solution, then practise the same skill with new numbers.'}</p>
    ${rules}
    <div class="desk-start-cta-row">
      <button id="desk-start-inline-btn" class="btn btn--primary-desk" ${count ? '' : 'disabled'}>${mock ? 'Start mock paper' : timed ? 'Start timed set' : 'Start practice session'} →</button>
      ${mock ? '' : '<button id="desk-browse-btn" class="btn btn--secondary">Browse all questions</button>'}
    </div>
    <p class="muted">${summaryLine}</p>
    <div class="desk-print-pack">
      <span class="desk-print-pack__title">Paper practice pack</span>
      <div class="action-row">
        <button id="desk-print-questions" class="btn btn--secondary btn--sm" ${count ? '' : 'disabled'}>Print worksheet</button>
        ${choices ? `<button id="desk-print-grid" class="btn btn--secondary btn--sm" ${count ? '' : 'disabled'}>Print answer grid</button>` : ''}
        <button id="desk-print-answers" class="btn btn--secondary btn--sm" ${count ? '' : 'disabled'}>Print answer sheet</button>
      </div>
      <p class="muted">Printing uses one fixed set. The question numbers match its separate answer sheet.</p>
    </div>
  </div>`;
  const launch = () => startFromFilters(prepared, minutes);
  document.getElementById('desk-start-btn').onclick = launch;
  const inlineStart = area().querySelector('#desk-start-inline-btn');
  if (inlineStart) inlineStart.onclick = launch;
  const browseBtn = document.getElementById('desk-browse-btn');
  if (browseBtn) browseBtn.onclick = () => browse();
  document.getElementById('desk-print-questions').onclick = () => printWorksheet(prepared);
  const grid = document.getElementById('desk-print-grid');
  if (grid) grid.onclick = () => printWorksheet(prepared, { grid: true });
  document.getElementById('desk-print-answers').onclick = () => printWorksheet(prepared, { answers: true });
}
function startFromFilters(prepared, minutes) {
  const sel = document.getElementById('desk-session-type').value;
  const kind = sel === 'mock-set' ? 'exam-set' : sel === 'mock-desk' ? 'exam-desk' : sel;
  mount(bank, { kind, container: 'desk-question-area', questions: prepared, minutes: isTimed(sel) ? minutes : undefined, paperId: isMock(sel) ? document.getElementById('desk-mock-paper').value : undefined });
  document.getElementById('desk-filter-bar').classList.add('session-running');
}
export function mount(all, options) {
  dispose(); if (!options.keepPads) pads.clear(); bank = all; config = options; questions = [...options.questions];
  states = structuredClone(options.saved || {}); seconds = options.savedSeconds || 0; submitted = false;
  index = options.browsing ? Math.max(0, Math.min(options.startIndex || 0, questions.length - 1)) : questions.findIndex(q => !states[q.id]?.finished);
  if (!questions.length) { area().innerHTML = '<div class="empty-state"><p>No questions match. Change your filters to build a set.</p></div>'; return; }
  if (index < 0) { index = 0; submitted = true; config.onComplete?.(); summary(); return; }
  if (exam() && !config.minutes) config.minutes = pacedMinutes(questions.length, config.kind === 'exam-set' ? 'SET' : 'NWSSEE');
  deadline = Date.now() + (config.minutes || 45) * 60000; lastTick = Date.now();
  timer = setInterval(tick, 500);
  render();
}
function tick() {
  if (submitted) return;
  const now = Date.now();
  if (exam()) {
    seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
    if (!seconds) { submitExam(true); return; }
  } else if (!current().finished) seconds += (now - lastTick) / 1000;
  lastTick = now;
  const el = area()?.querySelector('[data-session-clock]');
  if (el) el.textContent = time(exam() ? (deadline - now) / 1000 : seconds);
}
function moveTo(nextIndex) {
  if (nextIndex < 0 || nextIndex >= questions.length) return;
  index = nextIndex; render();
  area().querySelector('.question-card')?.scrollIntoView({ block: 'start' });
}
function render() {
  const q = questions[index], st = current(), qNumber = index + 1;
  const pct = Math.round((qNumber / questions.length) * 100);
  const tutorial = getTutorial(q);
  const availableFollowUp = !exam() && !config.browsing && config.kind !== 'daily' && st.finished ? followUp(q, practiceBank(bank), getProgress(), questions.filter(item => states[item.id]?.finished).map(item => item.id)) : null;
  const wrong = st.firstAnswer && !st.firstAnswer.correct && !st.finished;
  area().innerHTML = `<div class="session-meta"><span class="session-meta__left">Q${qNumber} of ${questions.length} · ${exam() ? (config.paperId ? 'Mock paper' : 'Exam practice') : config.browsing ? 'Browse practice' : config.kind === 'daily' ? esc(config.reasons?.[q.id]) : 'Guided practice'}</span><span class="session-clock-pill"><span data-session-clock>${time(exam() ? (deadline - Date.now()) / 1000 : seconds)}</span> ${exam() ? 'left' : 'solving time'}</span>${config.browsing ? '<button class="text-button" id="desk-all-questions-btn">All questions</button>' : ''}</div>
    <div class="session-progress-bar" role="progressbar" aria-valuenow="${qNumber}" aria-valuemin="1" aria-valuemax="${questions.length}" aria-label="Question ${qNumber} of ${questions.length}"><div class="session-progress-fill" style="width:${pct}%"></div></div>
    <article class="question-card question-card--desk" aria-label="Question ${qNumber}">
      <div class="card-meta"><span class="topic-tag">${esc(TOPICS[q.topic])}</span>${difficulty(q.difficulty)}<button class="bookmark-btn ${isBookmarked(q.id) ? 'bookmarked' : ''}" id="desk-bookmark-btn" aria-pressed="${isBookmarked(q.id)}" aria-label="Bookmark this question">★</button></div>
      ${questionBody(q)}
      <section class="workpad" aria-label="Working out"><div class="workpad-bar"><strong>Working out pad</strong><span class="workpad-tools"><button type="button" class="btn btn--secondary btn--sm" id="wp-pen" aria-pressed="true">Pen</button><button type="button" class="btn btn--secondary btn--sm" id="wp-eraser" aria-pressed="false" ${config.kind === 'exam-desk' ? 'hidden' : ''}>Rub out</button><button type="button" class="btn btn--secondary btn--sm" id="wp-undo">Undo</button><button type="button" class="btn btn--secondary btn--sm" id="wp-clear">Clear</button></span></div><div class="workpad-surface"><canvas class="workpad-canvas" id="workpad" role="img" aria-label="Freehand space for working out. Draw with a finger or pen."></canvas><div class="workpad-eraser-outline" id="workpad-eraser-outline" aria-hidden="true" hidden></div></div></section>
      <form id="desk-answer-form">
      ${q.mode === 'set' ? `<fieldset class="exam-choices"><legend class="sr-only">Choose your answer</legend>${(q.options || []).map((opt, i) => `<label class="exam-option"><input type="radio" name="exam-answer" value="${esc(opt)}" ${st.input === opt ? 'checked' : ''} ${st.finished ? 'disabled' : ''}><span><strong>${String.fromCharCode(65 + i)}.</strong> ${esc(opt)}</span></label>`).join('')}</fieldset>` : `<label class="answer-label" for="desk-answer-input">Your final answer${q.unit ? ` (in ${esc(q.unit)})` : ''}</label><input type="text" class="answer-input" id="desk-answer-input" value="${esc(st.input)}" autocomplete="off" spellcheck="false" ${st.finished ? 'disabled' : ''} placeholder="Type your answer">`}
      ${!exam() && !st.finished ? `<p class="answer-status ${wrong ? 'incorrect' : ''}" role="status">${wrong ? 'Not quite yet — check your working, try again, or take a hint.' : ''}</p><div class="action-row"><button class="btn btn--primary-desk" type="submit" id="desk-check-btn">${wrong ? 'Try again' : 'Check answer'}</button><button class="btn btn--secondary" type="button" id="desk-hint-btn" ${st.hints >= q.hints.length ? 'disabled' : ''}>${st.hints ? 'Next hint' : 'Give me a hint'}</button><button class="text-button" type="button" id="desk-solution-btn">Show worked solution</button></div>` : ''}
      </form>
      ${!exam() && st.hints ? `<div class="hint-box" aria-live="polite"><strong>A step at a time</strong><ol>${q.hints.slice(0, st.hints).map(h => `<li>${esc(h)}</li>`).join('')}</ol><p class="muted">Answers using hints are tracked as supported practice.</p>${tutorial && st.hints >= q.hints.length ? `<div class="hint-tutorial"><p class="hint-tutorial-text">Still stuck? <strong>${esc(tutorial.concept)}</strong></p><div class="hint-tutorial-actions">${tutorial.videoId ? `<button type="button" class="btn btn--secondary btn--sm hint-video-toggle" id="desk-hint-video-toggle" aria-expanded="false"><span class="btn-icon">▶</span> <span class="btn-text">Watch video</span></button>` : ''}${tutorial.videoUrl ? `<a href="${esc(tutorial.videoUrl)}" target="_blank" rel="noopener noreferrer" class="hint-tutorial-link">Open on YouTube ↗</a>` : ''}${tutorial.webUrl ? `<a href="${esc(tutorial.webUrl)}" target="_blank" rel="noopener noreferrer" class="hint-tutorial-link">Practice questions ↗</a>` : ''}</div>${tutorial.videoId ? `<div class="tutorial-video-container" id="desk-hint-video-container" hidden><div class="video-responsive"><iframe data-src="https://www.youtube-nocookie.com/embed/${esc(tutorial.videoId)}?rel=0" title="${esc(tutorial.videoTitle)}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div></div>` : ''}</div>` : ''}</div>` : ''}
      ${st.finished ? `<div class="desk-result-msg ${st.independentCorrect ? 'correct' : ''}" role="status">${st.independentCorrect ? '✓ Correct independently' : st.finalCorrect ? '✓ You got there — keep practising this skill' : `The answer is ${esc(answerText(q))}`}</div>${st.finalCorrect ? '' : tempting(q, st.input)}<div class="explanation-box">${esc(q.explanation)}</div>${q.pitfall ? `<div class="pitfall-box"><strong>Watch out:</strong> ${esc(q.pitfall)}</div>` : ''}<p class="parent-prompt"><strong>Explain it:</strong> ${esc(q.parent_prompt || 'How could you check that your answer makes sense?')}</p>${tutorial ? `<div class="tutorial-card"><div class="tutorial-card-header"><span class="tutorial-badge">Skill Boost</span><div class="tutorial-card-title">${esc(tutorial.concept)}</div></div>${tutorial.steps ? `<div class="tutorial-approach"><strong>How to approach this:</strong><ol class="tutorial-steps">${tutorial.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>${tutorial.check ? `<p class="tutorial-check"><strong>Sanity check:</strong> ${esc(tutorial.check)}</p>` : ''}</div>` : ''}<div class="tutorial-media-actions">${tutorial.videoId ? `<button type="button" class="btn btn--secondary tutorial-video-toggle" id="desk-video-toggle" aria-expanded="false"><span class="btn-icon">▶</span> <span class="btn-text">Watch video walkthrough</span></button>` : ''}${tutorial.videoUrl ? `<a href="${esc(tutorial.videoUrl)}" target="_blank" rel="noopener noreferrer" class="tutorial-ext-link"><span>Open video on YouTube ↗</span></a>` : ''}${tutorial.webUrl ? `<a href="${esc(tutorial.webUrl)}" target="_blank" rel="noopener noreferrer" class="tutorial-ext-link"><span>${esc(tutorial.webTitle)} ↗</span></a>` : ''}</div>${tutorial.videoId ? `<div class="tutorial-video-container" id="desk-video-container" hidden><div class="video-responsive"><iframe data-src="https://www.youtube-nocookie.com/embed/${esc(tutorial.videoId)}?rel=0" title="${esc(tutorial.videoTitle)}" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div></div>` : ''}</div>` : ''}${availableFollowUp ? '<button class="btn btn--secondary" id="desk-followup-btn">Try a similar question →</button>' : ''}` : ''}
      ${exam() ? `<label class="flag-control"><input type="checkbox" id="desk-flag" ${st.flagged ? 'checked' : ''}> Flag to return to</label>` : ''}
      <div class="card-nav"><button class="btn btn--secondary" id="desk-prev-btn" ${index === 0 ? 'disabled' : ''}>← Previous</button>${exam() || st.finished || config.browsing ? `<button class="btn btn--primary-desk" id="desk-next-btn" ${config.browsing && index === questions.length - 1 ? 'disabled' : ''}>${index === questions.length - 1 ? exam() ? 'Review paper' : config.browsing ? 'Last question' : 'See results' : 'Next →'}</button>` : ''}</div>
    </article>
    ${exam() ? `<nav class="exam-nav" aria-label="Jump to a question">${questions.map((item, i) => `<button class="exam-number ${states[item.id]?.input ? 'answered' : ''} ${states[item.id]?.flagged ? 'flagged' : ''}" data-jump="${i}" aria-label="Question ${i + 1}${states[item.id]?.flagged ? ', flagged' : ''}${states[item.id]?.input ? ', answered' : ', unanswered'}" ${i === index ? 'aria-current="step"' : ''}>${i + 1}${states[item.id]?.flagged ? ' ⚑' : ''}</button>`).join('')}</nav><button class="btn btn--secondary btn--full" id="exam-review-btn">Review and submit paper</button>` : ''}`;
  bind(q, st, availableFollowUp);
  workpad(q);
}
const pads = new Map();
let padObserver = null;
let repaintPad = null;
function workpad(q) {
  padObserver?.disconnect(); padObserver = null; repaintPad = null;
  const cv = area().querySelector('#workpad'); if (!cv) return;
  const strokes = pads.get(q.id) ?? pads.set(q.id, []).get(q.id), ctx = cv.getContext('2d');
  const outline = area().querySelector('#workpad-eraser-outline');
  const eraserWidth = 32;
  let tool = 'pen', live = null, activeId = null, w = 0, h = 0;
  const ink = () => getComputedStyle(cv).color;
  const paint = () => {
    ctx.clearRect(0, 0, w, h); ctx.lineCap = ctx.lineJoin = 'round';
    for (const s of strokes) {
      ctx.strokeStyle = ink(); ctx.lineWidth = s.width ?? (s.erase ? 18 : 2.5);
      ctx.globalCompositeOperation = s.erase ? 'destination-out' : 'source-over';
      ctx.beginPath(); s.pts.forEach(([x, y], i) => i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h));
      if (s.pts.length === 1) ctx.lineTo(s.pts[0][0] * w + .1, s.pts[0][1] * h);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  };
  repaintPad = paint;
  const size = () => {
    const r = cv.getBoundingClientRect(), d = window.devicePixelRatio || 1;
    w = r.width; h = r.height; cv.width = w * d; cv.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0); paint();
  };
  const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const showOutline = e => {
    if (live && e.pointerId !== activeId) return;
    outline.hidden = tool !== 'eraser';
    if (!outline.hidden) {
      const [x, y] = pt(e);
      outline.style.left = `${x * 100}%`; outline.style.top = `${y * 100}%`;
    }
  };
  cv.onpointerdown = e => { if (live) return; activeId = e.pointerId; cv.setPointerCapture(e.pointerId); showOutline(e); live = { erase: tool === 'eraser', width: tool === 'eraser' ? eraserWidth : 2.5, pts: [pt(e)] }; strokes.push(live); paint(); };
  cv.onpointermove = e => { showOutline(e); if (!live || e.pointerId !== activeId) return; for (const ev of e.getCoalescedEvents?.() ?? [e]) live.pts.push(pt(ev)); paint(); };
  cv.onpointerleave = () => { outline.hidden = true; };
  cv.onpointerup = cv.onpointercancel = e => { if (e.pointerId === activeId) { live = null; activeId = null; if (e.pointerType !== 'mouse' || e.type === 'pointercancel') outline.hidden = true; } };
  const root = area(), $ = id => root.querySelector(id);
  const setTool = t => { tool = t; outline.hidden = true; cv.classList.toggle('is-erasing', t === 'eraser'); $('#wp-pen').setAttribute('aria-pressed', t === 'pen'); $('#wp-eraser').setAttribute('aria-pressed', t === 'eraser'); };
  $('#wp-pen').onclick = () => setTool('pen'); $('#wp-eraser').onclick = () => setTool('eraser');
  $('#wp-undo').onclick = () => { strokes.pop(); paint(); };
  $('#wp-clear').onclick = () => { strokes.length = 0; paint(); };
  size(); padObserver = new ResizeObserver(size); padObserver.observe(cv);
}
function bind(q, st, nextQuestion) {
  const root = area(), input = root.querySelector('#desk-answer-input');
  if (input) input.oninput = () => { st.input = input.value; save(); };
  root.querySelectorAll('[name="exam-answer"]').forEach(el => el.onchange = () => { st.input = el.value; save(); });
  root.querySelector('#desk-answer-form').onsubmit = event => {
    event.preventDefault();
    if (exam() || st.finished) return;
    if (!st.input.trim()) { root.querySelector('.answer-status').textContent = 'Enter an answer, or choose a hint.'; (input || root.querySelector('[name="exam-answer"]'))?.focus(); return; }
    const correct = checkAnswer(st.input, q);
    st.firstAnswer ??= { correct, assisted: st.hints > 0 };
    if (correct) finish(q, st, false);
    save(); render();
    if (!correct) area().querySelector('#desk-answer-input, [name="exam-answer"]:checked')?.focus();
  };
  const hint = root.querySelector('#desk-hint-btn');
  if (hint) hint.onclick = () => { st.hints = Math.min(st.hints + 1, q.hints.length); save(); render(); };
  const solution = root.querySelector('#desk-solution-btn');
  if (solution) solution.onclick = () => { finish(q, st, true); save(); render(); };
  root.querySelector('#desk-bookmark-btn').onclick = event => {
    const value = toggleBookmark(q.id); event.currentTarget.classList.toggle('bookmarked', value); event.currentTarget.setAttribute('aria-pressed', String(value));
  };
  root.querySelector('#desk-prev-btn').onclick = () => moveTo(index - 1);
  const allQuestions = root.querySelector('#desk-all-questions-btn');
  if (allQuestions) allQuestions.onclick = config.onBrowse;
  const next = root.querySelector('#desk-next-btn');
  if (next) next.onclick = () => {
    if (index < questions.length - 1) moveTo(index + 1);
    else if (exam()) reviewExam();
    else if (questions.every(item => states[item.id]?.finished)) { submitted = true; dispose(); config.onComplete?.(); save(); summary(); }
    else { index = questions.findIndex(item => !states[item.id]?.finished); render(); }
  };
  const similar = root.querySelector('#desk-followup-btn');
  if (similar) similar.onclick = () => {
    const existing = questions.findIndex(item => item.id === nextQuestion.id && !states[item.id]?.finished);
    if (existing >= 0) index = existing;
    else { questions.push(nextQuestion); states[nextQuestion.id] = undefined; index = questions.length - 1; }
    render();
  };
  const flag = root.querySelector('#desk-flag');
  if (flag) flag.onchange = () => { st.flagged = flag.checked; render(); };
  root.querySelectorAll('[data-jump]').forEach(el => el.onclick = () => { index = Number(el.dataset.jump); render(); });
  const review = root.querySelector('#exam-review-btn');
  if (review) review.onclick = reviewExam;
  const setupVideoToggle = (btnId, containerId) => {
    const btn = root.querySelector(btnId), container = root.querySelector(containerId);
    if (!btn || !container) return;
    btn.onclick = () => {
      const isHidden = container.hidden;
      container.hidden = !isHidden;
      btn.setAttribute('aria-expanded', String(isHidden));
      const textSpan = btn.querySelector('.btn-text');
      if (textSpan) textSpan.textContent = isHidden ? 'Hide video walkthrough' : 'Watch video walkthrough';
      if (isHidden) {
        const iframe = container.querySelector('iframe');
        if (iframe && !iframe.src && iframe.dataset.src) iframe.src = iframe.dataset.src;
      }
    };
  };
  setupVideoToggle('#desk-video-toggle', '#desk-video-container');
  setupVideoToggle('#desk-hint-video-toggle', '#desk-hint-video-container');
}
function finish(q, st, revealed) {
  if (st.finished) return;
  st.finished = true; st.finalCorrect = !revealed && checkAnswer(st.input, q);
  st.independentCorrect = Boolean(st.firstAnswer?.correct && !st.firstAnswer.assisted);
  if (questions.every(item => states[item.id]?.finished)) config.onComplete?.();
  recordResult(q.id, st.firstAnswer ? st.firstAnswer.correct ? 'correct' : 'incorrect' : 'assisted', { assisted: st.firstAnswer?.assisted ?? true, usedSupport: st.hints > 0 || revealed });
}
function reviewExam() {
  padObserver?.disconnect(); padObserver = null; repaintPad = null;
  const unanswered = questions.filter(q => !states[q.id]?.input.trim()).length;
  const flagged = questions.filter(q => states[q.id]?.flagged).length;
  area().innerHTML = `<section class="question-card question-card--desk"><h2>Check your paper</h2><div class="desk-preview-badges"><span class="preview-chip">${questions.length - unanswered} answered</span><span class="preview-chip preview-chip--neutral">${unanswered} unanswered</span><span class="preview-chip preview-chip--neutral">${flagged} flagged</span></div><p><span data-session-clock>${time((deadline - Date.now()) / 1000)}</span> left. You can jump back to any question before submitting.</p><nav class="exam-nav" aria-label="Review questions">${questions.map((q, i) => `<button class="exam-number ${states[q.id]?.input ? 'answered' : ''} ${states[q.id]?.flagged ? 'flagged' : ''}" data-jump="${i}">${i + 1}${states[q.id]?.flagged ? ' ⚑' : ''}${states[q.id]?.input ? ' ✓' : ' —'}</button>`).join('')}</nav><div class="action-row"><button class="btn btn--primary-desk" id="exam-submit-btn">Submit paper${unanswered ? ` (${unanswered} unanswered)` : ''}</button><button class="btn btn--secondary" id="exam-return-btn">Return to paper</button></div></section>`;
  area().querySelectorAll('[data-jump]').forEach(el => el.onclick = () => { index = Number(el.dataset.jump); render(); });
  area().querySelector('#exam-return-btn').onclick = render;
  area().querySelector('#exam-submit-btn').onclick = () => submitExam(false);
}
function submitExam(expired) {
  if (submitted) return;
  submitted = true; dispose();
  for (const q of questions) {
    const st = states[q.id] ??= { input: '', flagged: false };
    st.finished = true; st.finalCorrect = st.independentCorrect = checkAnswer(st.input, q);
    recordResult(q.id, st.finalCorrect ? 'correct' : 'incorrect');
  }
  seconds = (config.minutes || 45) * 60 - Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  config.expired = expired; summary();
}
function summary() {
  dispose();
  const correct = questions.filter(q => states[q.id]?.independentCorrect).length;
  const mistakes = questions.filter(q => !states[q.id]?.independentCorrect);
  const ratio = questions.length ? correct / questions.length : 0;
  const cheer = ratio >= 0.85 ? 'Outstanding mathematical thinking!' : ratio >= 0.6 ? 'Strong session — your methods are really clicking.' : 'Great perseverance! Every tricky puzzle builds exam muscle.';
  area().innerHTML = `<section class="summary-screen"><div class="summary-hero"><div class="summary-trophy" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg></div><h2>${config.kind === 'daily' ? 'Today’s practice complete' : 'Session complete'}</h2><div class="summary-score">${correct} / ${questions.length}</div><p class="summary-encouragement">${cheer}</p><p class="muted">Answered correctly on the first try, without hints</p><div class="summary-meta-pills"><span class="preview-chip preview-chip--neutral">${time(seconds)} ${exam() ? 'paper time' : 'solving time'}</span>${config.expired ? '<span class="preview-chip">Time up · auto-submitted</span>' : ''}</div></div><p class="muted" style="text-align:center">Supported work is valuable practice and is tracked separately from independent accuracy.</p><div class="summary-actions">${config.kind !== 'daily' ? '<button class="btn btn--primary-desk" id="summary-new-set-btn">New set</button>' : '<a href="#/" class="btn btn--brand">Back to home</a>'}${mistakes.length && config.kind !== 'daily' ? '<button class="btn btn--secondary" id="summary-review-btn">Practise missed skills</button>' : ''}<button class="btn btn--secondary" id="summary-print-btn">Print these questions</button>${allChoices(questions) ? '<button class="btn btn--secondary" id="summary-grid-btn">Print answer grid</button>' : ''}<button class="btn btn--secondary" id="summary-answers-btn">Print answer sheet</button></div><h3>Review your answers</h3>${questions.map((q, i) => `<details class="answer-review"><summary>${i + 1}. ${esc(TOPICS[q.topic])} — ${states[q.id]?.independentCorrect ? '✓ Independent' : 'Keep practising'}</summary>${questionBody(q)}<p>Your answer: ${esc(states[q.id]?.input || 'Not answered')}</p>${states[q.id]?.independentCorrect ? '' : tempting(q, states[q.id]?.input)}<p><strong>Answer: ${esc(answerText(q))}</strong></p><div class="explanation-box">${esc(q.explanation)}</div>${q.pitfall ? `<div class="pitfall-box"><strong>Watch out:</strong> ${esc(q.pitfall)}</div>` : ''}</details>`).join('')}</section>`;
  const root = area(), newSet = root.querySelector('#summary-new-set-btn');
  if (newSet) newSet.onclick = prompt;
  const review = root.querySelector('#summary-review-btn');
  if (review) review.onclick = () => {
    const selected = mistakes.map(q => followUp(q, practiceBank(bank), getProgress(), questions.map(item => item.id)) || q);
    mount(bank, { kind: 'practice', container: config.container, questions: [...new Map(selected.map(q => [q.id, q])).values()] });
  };
  root.querySelector('#summary-print-btn').onclick = () => printWorksheet(questions);
  const grid = root.querySelector('#summary-grid-btn');
  if (grid) grid.onclick = () => printWorksheet(questions, { grid: true });
  root.querySelector('#summary-answers-btn').onclick = () => printWorksheet(questions, { answers: true });
}
