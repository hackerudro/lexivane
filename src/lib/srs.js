// Spaced repetition engine.
// A card moves up a ladder of intervals. "stage" = number of steps climbed.
// Forgot → back to the first step. Difficult → repeat the step sooner.
// Good → one step up. Easy → two steps up.
import { MIN, DAY, clamp, humanInterval } from './util.js'

// minutes: 10 min, 1 d, 3 d, 7 d, 14 d, 30 d, 60 d, 90 d
export const DEFAULT_INTERVALS = [10, 1440, 4320, 10080, 20160, 43200, 86400, 129600]
export const INTENSITY = {
  relaxed: { mul: 1.25, name: 'Relaxed', note: 'Longer gaps, fewer reviews.' },
  normal: { mul: 1, name: 'Standard', note: 'The default schedule.' },
  intensive: { mul: 0.8, name: 'Intensive', note: 'Shorter gaps, more reviews, stronger memory.' },
}
export const GRADES = [
  { id: 'forgot', label: 'Forgot', key: '1' },
  { id: 'hard', label: 'Difficult', key: '2' },
  { id: 'good', label: 'Good', key: '3' },
  { id: 'easy', label: 'Easy', key: '4' },
]
export const MASTER_STAGE = 5 // the 30-day step has been reached

export function newCard(now, cfg) {
  return { stage: 0, due: now + stepMs(0, null, cfg), ease: 2.5, reps: 0, lapses: 0, ok: 0, bad: 0, introduced: now, last: now, recog: 0, prod: 0 }
}

// A word the learner says they already know: it skips the early steps but
// still returns for review, and is NOT counted as mastered until it is proven.
export function knownCard(now, cfg) {
  return { ...newCard(now, cfg), stage: 3, due: now + stepMs(3, null, cfg), known: true }
}

function stepMs(stage, card, cfg) {
  const ladder = (cfg && cfg.intervals && cfg.intervals.length ? cfg.intervals : DEFAULT_INTERVALS)
  const last = ladder.length - 1
  let minutes = stage <= last ? ladder[stage] : ladder[last] * Math.pow(1.5, stage - last)
  if (stage >= 1) {
    minutes *= (INTENSITY[cfg && cfg.intensity] || INTENSITY.normal).mul
    if (card && stage >= 2) minutes *= clamp(card.ease / 2.5, 0.7, 1.3)
  }
  return Math.round(minutes * MIN)
}

export function nextState(card, grade, now, cfg) {
  const c = { ...card }
  c.reps += 1
  c.last = now
  let interval
  if (grade === 'forgot') {
    c.stage = 0
    c.lapses += 1
    c.bad += 1
    c.ease = Math.max(1.3, c.ease - 0.2)
    interval = stepMs(0, c, cfg)
  } else if (grade === 'hard') {
    c.ok += 1
    c.ease = Math.max(1.3, c.ease - 0.15)
    interval = Math.max(stepMs(0, c, cfg), Math.round(stepMs(c.stage, c, cfg) * 0.5))
  } else {
    c.ok += 1
    if (grade === 'easy') c.ease = Math.min(3, c.ease + 0.15)
    c.stage += grade === 'easy' ? 2 : 1
    interval = stepMs(c.stage, c, cfg)
  }
  c.due = now + interval
  return { card: c, interval }
}

export function previewGrades(card, now, cfg) {
  const out = {}
  for (const g of GRADES) out[g.id] = humanInterval(nextState(card, g.id, now, cfg).interval)
  return out
}

export const accuracy = (c) => (c && c.ok + c.bad ? c.ok / (c.ok + c.bad) : 0)
export const isRecalled = (c) => !!c && c.ok >= 1
// Production score a word needs before it can count as applied or mastered.
export const PROD_APPLIED = 50
// Mastered = reached the 30-day step, answered correctly at least four times with
// 80% accuracy, and produced from memory (typed, transformed, used) more than once.
export const isMastered = (c) => !!c && c.stage >= MASTER_STAGE && c.ok >= 4 && accuracy(c) >= 0.8 && (c.prod || 0) >= PROD_APPLIED
export const isDue = (c, now) => !!c && c.due <= now
export const isOverdue = (c, now) => !!c && c.due <= now - DAY

// 0–100. Built from how far up the ladder the word is and how reliably it is recalled.
export function wordScore(c) {
  if (!c) return 0
  const ladder = Math.min(c.stage, 6) / 6
  return Math.round(ladder * 70 + accuracy(c) * 20 + (Math.min(c.ok, 5) / 5) * 10)
}

// ----- the five mastery stages -----
// A stage is earned only by answers, never by opening a word.
//   discovered  the word has been introduced in a lesson; nothing proven yet
//   recognized  at least one correct answer
//   recalled    remembered again after a day or more (second interval reached, two correct answers)
//   applied     produced from memory at least twice (production score >= 50) and held for 7 days
//   mastered    see isMastered
export const STAGES = ['discovered', 'recognized', 'recalled', 'applied', 'mastered']
export const STAGE_LABEL = { new: 'Not started', discovered: 'Discovered', recognized: 'Recognized', recalled: 'Recalled', applied: 'Applied', mastered: 'Mastered' }
export const STAGE_NOTE = {
  discovered: 'Introduced in a lesson. Nothing proven yet.',
  recognized: 'You have answered correctly at least once.',
  recalled: 'You remembered it again after a day or more.',
  applied: 'You have produced it from memory and kept it for a week.',
  mastered: 'Held for 30 days with at least 80% accuracy, including production.',
}
export function stageOf(c) {
  if (!c) return 'new'
  if (isMastered(c)) return 'mastered'
  if (c.stage >= 3 && c.ok >= 3 && (c.prod || 0) >= PROD_APPLIED) return 'applied'
  if (c.stage >= 2 && c.ok >= 2) return 'recalled'
  if (c.ok >= 1) return 'recognized'
  return 'discovered'
}
export const stageIndex = (c) => STAGES.indexOf(stageOf(c)) + 1 // 0 = not started
// A word that keeps slipping: shown under "needs attention", whatever its stage.
export const needsAttention = (c) => !!c && !isMastered(c) && (c.lapses >= 3 || (c.ok + c.bad >= 4 && accuracy(c) < 0.6))

// Kept for older code paths and saved filters: maps to the stage names.
export function statusOf(c) {
  if (!c) return 'new'
  if (needsAttention(c)) return 'difficult'
  return stageOf(c)
}
export const STATUS_LABEL = { ...STAGE_LABEL, difficult: 'Needs attention' }

// Separate skill scores (recognition / production), 0–100.
export const bump = (score, correct) => Math.round(correct ? score + (100 - score) * 0.3 : score * 0.6)
export const SKILL_OK = 70
