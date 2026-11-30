import { getProgress, getDaily, saveDaily, localDate, getStreak } from './state.js';
import { dailyPlan, practiceBank } from './practice.js';
import { TOPICS, esc } from './content.js';
import * as desk from './desk.js';

function today() { return localDate(); }
export function getPlan(questions) {
  let plan = getDaily();
  if (plan?.date !== today() || !plan.items?.every(item => questions.some(q => q.id === item.id))) {
    const result = dailyPlan(practiceBank(questions), getProgress());
    plan = { date: today(), items: result.items.map(item => ({ id: item.question.id, reason: item.reason })), seconds: result.seconds, answers: {}, completed: false };
    saveDaily(plan);
  }
  // Keep the day's plan and history, but don't restore an old answer onto a revised question.
  const revisions = Object.fromEntries(plan.items.map(item => [item.id, questions.find(q => q.id === item.id).content_revision || 1]));
  const changed = plan.items.filter(item => (plan.revisions?.[item.id] || 1) !== revisions[item.id]);
  if (changed.length) {
    for (const item of changed) delete (plan.answers || {})[item.id];
    plan.completed = false;
  }
  if (changed.length || !plan.revisions) {
    plan.revisions = revisions;
    plan.seconds = plan.items.reduce((sum, item) => sum + questions.find(q => q.id === item.id).time_target_seconds, 0);
    saveDaily(plan);
  }
  return plan;
}

export function home(questions) {
  const plan = getPlan(questions);
  const progress = getProgress();
  const streak = getStreak();
  const done = Object.values(plan.answers || {}).filter(answer => answer.finished).length;
  const total = plan.items.length;

  // Live streak badge in header
  const streakPill = document.getElementById('nav-streak-pill');
  if (streakPill) {
    const days = streak.currentStreak || 0;
    streakPill.hidden = days === 0;
    if (days > 0) streakPill.textContent = `${days}d`;
  }

  // Inspiring momentum pills in hero
  const heroStats = document.getElementById('home-hero-stats');
  if (heroStats) {
    const entries = Object.values(progress);
    const solved = entries.reduce((sum, e) => sum + (e.attempted || 0) + (e.supported || 0) + (e.discussed || 0), 0);
    const mastered = entries.filter(e => (e.reviewLevel || 0) >= 1).length;
    const days = streak.currentStreak || 0;
    if (solved === 0) {
      heroStats.innerHTML = `
        <span class="hero-stat-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>${questions.length} original challenges</span>
        <span class="hero-stat-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>Works offline</span>
        <span class="hero-stat-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>10-min daily habit</span>`;
    } else {
      heroStats.innerHTML = `
        <span class="hero-stat-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 2c1 4 4 6 4 10a4 4 0 1 1-8 0c0-1.5.5-3 1.5-4.5C9.5 9.5 11 10 11 10s-1-4 1-8z"/></svg>${days} ${days === 1 ? 'day' : 'days'} streak</span>
        <span class="hero-stat-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="20 6 9 17 4 12"/></svg>${solved} practised</span>
        <span class="hero-stat-pill"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>${mastered} skills unlocked</span>`;
    }
  }

  // Daily Mission Card
  const dots = plan.items.map(item => {
    const isDone = Boolean(plan.answers?.[item.id]?.finished);
    return `<span class="daily-step-dot${isDone ? ' done' : ''}" aria-hidden="true"></span>`;
  }).join('');

  const el = document.getElementById('daily-home');
  if (el) {
    el.innerHTML = `
      <div class="daily-home__body">
        <div class="daily-home__top">
          <p class="eyebrow">${plan.completed ? 'Mission Complete' : 'Daily Mission'}</p>
          <span class="muted">${total} questions · ~${Math.ceil(plan.seconds / 60)} min</span>
        </div>
        <h2>${plan.completed ? 'Today’s practice is complete!' : 'Today’s 10-minute maths warm-up'}</h2>
        <p class="daily-home__desc">${plan.completed ? 'Brilliant consistency. Come back tomorrow for fresh puzzles and spaced review.' : 'A tailored mix of new puzzles, tricky skills to sharpen, and spaced revision. Go at your own pace.'}</p>
        <div class="daily-progress-row">
          <div class="daily-step-dots" aria-label="${done} of ${total} questions finished">${dots}</div>
          <span class="muted">${done} of ${total} completed today</span>
        </div>
      </div>
      <div class="daily-home__action">
        <a href="#/daily" class="btn ${plan.completed ? 'btn--secondary' : 'btn--brand'}">${plan.completed ? 'See today’s results' : done ? 'Continue practice' : 'Start today’s practice'} →</a>
      </div>`;
  }

  const countEl = document.getElementById('bank-count');
  if (countEl) {
    countEl.textContent = `${questions.length} original questions · 10 topics · offline-ready`;
  }

  // Topic worlds strip
  const topicsStrip = document.getElementById('home-topics-strip');
  if (topicsStrip) {
    const chips = Object.values(TOPICS).map(label => `<span class="topic-chip">${esc(label)}</span>`).join('');
    topicsStrip.innerHTML = `<span class="topics-strip__label">10 mathematical worlds inside the vault</span><div class="topics-chips">${chips}</div>`;
  }
}

export function init(questions) {
  const plan = getPlan(questions);
  desk.mount(practiceBank(questions), {
    kind: 'daily', container: 'daily-question-area',
    questions: plan.items.map(item => questions.find(q => q.id === item.id)),
    reasons: Object.fromEntries(plan.items.map(item => [item.id, item.reason])),
    saved: plan.answers,
    savedSeconds: plan.elapsed || 0,
    onSave: (answers, elapsed) => { plan.answers = answers; plan.elapsed = elapsed; saveDaily(plan); },
    onComplete: () => { plan.completed = true; saveDaily(plan); },
  });
}
export function dispose() { desk.dispose(); }
