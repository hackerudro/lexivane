// The personal roadmap: the stages and milestones in src/data/roadmap.json, measured
// against what the learner has really done. Nothing here is typed in by hand: every
// number comes from the saved state, so the roadmap moves only when the learner does.
import { ROADMAP, READINGS, FUNCTIONS, levelRank } from './data.js'
import { pathwayFor, curriculum, planFromGoals, deadlineTime } from './pathway.js'
import { stageIndex, needsAttention } from './srs.js'
import { DAY, dayKey, startOfDay, clamp } from './util.js'

const words = (n, one, many) => `${n} ${n === 1 ? one : many || `${one}s`}`
const pctText = (x) => `${Math.round(x * 100)}%`

// What one milestone needs, and how far the learner is. -> { value, goal, done, share, detail }
export function measure(m, ctx) {
  const { s, index, pathway, fams, now } = ctx
  const spec = m.measure || {}
  const res = (value, goal, detail, extraOk = true) => {
    const share = goal > 0 ? clamp(value / goal, 0, 1) : 0
    return { value, goal, share: extraOk ? share : Math.min(share, 0.95), done: goal > 0 && value >= goal && extraOk, detail }
  }
  switch (spec.type) {
    case 'assessment': {
      const done = !!s.assessment
      return { value: done ? 1 : 0, goal: 1, share: done ? 1 : 0, done, detail: done ? `Placement test taken: level ${s.assessment.level || '?'} (an estimate).` : 'Not taken yet. It has 24 questions.' }
    }
    case 'families': {
      const started = fams.filter((f) => s.families[f.id] || f.keys.some((k) => s.words[k])).length
      const goal = Math.max(spec.min || 1, Math.ceil(fams.length * spec.share))
      return res(started, Math.min(goal, Math.max(1, fams.length)), `${started} of ${Math.min(goal, Math.max(1, fams.length))} word families started`)
    }
    case 'days': {
      const days = Object.values(s.log).filter((d) => (d.reviews || 0) > 0).length
      return res(days, spec.n, `Reviews answered on ${words(days, 'day')} of ${spec.n}`)
    }
    case 'practice': {
      let n = 0
      let ok = 0
      for (const mode of spec.modes) { const p = s.practice[mode]; if (p) { n += p.n; ok += p.ok } }
      const acc = n ? ok / n : 0
      const accOk = !spec.accuracy || n < spec.n || acc >= spec.accuracy
      const unit = spec.unit || 'answers'
      return res(n, spec.n, `${n} of ${spec.n} ${unit}${spec.accuracy && n ? ` · ${pctText(acc)} correct (needs ${pctText(spec.accuracy)})` : ''}`, accOk)
    }
    case 'stage': {
      const cards = Object.entries(s.words).filter(([k]) => index.byKey[k])
      const at = cards.filter(([, c]) => stageIndex(c) >= spec.stage).length
      const base = spec.of === 'studied' ? cards.length : fams.reduce((n, f) => n + f.members.length, 0)
      const goal = Math.max(spec.min || 1, Math.ceil(base * spec.share))
      const name = ['', 'Discovered', 'Recognized', 'Recalled', 'Applied', 'Mastered'][spec.stage]
      return res(at, goal, `${at} of ${goal} words at ${name} or beyond`)
    }
    case 'topics': {
      const count = {}
      for (const f of index.families) if (s.families[f.id] || f.keys.some((k) => s.words[k])) for (const t of f.topics) count[t] = (count[t] || 0) + 1
      const n = Object.values(count).filter((c) => c >= 2).length
      return res(n, spec.n, `${n} of ${spec.n} topics with at least two families started`)
    }
    case 'reading': {
      let pool = READINGS
      if (spec.pathway) pool = READINGS.filter((r) => pathway.reading.includes(r.level))
      if (spec.hardest) { const top = Math.max(...pathway.reading.map(levelRank)); pool = READINGS.filter((r) => levelRank(r.level) >= top) }
      const done = pool.filter((r) => s.reading[r.id]).length
      const goal = Math.min(spec.n, Math.max(1, pool.length))
      return res(done, goal, `${done} of ${goal} passages finished${pool.length < spec.n ? ` (the library has ${pool.length} at this level)` : ''}`)
    }
    case 'language': {
      const sets = FUNCTIONS.filter((f) => f.skill === spec.skill && (!f.module || !pathway.module || f.module === pathway.module))
      const done = sets.filter((f) => ((s.practice[`language:${f.id}`] || {}).n || 0) >= 4).length
      const goal = Math.min(spec.n, Math.max(1, sets.length))
      return res(done, goal, sets.length ? `${done} of ${goal} language sets practised` : 'No language sets are installed for this skill.')
    }
    case 'drafts': {
      const n = Object.values(s.drafts || {}).filter((d) => d && String(d.text || '').trim().split(/\s+/).length >= 80).length
      return res(n, spec.n, `${n} of ${spec.n} drafts of 80 words or more`)
    }
    case 'attention': {
      const cards = Object.entries(s.words).filter(([k]) => index.byKey[k])
      const weak = cards.filter(([, c]) => needsAttention(c)).length
      const enough = cards.length >= 20
      const done = enough && weak <= spec.max
      return { value: weak, goal: spec.max, share: done ? 1 : enough ? clamp(spec.max / Math.max(weak, 1), 0, 0.95) : 0, done, detail: enough ? `${words(weak, 'word')} need attention (aim for ${spec.max} or fewer)` : 'Study at least 20 words first.' }
    }
    case 'accuracy': {
      let n = 0
      let ok = 0
      for (let i = 0; i < spec.days; i++) { const d = s.log[dayKey(now - i * DAY)]; if (d) { n += (d.reviews || 0) + (d.ex || 0); ok += (d.correct || 0) + (d.exOk || 0) } }
      const acc = n ? ok / n : 0
      return res(n, spec.answers, n ? `${n} of ${spec.answers} answers in ${spec.days} days · ${pctText(acc)} correct (needs ${pctText(spec.accuracy)})` : `No answers in the last ${spec.days} days`, n < spec.answers || acc >= spec.accuracy)
    }
    case 'checks': {
      const n = spec.items.filter((it) => s.roadmap.checks[it.id]).length
      return res(n, spec.items.length, `${n} of ${spec.items.length} items ticked`)
    }
    default:
      return { value: 0, goal: 1, share: 0, done: false, detail: '' }
  }
}

// -> { stages[], current, overall, start, end, hasDeadline, plan, pathway, next[], weeks[], status }
export function buildRoadmap(s, index, now = Date.now(), data = ROADMAP) {
  const goals = s.settings.goals || { objectives: [], proficiency: s.settings.plan.proficiency || 'B1', dailyMinutes: s.settings.plan.dailyMinutes || 30, deadline: { kind: 'none' }, startedAt: s.created || now }
  const pathway = pathwayFor(goals)
  const fams = curriculum(index, pathway)
  const started = fams.filter((f) => s.families[f.id] || f.keys.some((k) => s.words[k])).length
  const plan = planFromGoals(goals, index, { started, now })
  const ctx = { s, index, pathway, fams, now }
  const start = startOfDay(goals.startedAt || s.created || now)
  const dl = deadlineTime(goals, now)
  const end = Math.max(start + 14 * DAY, dl || plan.finish + Math.round((plan.finish - startOfDay(now)) / 5))
  const span = end - start

  let cursor = start
  const total = data.stages.reduce((n, st) => n + (st.weight || 0), 0) || 1
  const stages = data.stages.map((st) => {
    const from = cursor
    const to = from + Math.round((span * (st.weight || 0)) / total)
    cursor = to
    const milestones = st.milestones.map((m) => ({ ...m, ...measure(m, ctx) }))
    const share = milestones.length ? milestones.reduce((n, m) => n + m.share, 0) / milestones.length : 0
    const done = milestones.length > 0 && milestones.every((m) => m.done)
    return { ...st, from, to, milestones, share, done, doneCount: milestones.filter((m) => m.done).length }
  })
  // the current stage is the first one that is not finished
  const ci = stages.findIndex((st) => !st.done)
  const current = ci < 0 ? stages.length - 1 : ci
  stages.forEach((st, i) => {
    st.state = st.done ? 'done' : i === current ? 'current' : i < current ? 'done' : 'ahead'
    // behind when the stage's planned end has passed and it is not finished
    st.late = !st.done && now > st.to
  })
  const overall = stages.reduce((n, st) => n + st.share * (st.weight || 0), 0) / total
  const elapsed = clamp((now - start) / span, 0, 1)
  const status = !dl ? 'open' : overall + 0.08 >= elapsed ? 'on-track' : 'behind'

  // what to do next: unfinished milestones of the current stage, the least complete first being last
  const next = stages[current].milestones.filter((m) => !m.done).sort((a, b) => b.share - a.share).slice(0, 3)

  // weekly checkpoints: this week and the three after it
  const weekStart = startOfDay(now) - ((new Date(now).getDay() + 6) % 7) * DAY // Monday
  let left = plan.remaining
  const weeks = []
  for (let w = 0; w < 4; w++) {
    const from = weekStart + w * 7 * DAY
    const to = from + 7 * DAY
    let due = 0
    for (const [k, c] of Object.entries(s.words)) if (index.byKey[k] && c.due >= (w === 0 ? 0 : from) && c.due < to) due++
    const target = Math.min(left, plan.newPerDay * 7)
    left -= target
    let doneFam = 0
    let answers = 0
    if (w === 0) for (let t = from; t < to && t <= now; t += DAY) { const d = s.log[dayKey(t)]; if (d) { doneFam += d.newFam || 0; answers += (d.reviews || 0) + (d.ex || 0) } }
    const stage = stages.find((st) => from < st.to) || stages[stages.length - 1]
    weeks.push({ from, to, newFamilies: target, reviewsDue: due, stage: stage.title, stageId: stage.id, ending: stages.filter((st) => st.to >= from && st.to < to).map((st) => st.title), doneFam, answers, current: w === 0 })
  }
  return { stages, current, overall, start, end, hasDeadline: !!dl, deadline: dl, plan, pathway, next, weeks, status, started, total: fams.length, note: data.note }
}
