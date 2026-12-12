// Everything the dashboard, the plan and the analytics pages need, computed from the saved state.
import { DAY, dayKey, startOfDay, pct } from './util.js'
import { isMastered, isRecalled, isDue, isOverdue, wordScore, accuracy, stageOf, needsAttention, SKILL_OK } from './srs.js'
import { levelRank } from './data.js'
import { pathwayFor, orderFamilies } from './pathway.js'

export const PRESETS = [
  { id: 'light', name: 'Light', families: 5 },
  { id: 'moderate', name: 'Moderate', families: 10 },
  { id: 'intensive', name: 'Intensive', families: 20 },
  { id: 'extreme', name: 'Extreme', families: 30 },
  { id: 'custom', name: 'Custom', families: null },
]

// rough time costs, used to keep the day inside the chosen study time
const SEC_PER_REVIEW = 12
const MIN_PER_FAMILY = 4

export function familyProgress(fam, s) {
  let intro = 0
  let mastered = 0
  let score = 0
  for (const k of fam.keys) {
    const c = s.words[k]
    if (c) intro++
    if (isMastered(c)) mastered++
    score += wordScore(c)
  }
  const n = fam.keys.length || 1
  return {
    introduced: !!s.families[fam.id] || intro === n,
    started: intro > 0,
    mastered: mastered === n,
    masteredWords: mastered,
    score: Math.round(score / n),
    known: !!(s.families[fam.id] && s.families[fam.id].known),
  }
}

export function lastDays(s, n, now = Date.now()) {
  const out = []
  const start = startOfDay(now)
  for (let i = n - 1; i >= 0; i--) {
    const t = start - i * DAY
    const k = dayKey(t)
    const e = s.log[k] || {}
    out.push({ key: k, t, reviews: e.reviews || 0, correct: e.correct || 0, newFam: e.newFam || 0, newWords: e.newWords || 0, ex: e.ex || 0, exOk: e.exOk || 0, mastered: e.mastered || 0 })
  }
  return out
}

const active = (e) => !!e && (e.reviews || e.newFam || e.ex)

export function streak(s, now = Date.now()) {
  let n = 0
  let t = startOfDay(now)
  if (!active(s.log[dayKey(t)])) t -= DAY // today not done yet: the streak is still alive
  while (active(s.log[dayKey(t)])) { n++; t -= DAY }
  let best = 0
  let run = 0
  let prev = null
  for (const k of Object.keys(s.log).sort()) {
    if (!active(s.log[k])) continue
    const cur = new Date(k + 'T00:00:00').getTime()
    run = prev !== null && Math.round((cur - prev) / DAY) === 1 ? run + 1 : 1
    best = Math.max(best, run)
    prev = cur
  }
  return { current: n, best: Math.max(best, n) }
}

// Order in which new families are introduced. With learning goals, the pathway decides:
// the learner's level up to the pathway's ceiling first, the chosen and pathway lists
// first inside that, then priority. Nothing is ever removed from the queue, so every
// family stays reachable. Without goals: preferred lists, then level, then priority.
export function newQueue(s, index) {
  const plan = s.settings.plan
  const open = index.families.filter((f) => !s.families[f.id] && !f.keys.every((k) => s.words[k]))
  if (s.settings.goals) return orderFamilies(open, pathwayFor(s.settings.goals), plan.lists || [])
  const start = levelRank(plan.proficiency)
  const pref = new Set(plan.lists || [])
  return open
    .map((f) => {
      const r = levelRank(f.level)
      return {
        f,
        a: pref.size && !f.lists.some((l) => pref.has(l)) ? 1 : 0,
        b: r >= start ? r - start : 10 + (start - r),
        c: f.priority,
      }
    })
    .sort((x, y) => x.a - y.a || x.b - y.b || x.c - y.c || (x.f.id < y.f.id ? -1 : 1))
    .map((x) => x.f)
}

export function computeStats(s, index, now = Date.now()) {
  const cards = Object.entries(s.words).filter(([k]) => index.byKey[k])
  const due = []
  let overdue = 0
  let recalled = 0
  let mastered = 0
  let recogOk = 0
  let prodOk = 0
  let recogSum = 0
  let prodSum = 0
  const stages = { discovered: 0, recognized: 0, recalled: 0, applied: 0, mastered: 0 }
  let attention = 0
  const byStage = [0, 0, 0, 0, 0, 0, 0]
  for (const [key, c] of cards) {
    if (isDue(c, now)) due.push(key)
    if (isOverdue(c, now)) overdue++
    if (isRecalled(c)) recalled++
    if (isMastered(c)) mastered++
    if ((c.recog || 0) >= SKILL_OK) recogOk++
    if ((c.prod || 0) >= SKILL_OK) prodOk++
    recogSum += c.recog || 0
    prodSum += c.prod || 0
    stages[stageOf(c)]++
    if (needsAttention(c)) attention++
    byStage[Math.min(c.stage, 6)]++
  }
  due.sort((a, b) => s.words[a].due - s.words[b].due)
  const introduced = cards.length

  let famIntroduced = 0
  let famMastered = 0
  for (const f of index.families) {
    const p = familyProgress(f, s)
    if (p.introduced) famIntroduced++
    if (p.mastered) famMastered++
  }

  const week = lastDays(s, 7, now)
  const month = lastDays(s, 30, now)
  const sum = (arr, k) => arr.reduce((a, e) => a + e[k], 0)
  const acc7 = { n: sum(week, 'reviews') + sum(week, 'ex'), ok: sum(week, 'correct') + sum(week, 'exOk') }
  const acc30 = { n: sum(month, 'reviews') + sum(month, 'ex'), ok: sum(month, 'correct') + sum(month, 'exOk') }

  // reviews coming up in the next 14 days (index 0 = due today or earlier)
  const forecast = Array.from({ length: 14 }, (_, i) => ({ t: startOfDay(now) + i * DAY, n: 0 }))
  const endToday = startOfDay(now) + DAY
  for (const [, c] of cards) {
    const i = c.due < endToday ? 0 : Math.floor((c.due - startOfDay(now)) / DAY)
    if (i < 14) forecast[i].n++
  }

  const difficult = cards
    .filter(([, c]) => c.bad > 0)
    .map(([key, c]) => ({ key, card: c, weight: c.lapses * 2 + c.bad - c.ok * 0.5 }))
    .filter((x) => x.weight > 0 || needsAttention(x.card))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 30)
  const recentlyMastered = cards
    .filter(([, c]) => c.masteredAt)
    .sort((a, b) => b[1].masteredAt - a[1].masteredAt)
    .slice(0, 12)
    .map(([key]) => key)

  // ----- the daily plan -----
  const plan = s.settings.plan
  const today = s.log[dayKey(now)] || {}
  const reasons = []
  let factor = 1
  const accRate = acc7.n >= 20 ? acc7.ok / acc7.n : null
  if (overdue > 60) { factor = 0; reasons.push(`${overdue} reviews are more than a day late. Clear them before adding new families.`) }
  else if (overdue > 25) { factor *= 0.5; reasons.push(`${overdue} reviews are overdue, so new families are halved today.`) }
  if (accRate !== null && accRate < 0.6) { factor *= 0.5; reasons.push(`Your accuracy this week is ${Math.round(accRate * 100)}%. Fewer new families will help you fix what you already started.`) }
  else if (accRate !== null && accRate < 0.75) { factor *= 0.75; reasons.push(`Your accuracy this week is ${Math.round(accRate * 100)}%, so the new-family load is a little lighter.`) }
  else if (accRate !== null && accRate > 0.92 && overdue < 5 && acc7.n >= 40) { factor *= 1.2; reasons.push(`Your accuracy this week is ${Math.round(accRate * 100)}% with almost nothing overdue, so you get a few extra families.`) }
  let newTarget = Math.round(plan.newPerDay * factor)
  if (factor > 0) newTarget = Math.max(1, newTarget)
  const reviewMin = (due.length * SEC_PER_REVIEW) / 60
  const room = Math.floor((plan.dailyMinutes - reviewMin) / MIN_PER_FAMILY)
  if (factor > 0 && room < newTarget) {
    const fit = Math.max(1, room)
    if (fit < newTarget) {
      reasons.push(`Your ${plan.dailyMinutes}-minute day has room for ${fit} new famil${fit === 1 ? "y" : "ies"} after about ${Math.round(reviewMin)} minutes of reviews. Raise the daily study time in Settings to learn more.`)
      newTarget = fit
    }
  }
  const newDone = today.newFam || 0
  const newLeft = Math.max(0, newTarget - newDone)
  const estMinutes = Math.round(reviewMin + newLeft * MIN_PER_FAMILY)

  // ----- estimated completion -----
  const targetFamilies = Math.min(plan.targetFamilies, Math.max(index.families.length, 1))
  const remaining = Math.max(0, targetFamilies - famIntroduced)
  const activeDays = lastDays(s, 14, now).filter((d) => d.newFam > 0)
  const measured = activeDays.length >= 5 ? sum(lastDays(s, 14, now), 'newFam') / 14 : null
  const pace = measured && measured > 0 ? measured : Math.max(1, plan.newPerDay)
  const daysLeft = Math.ceil(remaining / pace)
  const finish = remaining ? startOfDay(now) + daysLeft * DAY : now
  let deadline = null
  if (plan.deadline) {
    const dl = new Date(plan.deadline + 'T00:00:00').getTime()
    const days = Math.max(1, Math.ceil((dl - startOfDay(now)) / DAY))
    deadline = { t: dl, days, needPerDay: Math.ceil(remaining / days), onTrack: finish <= dl }
  }

  return {
    totalFamilies: index.families.length,
    totalWords: index.words.length,
    introduced, recalled, mastered, famIntroduced, famMastered,
    due, overdue,
    recog: { ok: recogOk, pct: pct(recogOk, introduced), avg: introduced ? Math.round(recogSum / introduced) : 0 },
    prod: { ok: prodOk, pct: pct(prodOk, introduced), avg: introduced ? Math.round(prodSum / introduced) : 0 },
    acc7: acc7.n ? Math.round((acc7.ok / acc7.n) * 100) : null,
    acc30: acc30.n ? Math.round((acc30.ok / acc30.n) * 100) : null,
    stages, attention, byStage, week, month, forecast, difficult, recentlyMastered,
    streak: streak(s, now),
    today: { reviews: today.reviews || 0, newFam: newDone, ex: today.ex || 0 },
    plan: { newTarget, newLeft, reasons, estMinutes, baseNew: plan.newPerDay },
    completion: { remaining, pace, measured: !!measured, finish, deadline, targetFamilies, libraryShort: plan.targetFamilies > index.families.length },
  }
}

export { accuracy }
