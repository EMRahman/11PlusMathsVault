import { recordResult, getSettings, updateSettings, isBookmarked, toggleBookmark, getBookmarks } from './state.js';
import { TOPICS, esc, shuffle, time, difficulty } from './content.js';
import { showQuestionBrowser } from './browse.js';

let bank = [], questions = [], index = 0, answers = {}, timer, remaining = 0, timerOn = false;
let browsing = false;
const oralLabels = { short: 'Easy to follow aloud', steps: 'Hold a few steps in mind', visualise: 'Picture the shape or movement' };
const area = () => document.getElementById('walk-question-area');
export function dispose() {
  clearInterval(timer);
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}
export function init(all) {
  dispose(); bank = all.filter(q => q.mode === 'walk'); timerOn = getSettings().walkTimer;
  for (const id of ['walk-topic-filter', 'walk-difficulty-filter', 'walk-bookmark-filter', 'walk-setsize-filter', 'walk-oral-filter']) document.getElementById(id).onchange = start;
  document.getElementById('walk-shuffle-btn').onclick = start;
  document.getElementById('walk-browse-btn').onclick = () => browse();
  start();
}
function pool() {
  const val = id => document.getElementById(id).value;
  const bookmarked = getBookmarks();
  return bank.filter(q => (!val('walk-topic-filter') || q.topic === val('walk-topic-filter')) && (!val('walk-difficulty-filter') || q.difficulty === Number(val('walk-difficulty-filter'))) && (val('walk-bookmark-filter') !== 'bookmarked' || bookmarked.includes(q.id)) && (!val('walk-oral-filter') || q.oral_load === val('walk-oral-filter')));
}
function start() {
  dispose(); index = 0; answers = {}; browsing = false;
  questions = shuffle(pool()).slice(0, Number(document.getElementById('walk-setsize-filter').value));
  render();
}
function browse(session) {
  dispose();
  const list = session?.questions || pool();
  showQuestionBrowser(area(), list, {
    buttonClass: 'btn--primary', selectedId: session?.selectedId, onBack: start,
    onSelect: selectedIndex => {
      questions = list; index = selectedIndex; answers = session?.answers || {}; browsing = true;
      render();
    },
  });
}
function moveTo(nextIndex) {
  if (nextIndex < 0 || nextIndex >= questions.length) return;
  index = nextIndex; render();
  area().querySelector('.question-card')?.scrollIntoView({ block: 'start' });
}
function render() {
  dispose();
  if (!questions.length) { area().innerHTML = '<div class="empty-state"><p>No questions match. Try another topic, difficulty or listening level.</p></div>'; return; }
  const q = questions[index];
  const st = answers[q.id] ??= { revealed: false, choice: -1, showChoices: false, result: null };
  const pct = Math.round(((index + 1) / questions.length) * 100);
  st.deadline ??= Date.now() + q.time_target_seconds * 1000;
  remaining = Math.max(0, Math.ceil((st.deadline - Date.now()) / 1000));
  area().innerHTML = `<div class="session-meta"><span class="session-meta__left">Question ${index + 1} of ${questions.length}</span><button class="text-button" id="walk-finish-btn">${browsing ? 'All questions' : 'Finish walk'}</button></div>
    <div class="session-progress-bar" role="progressbar" aria-valuenow="${index + 1}" aria-valuemin="1" aria-valuemax="${questions.length}" aria-label="Question ${index + 1} of ${questions.length}"><div class="session-progress-fill session-progress-fill--walk" style="width:${pct}%"></div></div>
    <article class="question-card question-card--walk" id="walk-card" aria-label="Question ${index + 1}">
    <div class="card-meta"><span class="topic-tag">${esc(TOPICS[q.topic])}</span>${difficulty(q.difficulty)}<span class="oral-tag">${oralLabels[q.oral_load]}</span><div class="card-controls"><button class="timer-toggle-btn" id="walk-timer-toggle" aria-pressed="${timerOn}">${timerOn ? '<span id="walk-timer-count">' + time(remaining) + '</span>' : 'Show timer'}</button><button class="bookmark-btn ${isBookmarked(q.id) ? 'bookmarked' : ''}" id="walk-bookmark-btn" aria-label="Bookmark this question" aria-pressed="${isBookmarked(q.id)}">★</button></div></div>
    <p class="question-text">${esc(q.question)}</p>
    ${'speechSynthesis' in window ? '<button class="btn btn--secondary" id="walk-listen-btn" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg><span>Read question aloud</span></button>' : '<p class="muted">Read this question aloud to your child.</p>'}
    <div class="walk-choice-controls"><label><input type="checkbox" id="walk-recall-toggle" ${getSettings().walkRecall !== false ? 'checked' : ''}> Try without choices first</label>${getSettings().walkRecall !== false ? `<button class="text-button" id="walk-choices-btn" aria-expanded="${st.showChoices || st.revealed}">${st.showChoices || st.revealed ? 'Hide choices' : 'Show choices'}</button>` : ''}</div>
    <ul class="options-list" id="walk-options" ${!st.showChoices && getSettings().walkRecall !== false && !st.revealed ? 'hidden' : ''}>${q.options.map((opt, i) => `<li><button class="option-item ${st.choice === i ? 'option-item--selected' : ''} ${st.revealed && i === q.answer_index ? 'option-item--correct' : ''} ${st.revealed && st.choice === i && i !== q.answer_index ? 'option-item--wrong' : ''}" data-choice="${i}" aria-pressed="${st.choice === i}" ${st.revealed ? 'disabled' : ''}><span class="option-label">${String.fromCharCode(65 + i)}</span><span>${esc(opt)}</span></button></li>`).join('')}</ul>
    ${st.revealed ? `<div class="answer-reveal"><div class="correct-answer-banner">✓ ${q.answer_display} — ${esc(q.answer)}</div>${st.choice >= 0 && st.choice !== q.answer_index && q.distractor_notes?.[q.options[st.choice]] ? `<p class="why-tempting"><strong>Why that answer is tempting:</strong> ${esc(q.distractor_notes[q.options[st.choice]])}</p>` : ''}<div class="explanation-box">${esc(q.explanation)}</div>${q.pitfall ? `<div class="pitfall-box"><strong>Watch out:</strong> ${esc(q.pitfall)}</div>` : ''}<p class="parent-prompt"><strong>Ask together:</strong> ${esc(q.parent_prompt)}</p><div class="result-buttons"><button class="btn btn--correct" data-result="correct" ${st.result ? 'disabled' : ''}>✓ Got it</button><button class="btn btn--incorrect" data-result="incorrect" ${st.result ? 'disabled' : ''}>Try again later</button><button class="btn btn--secondary" data-result="discussed" ${st.result ? 'disabled' : ''}>Discussed together</button></div><p class="muted" role="status">${st.result ? 'Saved! Ready for the next puzzle.' : 'Mark how it went. Discussions are tracked separately from independent accuracy.'}</p></div>` : '<button class="btn btn--primary btn--full" id="walk-show-answer-btn">Show answer</button>'}
    <div class="card-nav"><button class="btn btn--secondary" id="walk-prev-btn" ${index === 0 ? 'disabled' : ''}>← Previous</button><button class="btn btn--primary" id="walk-next-btn" ${browsing && index === questions.length - 1 ? 'disabled' : ''}>${index === questions.length - 1 ? browsing ? 'Last question' : 'Finish walk' : 'Next →'}</button></div></article>`;
  area().querySelectorAll('[data-choice]').forEach(el => el.onclick = () => { st.choice = Number(el.dataset.choice); render(); });
  const reveal = area().querySelector('#walk-show-answer-btn');
  if (reveal) reveal.onclick = () => { st.revealed = true; render(); };
  area().querySelectorAll('[data-result]').forEach(el => el.onclick = () => {
    if (st.result) return;
    st.result = el.dataset.result; recordResult(q.id, st.result); render();
  });
  area().querySelector('#walk-prev-btn').onclick = () => moveTo(index - 1);
  area().querySelector('#walk-next-btn').onclick = () => { if (index < questions.length - 1) moveTo(index + 1); else if (!browsing) summary(); };
  area().querySelector('#walk-finish-btn').onclick = () => browsing ? browse({ questions, answers, selectedId: q.id }) : summary();
  area().querySelector('#walk-bookmark-btn').onclick = () => { toggleBookmark(q.id); render(); };
  area().querySelector('#walk-timer-toggle').onclick = () => { timerOn = !timerOn; updateSettings({ walkTimer: timerOn }); render(); };
  area().querySelector('#walk-recall-toggle').onchange = event => { updateSettings({ walkRecall: event.target.checked }); st.showChoices = false; render(); };
  const choicesButton = area().querySelector('#walk-choices-btn');
  if (choicesButton) {
    choicesButton.disabled = st.revealed;
    choicesButton.onclick = () => { st.showChoices = !st.showChoices; render(); };
  }
  const card = area().querySelector('#walk-card');
  let touch;
  card.addEventListener('touchstart', event => {
    if (!event.target.closest('button, input, label')) touch = event.touches[0];
    else touch = null;
  }, { passive: true });
  card.addEventListener('touchend', event => {
    if (!touch) return;
    const dx = event.changedTouches[0].clientX - touch.clientX;
    const dy = event.changedTouches[0].clientY - touch.clientY;
    if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx)) return;
    if (dx > 0 && index > 0) moveTo(index - 1);
    else if (dx < 0) { if (index < questions.length - 1) moveTo(index + 1); else if (!browsing) summary(); }
  }, { passive: true });
  const listen = area().querySelector('#walk-listen-btn');
  if (listen) listen.onclick = () => {
    const label = listen.querySelector('span') || listen;
    if (window.speechSynthesis.speaking) { window.speechSynthesis.cancel(); label.textContent = 'Read question aloud'; listen.setAttribute('aria-pressed', 'false'); return; }
    const utterance = new SpeechSynthesisUtterance(spoken(q.spoken_question || q.question));
    utterance.lang = 'en-GB'; utterance.rate = 0.85;
    label.textContent = 'Stop reading'; listen.setAttribute('aria-pressed', 'true');
    utterance.onend = utterance.onerror = () => { label.textContent = 'Read question aloud'; listen.setAttribute('aria-pressed', 'false'); };
    window.speechSynthesis.speak(utterance);
  };
  if (timerOn && !st.revealed) {
    timer = setInterval(() => {
      remaining = Math.max(0, Math.ceil((st.deadline - Date.now()) / 1000));
      const el = document.getElementById('walk-timer-count');
      if (el) el.textContent = remaining ? time(remaining) : 'Take your time';
      if (!remaining) clearInterval(timer);
    }, 1000);
  }
}
function summary() {
  dispose();
  const results = Object.values(answers);
  const count = result => results.filter(st => st.result === result).length;
  const marked = results.filter(st => st.result).length;
  area().innerHTML = `<section class="summary-screen"><div class="summary-hero summary-hero--walk"><div class="summary-trophy" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg></div><h2>Walk complete!</h2><p class="summary-score">${marked} ${marked === 1 ? 'question' : 'questions'} practised</p><p class="summary-encouragement">Talking through a method out loud builds real mathematical fluency.</p><div class="walk-summary"><div class="walk-summary-stat">✓ ${count('correct')} independent</div><div class="walk-summary-stat">↻ ${count('incorrect')} to revisit</div><div class="walk-summary-stat">↔ ${count('discussed')} discussed together</div></div><p class="muted">${questions.length - marked} left unmarked · Missed and discussed skills return in future revision.</p></div><div class="action-row"><button class="btn btn--primary" id="walk-again-btn">Another short walk</button><a class="btn btn--secondary" href="#/">Back to home</a></div></section>`;
  area().querySelector('#walk-again-btn').onclick = start;
}
function spoken(text) {
  return text.replace(/(\d+)\/(\d+)/g, '$1 over $2').replace(/×/g, ' times ').replace(/÷/g, ' divided by ').replace(/−/g, ' minus ').replace(/²/g, ' squared ').replace(/³/g, ' cubed ').replace(/%/g, ' percent ').replace(/°/g, ' degrees ').replace(/£(\d+)\.(\d{2})/g, '$1 pounds and $2 pence').replace(/£/g, ' pounds ').replace(/\bcm\b/g, ' centimetres ').replace(/\bkg\b/g, ' kilograms ').replace(/\bkm\b/g, ' kilometres ');
}
