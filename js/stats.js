/**
 * stats.js — Stats / Progress screen.
 *
 * Reads progress from state.js and cross-references with the
 * full question bank to compute per-topic, per-mode, per-difficulty
 * accuracy figures. All computation is done fresh on each visit.
 */

import { getProgress, getStreak } from './state.js';
import { TOPICS as TOPIC_LABELS } from './content.js';

let _allQuestions = [];

// ── Public API ────────────────────────────────────────────────

export function init(questions) {
  _allQuestions = questions;
  _render();
}

// ── Rendering ─────────────────────────────────────────────────

function _render() {
  const content = document.getElementById('stats-content');
  const progress = getProgress();
  const streak   = getStreak();

  const attempted = Object.values(progress);
  const totalAttempted = attempted.reduce((s, e) => s + e.attempted, 0);
  const totalCorrect   = attempted.reduce((s, e) => s + e.correct,   0);
  const supported = attempted.reduce((s, e) => s + (e.supported || 0), 0);
  const discussed = attempted.reduce((s, e) => s + (e.discussed || 0), 0);

  if (totalAttempted + supported + discussed === 0) {
    content.innerHTML = `
      <div class="stats-empty">
        <div class="stats-empty__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
        </div>
        <h2>Your maths journey starts here</h2>
        <p>Complete a few puzzles in Daily Practice, Walk Mode, or Desk Mode and watch your accuracy, streak, and topic mastery grow.</p>
        <div class="action-row" style="justify-content:center; margin-top:0.5rem;">
          <a href="#/daily" class="btn btn--brand">Start today’s practice →</a>
          <a href="#/walk" class="btn btn--secondary">Try Walk Mode</a>
        </div>
      </div>`;
    return;
  }

  const overallPct = _pct(totalCorrect, totalAttempted);

  // By mode
  const walkStats = _statsByFilter(progress, q => q.mode === 'walk');
  const setStats  = _statsByFilter(progress, q => q.mode === 'set');
  const deskStats = _statsByFilter(progress, q => q.mode === 'desk');

  // By topic
  const TOPICS = Object.keys(TOPIC_LABELS);
  const topicStats = TOPICS.map(topic => ({
    topic,
    label: _topicLabel(topic),
    ...(_statsByFilter(progress, q => q.topic === topic)),
  })).filter(t => t.attempted > 0);

  // By difficulty
  const diffStats = [1, 2, 3].map(d => ({
    diff: d,
    label: d === 1 ? '1 — Warm-up' : d === 2 ? '2 — Exam-level' : '3 — Stretch',
    ...(_statsByFilter(progress, q => q.difficulty === d)),
  })).filter(d => d.attempted > 0);

  // Weak spots: subtopics with lowest accuracy (min 2 attempts, at most 3)
  const subtopicMap = {};
  _allQuestions.forEach(q => {
    const entry = progress[q.id];
    if (!entry || !entry.attempted) return;
    const key = `${q.topic}__${q.subtopic}`;
    if (!subtopicMap[key]) subtopicMap[key] = { topic: q.topic, subtopic: q.subtopic, correct: 0, attempted: 0 };
    subtopicMap[key].correct  += entry.correct;
    subtopicMap[key].attempted += entry.attempted;
  });
  const weakSpots = Object.values(subtopicMap)
    .map(s => ({ ...s, pct: _pct(s.correct, s.attempted) }))
    .filter(s => s.attempted >= 2 && s.pct < 60)
    .sort((a, b) => a.pct - b.pct)
    .slice(0, 3);

  content.innerHTML = `
    <div class="stats-bento">
      ${_cardOverall(totalCorrect, totalAttempted, overallPct)}
      ${_cardStreak(streak)}
      ${_cardTogether(supported, discussed)}
    </div>
    ${weakSpots.length ? _sectionWeakSpots(weakSpots) : ''}
    ${_sectionByMode(walkStats, setStats, deskStats)}
    ${_sectionByTopic(topicStats)}
    ${_sectionByDifficulty(diffStats)}
  `;
}

// ── Section builders ──────────────────────────────────────────

function _cardOverall(correct, attempted, pct) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const offset = attempted ? circumference * (1 - pct / 100) : circumference;
  return `
    <div class="stats-kpi-card stats-kpi-card--accuracy">
      <div class="stats-section-title" style="margin-bottom:0.25rem">Independent accuracy</div>
      <div class="stats-ring-wrap">
        <svg class="stats-ring" viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="${radius}" fill="none" stroke="var(--color-surface-3)" stroke-width="6"/>
          <circle cx="32" cy="32" r="${radius}" fill="none" stroke="var(--color-desk-vivid)" stroke-width="6" stroke-linecap="round"
            stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"
            transform="rotate(-90 32 32)"/>
        </svg>
        <div>
          <div class="stats-big-number">${attempted ? pct + '%' : '—'}</div>
          <div class="stats-sub">${correct} of ${attempted} first-try</div>
        </div>
      </div>
    </div>`;
}

function _cardStreak(streak) {
  const days = streak.currentStreak ?? 0;
  return `
    <div class="stats-kpi-card stats-kpi-card--streak">
      <div class="stats-section-title" style="margin-bottom:0.25rem">Daily streak</div>
      <div class="streak-display">
        <span class="streak-number">${days}</span>
        <span class="streak-label">${days === 1 ? 'day' : 'days'} in a row</span>
      </div>
      <div class="stats-sub">${days >= 3 ? 'Fantastic habit — keep the chain going!' : 'A little maths each day builds lasting confidence.'}</div>
    </div>`;
}

function _cardTogether(supported, discussed) {
  return `
    <div class="stats-kpi-card stats-kpi-card--support">
      <div class="stats-section-title" style="margin-bottom:0.25rem">Learning together</div>
      <div class="stats-big-number">${supported + discussed}</div>
      <div class="stats-sub">${supported} with hints · ${discussed} discussed</div>
      <a class="text-button" href="#/daily" style="padding-left:0; min-height:32px;">Open daily practice →</a>
    </div>`;
}

function _sectionByMode(walkStats, setStats, deskStats) {
  const rows = [
    _statRow('Walk Mode (oral)', walkStats),
    _statRow('SET-style written', setStats),
    _statRow('NWSSEE-style written', deskStats),
  ].filter(Boolean).join('');
  if (!rows) return '';
  return `
    <div class="stats-section">
      <div class="stats-section-title">By Mode</div>
      ${rows}
    </div>`;
}

function _sectionByTopic(topicStats) {
  if (!topicStats.length) return '';
  const rows = topicStats.map(t => _statRow(t.label, t)).join('');
  return `
    <div class="stats-section">
      <div class="stats-section-title">Topic Mastery</div>
      ${rows}
    </div>`;
}

function _sectionByDifficulty(diffStats) {
  if (!diffStats.length) return '';
  const rows = diffStats.map(d => _statRow(d.label, d)).join('');
  return `
    <div class="stats-section">
      <div class="stats-section-title">By Challenge Level</div>
      ${rows}
    </div>`;
}

function _sectionWeakSpots(spots) {
  const items = spots.map(s => `
    <div class="weak-spot-item">
      <span><strong>${_topicLabel(s.topic)}</strong> — ${_escHtml(s.subtopic.replace(/_/g, ' '))}</span>
      <span class="stats-pct needs-work">${s.pct}%</span>
    </div>`).join('');
  return `
    <div class="stats-section">
      <div class="stats-section-title">Focus Next</div>
      ${items}
    </div>`;
}

function _statRow(label, stats) {
  if (stats.attempted === 0) return '';
  const pct = stats.pct ?? _pct(stats.correct, stats.attempted);
  const tier = pct < 60 ? 'needs-work' : pct >= 80 ? 'strong' : '';
  return `
    <div class="stats-row">
      <span class="stats-row__label">${label}</span>
      <div class="stats-bar-wrap" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${label} accuracy">
        <div class="stats-bar ${tier}" style="width:${pct}%"></div>
      </div>
      <span class="stats-pct ${tier}">${pct}%</span>
    </div>`;
}

// ── Internal helpers ──────────────────────────────────────────

function _statsByFilter(progress, filterFn) {
  const matching = _allQuestions.filter(filterFn);
  let correct = 0, attempted = 0;
  matching.forEach(q => {
    const entry = progress[q.id];
    if (!entry) return;
    correct  += entry.correct;
    attempted += entry.attempted;
  });
  return { correct, attempted, pct: _pct(correct, attempted) };
}

function _pct(correct, attempted) {
  if (attempted === 0) return 0;
  return Math.round((correct / attempted) * 100);
}

function _topicLabel(topic) {
  return TOPIC_LABELS[topic] ?? topic;
}

function _escHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
