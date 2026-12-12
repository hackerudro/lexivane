// Overview, Live activity and Learning analytics.
// Every number comes from one of the admin_* database functions or from the local
// vocabulary index. A figure the server cannot measure arrives as null and is shown as
// "Not measured" with the reason; it is never turned into 0.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../lib/store.jsx'
import { cap } from '../../lib/util.js'
import { Icon, Seg, Empty, useUI } from '../../components/ui.jsx'
import { BarChart, ChartCard } from '../../components/charts.jsx'
import { Trend, HBars } from './charts.jsx'
import { useAdmin, db, REPORT_STATUS, PATCH_STATUS, plain, when, isObj, useRpc, Frame, Loading, Failure, Pager, Section, Figures, AdminOnly, SortTh, useSorted, useOnline, fmtInt, fmtShare, dayLabel } from './shared.jsx'
import { providerName } from '../../lib/cloud.jsx'

const n = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))
const share = (v, digits = 0) => (n(v) === null ? null : fmtShare(v, digits))
const arr = (v) => (Array.isArray(v) ? v : [])

// ---------- Overview ----------
function CountTable({ title, counts, order }) {
  const c = isObj(counts) ? counts : {}
  const keys = [...order.filter((k) => k in c), ...Object.keys(c).filter((k) => !order.includes(k))]
  const total = keys.reduce((a, k) => a + (Number(c[k]) || 0), 0)
  return (
    <div className="stack-s">
      <h3>{title}</h3>
      <div className="card pad0 table-wrap">
        <table>
          <thead><tr><th>Status</th><th className="n">Count</th></tr></thead>
          <tbody>
            {keys.map((k) => <tr key={k}><th scope="row">{cap(plain(k))}</th><td className="n">{fmtInt(Number(c[k]) || 0)}</td></tr>)}
            <tr><th scope="row">Total</th><td className="n"><strong>{fmtInt(total)}</strong></td></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

function LibraryFigures() {
  const { lib } = useAdmin()
  const counts = useMemo(() => {
    let unreviewedFamilies = 0
    let unreviewedEntries = 0
    for (const f of lib.families) {
      if (f.review && f.review.status === 'editor-reviewed') continue
      unreviewedFamilies += 1
    }
    for (const w of lib.words) { const f = lib.famById[w.famId]; if (!f || !f.review || f.review.status !== 'editor-reviewed') unreviewedEntries += 1 }
    return { families: lib.families.length, entries: lib.words.length, unreviewedFamilies, unreviewedEntries }
  }, [lib])
  return (
    <Figures items={[
      { label: 'Word families', value: counts.families, sub: 'In this build’s library' },
      { label: 'Entries', value: counts.entries, sub: 'Words, each with its part of speech' },
      { label: 'Entries not yet editor-reviewed', value: counts.unreviewedEntries, tone: counts.unreviewedEntries ? 'warn' : 'good', sub: `${fmtInt(counts.unreviewedFamilies)} of ${fmtInt(counts.families)} families have no editor’s sign-off` },
    ]} min={200} />
  )
}

const NO_PRESENCE = 'No presence report has been recorded for this period yet.'
const NO_LEARNING = 'No account has synced learning data yet, or every account has opted out.'

export function OverviewSection() {
  const { client, isAdmin } = useAdmin()
  const ov = useRpc(() => db.overview(client), [client], { enabled: isAdmin })
  const st = useRpc(() => db.stats(client), [client], { enabled: isAdmin })

  if (!isAdmin) {
    return (
      <div className="stack-l">
        <Section title="Content" sub="Counted in this browser from the vocabulary files of this build and their review records.">
          <LibraryFigures />
        </Section>
        <AdminOnly what="Account, activity, onboarding and learning figures" />
      </div>
    )
  }
  return (
    <div className="stack-l">
      <Frame state={ov} what="The overview" rows={8}>{(d) => {
        const now = isObj(d.active_now) ? d.active_now : {}
        const L = isObj(d.learning) ? d.learning : {}
        const windowMin = n(now.window_seconds) === null ? null : Math.round(now.window_seconds / 60)
        const exAcc = n(L.exercises) && n(L.exercises_ok) !== null ? L.exercises_ok / L.exercises : null
        return (
          <>
            <div className="row between">
              <p className="small muted grow">
                Figures generated {d.generated_at ? when(d.generated_at) : 'at an unknown time'}.
                {d.measured_since ? ` Activity has been measured since ${dayLabelLong(d.measured_since)} (UTC); nothing before that exists.` : ' The server did not say since when activity has been measured.'}
              </p>
              <button className="btn sm" onClick={ov.reload} disabled={ov.loading}><Icon name="review" size={14} />{ov.loading ? 'Refreshing…' : 'Refresh'}</button>
            </div>

            <Section title="Accounts" sub="People who signed in with Google or Microsoft. Guests have no account and are not in these numbers.">
              <Figures items={[
                { label: 'Accounts', value: n(d.users_total) },
                { label: 'New today', value: n(d.users_new_today) },
                { label: 'New in 7 days', value: n(d.users_new_7d) },
                { label: 'New in 30 days', value: n(d.users_new_30d) },
                { label: 'Suspended', value: n(d.users_suspended), tone: n(d.users_suspended) ? 'warn' : undefined },
              ]} />
            </Section>

            <Section title="Activity" sub={`From the presence signal an open workspace sends about once a minute. Learners who switched statistics off are not counted. Guests are counted as sessions, never as people: one person with two tabs or two devices is two sessions.`}>
              <Figures items={[
                { label: 'Active sessions now', value: n(now.sessions), sub: windowMin === null ? undefined : `Reported in the last ${windowMin} min`, why: NO_PRESENCE },
                { label: 'Signed-in users now', value: n(now.users), why: NO_PRESENCE },
                { label: 'Guest sessions now', value: n(now.guest_sessions), sub: 'Sessions, not people', why: NO_PRESENCE },
                { label: 'Active accounts today', value: n(d.dau), sub: 'DAU', why: NO_PRESENCE },
                { label: 'Active accounts, 7 days', value: n(d.wau), sub: 'WAU', why: NO_PRESENCE },
                { label: 'Active accounts, 30 days', value: n(d.mau), sub: 'MAU', why: NO_PRESENCE },
                { label: 'Guest sessions today', value: n(d.guest_sessions_today), sub: 'Sessions, not people', why: NO_PRESENCE },
                { label: 'Returning accounts, 7 days', value: n(d.returning_users_7d), sub: 'Active on two or more days', why: 'No presence report has been recorded yet.' },
              ]} />
            </Section>

            <Section title="Onboarding" sub="Accounts whose profile carries a set-up date. The workspace writes the date when a learner finishes the set-up, and also when they skip it.">
              <Figures items={[
                { label: 'Set-up finished or skipped', value: n(d.onboarding_completed), why: 'The server sent no figure.' },
                { label: 'Set-up rate', value: share(d.onboarding_rate), sub: 'Of all accounts', why: 'There are no accounts to take a share of.' },
              ]} min={200} />
            </Section>

            <Section title="Learning" sub="Totals the server computes from each account’s synced progress when it is saved. Guests and accounts that opted out are not included, so these are lower bounds for the whole site.">
              <Figures items={[
                { label: 'Accounts counted', value: n(L.accounts_counted), why: NO_LEARNING },
                { label: 'Study sessions', value: n(L.sessions), why: NO_LEARNING },
                { label: 'Active minutes', value: n(L.minutes), why: NO_LEARNING },
                { label: 'Average session', value: n(L.avg_session_minutes) === null ? null : `${Number(L.avg_session_minutes).toFixed(1)} min`, why: 'No study session has been recorded yet.' },
                { label: 'Exercise answers', value: n(L.exercises), sub: exAcc === null ? undefined : `${fmtShare(exAcc)} correct`, why: NO_LEARNING },
                { label: 'Exercises correct', value: n(L.exercises_ok), why: NO_LEARNING },
                { label: 'Review answers', value: n(L.reviews), why: NO_LEARNING },
                { label: 'Reviews correct', value: n(L.reviews_ok), why: NO_LEARNING },
                { label: 'Recall accuracy', value: share(d.learning && d.learning.recall_accuracy, 1), sub: 'Correct reviews of all reviews', why: 'No review answer has been recorded yet.' },
              ]} />
            </Section>

            <Section title="Content" sub="Open work for the editors, and the size of the library in this build.">
              <Figures items={[
                { label: 'New error reports', value: n(d.reports_new), tone: n(d.reports_new) ? 'accent-text' : undefined, sub: 'Waiting in User feedback' },
                { label: 'Patches in review', value: n(d.patches_in_review), tone: n(d.patches_in_review) ? 'accent-text' : undefined, sub: 'Waiting in Content review' },
              ]} min={200} />
              <LibraryFigures />
            </Section>
          </>
        )
      }}</Frame>

      <Section title="Reports, patches and messages by status" sub="Counts from the database. “Active” in the older figures below means the account saved its progress in that period.">
        {st.loading && !st.data ? <Loading rows={4} /> : st.error && !st.data ? <Failure what="The status counts" error={st.error} retry={st.reload} /> : isObj(st.data) ? (
          <>
            <Figures items={[
              { label: 'Accounts that synced, 7 days', value: n(st.data.active_7d) },
              { label: 'Accounts that synced, 30 days', value: n(st.data.active_30d) },
            ]} min={200} />
            <div className="grid g3">
              <CountTable title="Error reports" counts={st.data.reports} order={REPORT_STATUS} />
              <CountTable title="Content patches" counts={st.data.patches} order={PATCH_STATUS} />
              <CountTable title="Contact messages" counts={st.data.contact_messages} order={['new', 'read', 'archived']} />
            </div>
          </>
        ) : <Failure what="The status counts" error="The server sent an empty answer." retry={st.reload} />}
      </Section>
      <p className="small muted">There is no page-view tracking, no advertising tracker and no cross-site tracking in Lexivane, so there are no visitor or page numbers here. Internet addresses are not stored in readable form.</p>
    </div>
  )
}

// ---------- Live activity ----------
const LIVE_MIN_GAP = 30000 // never ask more often than this, whatever the server's interval is

function useLive(client, enabled) {
  const [state, setState] = useState({ data: null, loading: enabled, error: '', at: 0 })
  const ref = useRef({ last: 0, timer: null, period: LIVE_MIN_GAP, busy: false })
  const kick = useRef(() => {})
  useEffect(() => {
    if (!enabled) return undefined
    let gone = false
    const st = ref.current
    const plan = (ms) => { clearTimeout(st.timer); st.timer = null; if (gone) return; st.timer = setTimeout(load, ms) }
    async function load() {
      st.timer = null
      if (gone || st.busy) return
      if (document.visibilityState !== 'visible') return // asked again when the tab is shown
      const wait = st.last + LIVE_MIN_GAP - Date.now()
      if (wait > 0) { plan(wait); return }
      st.last = Date.now()
      st.busy = true
      setState((s) => ({ ...s, loading: true }))
      try {
        const data = await db.live(client)
        if (gone) return
        const secs = Number(isObj(data) ? data.interval_seconds : 0)
        st.period = Math.max(LIVE_MIN_GAP, Number.isFinite(secs) && secs > 0 ? secs * 1000 : LIVE_MIN_GAP)
        setState((s) => ({ ...s, data: isObj(data) ? data : null, loading: false, error: isObj(data) ? '' : 'The server sent an empty answer.', at: Date.now() }))
      } catch (e) {
        if (gone) return
        setState((s) => ({ ...s, loading: false, error: e.message || 'Unknown error.' }))
      } finally {
        st.busy = false
      }
      plan(st.period)
    }
    kick.current = () => { if (!st.busy) { clearTimeout(st.timer); load() } }
    const onVisibility = () => { if (document.visibilityState === 'visible') kick.current(); else { clearTimeout(st.timer); st.timer = null } }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onVisibility)
    load()
    return () => { gone = true; clearTimeout(st.timer); st.timer = null; document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('online', onVisibility) }
  }, [client, enabled])
  return { ...state, period: ref.current.period, retry: () => kick.current() }
}

const clock = (t) => { try { return new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) } catch (e) { return '' } }
const clockS = (t) => { try { return new Date(t).toLocaleTimeString() } catch (e) { return '' } }

export function LiveSection() {
  const { client, isAdmin } = useAdmin()
  const live = useLive(client, isAdmin)
  const online = useOnline()
  if (!isAdmin) return <AdminOnly what="Live activity" />
  const d = live.data
  const minutes = arr(d && d.by_minute)
  const windowS = d ? n(d.window_seconds) : null
  const intervalS = d ? n(d.interval_seconds) : null
  return (
    <div className="stack-l">
      <div className="row between">
        <p className="small muted grow">
          Who has the workspace open right now, from the presence signal. This page asks the server every {Math.round(live.period / 1000)} seconds, and only while this tab is visible.
          {live.at ? ` Last answer at ${clockS(live.at)}.` : ''}{live.loading && live.at ? ' Updating…' : ''}
        </p>
      </div>
      {!online ? <div className="note warn" role="status">You are offline. The figures below are the last ones that loaded; they update when the connection returns.</div> : null}
      {live.error && online ? (
        <div className="note bad row between" role="alert">
          <span className="grow">Live activity could not be loaded. {live.error}{d ? ' The figures below are the last ones that loaded.' : ''}</span>
          <button className="btn sm" onClick={live.retry}>Try again</button>
        </div>
      ) : null}
      {!d ? (live.loading ? <Loading rows={6} /> : !live.error && online ? <Empty title="Nothing loaded yet">Live figures appear here as soon as the server answers.</Empty> : null) : (
        <>
          <Figures items={[
            { label: 'Active sessions', value: n(d.sessions), sub: 'Signed-in and guest together', why: NO_PRESENCE },
            { label: 'Signed-in users', value: n(d.users), sub: 'Different accounts', why: NO_PRESENCE },
            { label: 'Guest sessions', value: n(d.guest_sessions), sub: 'Sessions, not people', why: NO_PRESENCE },
            { label: 'Active window', value: windowS === null ? null : `${fmtInt(windowS)} s`, sub: 'A session is active if it reported within this time', why: 'The server did not send the window.' },
            { label: 'Heartbeat interval', value: intervalS === null ? null : `${fmtInt(intervalS)} s`, sub: 'How often an open workspace reports', why: 'The server did not send the interval.' },
          ]} min={170} />
          <ChartCard title="Sessions seen per minute, last 30 minutes" sub="Sessions that were active in each minute: started by then, and not yet ended or silent for longer than the active window. Signed-in and guest sessions together; sessions, not people."
            columns={['Minute', 'Sessions']} rows={minutes.map((m) => [clock(m.minute), fmtInt(Number(m.sessions) || 0)])}>
            {minutes.length ? (
              <BarChart data={minutes.map((m) => ({ label: clock(m.minute), value: Number(m.sessions) || 0 }))} labelEvery={5} height={170} />
            ) : <p className="small muted">The server sent no per-minute figures.</p>}
          </ChartCard>
          <p className="small muted">A session is a browser tab with the workspace open and in use. Guests have a random session id that lasts until the tab is closed; it says nothing about who they are, and no address or browser details are stored with it. Learners who switched off usage statistics are not here at all. Both values above are changed in System settings.</p>
        </>
      )}
    </div>
  )
}

// ---------- Learning analytics ----------
const OBJECTIVE_NAME = {
  'ielts-academic': 'IELTS Academic', 'ielts-general': 'IELTS General Training', toefl: 'TOEFL', everyday: 'Everyday English', speaking: 'Speaking',
  professional: 'Professional English', 'academic-writing': 'Academic writing', business: 'Business English', vocabulary: 'Vocabulary building',
  'study-abroad': 'Study abroad', interviews: 'Interviews', general: 'General English',
}
const PROFICIENCY_ORDER = ['beginner', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'unsure']
const PROFICIENCY_NAME = { beginner: 'Beginner', unsure: 'Not sure' }
const byValue = (a, b) => b.value - a.value

function RetentionTable({ rows }) {
  if (!rows.length) return <p className="small muted">No weekly cohort exists yet. The first appears a week after the first account is created.</p>
  const cell = (v) => {
    if (v === null || v === undefined) return <td className="n faint" title="This week has not passed yet, or it fell before activity was first recorded">no figure</td>
    const s = Math.max(0, Math.min(1, Number(v) || 0))
    // The tint repeats the number for a quick scan; the number itself is always written.
    return <td className="n" style={{ background: `color-mix(in srgb, var(--series-1) ${Math.round(s * 32)}%, transparent)` }}>{fmtShare(s)}</td>
  }
  return (
    <div className="table-wrap">
      <table>
        <thead><tr><th>Week the accounts were created</th><th className="n">Accounts</th><th className="n">Week 1</th><th className="n">Week 2</th><th className="n">Week 3</th><th className="n">Week 4</th></tr></thead>
        <tbody>
          {rows.map((r) => <tr key={r.cohort_week}><th scope="row">{dayLabel(r.cohort_week)}</th><td className="n">{fmtInt(r.size)}</td>{cell(r.w1)}{cell(r.w2)}{cell(r.w3)}{cell(r.w4)}</tr>)}
        </tbody>
      </table>
    </div>
  )
}

function WordTable({ title, sub, rows, columns, initial, onOpen, empty }) {
  const t = useSorted(rows, initial, 'desc', 10)
  return (
    <div className="card pad0">
      <div className="sec-head"><div><h2>{title}</h2>{sub ? <p className="small muted" style={{ marginTop: 2 }}>{sub}</p> : null}</div><span className="small muted mono">{fmtInt(t.total)}</span></div>
      {t.total ? (
        <>
          <div className="table-wrap">
            <table>
              <thead><tr>{columns.map((c) => (c.sort === false ? <th key={c.id}>{c.name}</th> : <SortTh key={c.id} id={c.id} sort={t.sort} dir={t.dir} onSort={t.onSort} numeric={c.numeric}>{c.name}</SortTh>))}</tr></thead>
              <tbody>
                {t.rows.map((r, i) => (
                  <tr key={`${r[columns[0].id]}-${i}`}>
                    {columns.map((c, j) => (j === 0
                      ? <th scope="row" key={c.id}>{onOpen && onOpen(r) ? <button className="member-word" onClick={onOpen(r)}>{c.show ? c.show(r) : r[c.id]}</button> : (c.show ? c.show(r) : r[c.id])}</th>
                      : <td key={c.id} className={c.numeric ? 'n' : ''}>{c.show ? c.show(r) : fmtInt(r[c.id])}</td>))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {t.total > 10 ? <div style={{ padding: '8px 12px', borderTop: '1px solid var(--line)' }}><Pager list={t} /></div> : null}
        </>
      ) : <p className="small muted" style={{ padding: 16 }}>{empty}</p>}
    </div>
  )
}

// A calendar day such as "2026-11-20", shown without inventing a time of day.
function dayLabelLong(d) {
  const day = String(d || '').slice(0, 10)
  try { return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) } catch (e) { return day }
}

function WordStats() {
  const { client, lib } = useAdmin()
  const { index } = useStore()
  const ui = useUI()
  // The most expensive question this workspace asks (the server reads whole saved states),
  // so it is asked only when an administrator presses the button, never on opening the page.
  const [asked, setAsked] = useState(false)
  const state = useRpc(() => db.wordStats(client, 50), [client], { enabled: asked })
  const wordName = (r) => { const [w, pos] = String(r.key || '').split('|'); return <>{w} <span className="faint small" style={{ fontWeight: 400 }}>{pos || ''}</span></> }
  const openWord = (r) => (index.byKey[r.key] ? () => ui.openWord(r.key) : null)
  const famName = (r) => { const f = lib.famById[r.family_id]; return f ? f.base : r.family_id }
  const openFam = (r) => (index.famById[r.family_id] ? () => ui.go('family', r.family_id) : null)
  const acc = (r) => (r.accuracy === null || r.accuracy === undefined ? <span className="faint">not measured</span> : fmtShare(r.accuracy))
  return (
    <Section title="Words and families" sub="Which entries learners spend their answers on, and which they get wrong most.">
      {!asked ? (
        <div className="card stack-s">
          <p className="small muted">These lists are computed when you ask for them. The server reads up to 500 saved learning states, which can take several seconds and can be cut off by the server’s time limit when the states are large.</p>
          <div className="row"><button className="btn" onClick={() => setAsked(true)}>Load word statistics</button></div>
        </div>
      ) : null}
      {asked ? <Frame state={state} what="The word statistics" rows={6}>{(d) => (
        <>
          <div className="note">
            Computed from at most 500 recent accounts that have not opted out{n(d.accounts_counted) !== null ? `: ${fmtInt(d.accounts_counted)} account${d.accounts_counted === 1 ? '' : 's'} this time` : ''}.
            {d.capped ? ' The limit of 500 was reached, so older accounts are left out.' : ''} Guests are not included. Words a learner added themselves can appear in the first two lists. Small numbers of learners say little: read the “Learners” column before the others.
            {d.generated_at ? ` Generated ${when(d.generated_at)}.` : ''}
          </div>
          <div className="grid g2" style={{ alignItems: 'start' }}>
            <WordTable title="Most studied words" rows={arr(d.most_studied)} initial="answers" onOpen={openWord} empty="No answers have been synced yet."
              columns={[{ id: 'key', name: 'Word', show: wordName }, { id: 'learners', name: 'Learners', numeric: true }, { id: 'answers', name: 'Answers', numeric: true }]} />
            <WordTable title="Most missed words" rows={arr(d.most_missed)} initial="bad" onOpen={openWord} empty="No wrong answers have been synced yet."
              columns={[{ id: 'key', name: 'Word', show: wordName }, { id: 'learners', name: 'Learners', numeric: true }, { id: 'bad', name: 'Wrong', numeric: true }, { id: 'ok', name: 'Right', numeric: true }, { id: 'accuracy', name: 'Accuracy', numeric: true, show: acc }]} />
          </div>
          <WordTable title="Hardest families (estimate)" sub="An estimate. A saved state does not say which family a word belongs to, so the server matches a word to the family that was started at the same moment, and leaves out words it cannot place and families with fewer than five answers." rows={arr(d.hardest_families)} initial="accuracy" onOpen={openFam} empty="No family has enough synced answers yet."
            columns={[{ id: 'family_id', name: 'Family', show: famName }, { id: 'learners', name: 'Learners', numeric: true }, { id: 'accuracy', name: 'Accuracy', numeric: true, show: acc }]} />
        </>
      )}</Frame> : null}
    </Section>
  )
}

export function AnalyticsSection() {
  const { client, isAdmin } = useAdmin()
  const [days, setDays] = useState(30)
  const state = useRpc(() => db.analytics(client, days), [client, days], { enabled: isAdmin })
  if (!isAdmin) return <AdminOnly what="Learning analytics" />
  return (
    <div className="stack-l">
      <div className="row between">
        <p className="small muted grow">Totals over accounts, never one person’s data. Accounts that switched statistics off are left out of the activity and learning figures. Days and hours are in UTC.</p>
        <div className="row">
          <Seg label="Period" value={String(days)} onChange={(v) => setDays(Number(v))} options={[{ id: '30', name: '30 days' }, { id: '90', name: '90 days' }, { id: '365', name: '365 days' }]} />
          <button className="btn sm" onClick={state.reload} disabled={state.loading}><Icon name="review" size={14} />{state.loading ? 'Loading…' : 'Refresh'}</button>
        </div>
      </div>
      <Frame state={state} what="The analytics" rows={10}>{(d) => {
        const growth = arr(d.growth)
        const active = arr(d.active)
        const hourly = arr(d.hourly)
        const funnel = isObj(d.funnel) ? d.funnel : {}
        const corr = arr(d.corrections)
        const reg = Number(funnel.registered) || 0
        // null = the day lies before activity was first measured; it is shown as a gap, never as zero
        const measured = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))
        const cell = (v) => (measured(v) === null ? 'Not measured' : fmtInt(v))
        const gaps = active.some((a) => measured(a.users) === null)
        const hasFunnel = ['registered', 'onboarded', 'first_session', 'active_7d'].some((k) => n(funnel[k]) !== null)
        const objectives = arr(d.objectives).map((o) => ({ label: OBJECTIVE_NAME[o.id] || plain(o.id), value: Number(o.users) || 0 })).sort(byValue)
        const bands = arr(d.bands).map((b) => ({ label: `Band ${Number(b.band).toFixed(1)}`, value: Number(b.users) || 0, band: Number(b.band) })).sort((a, b) => a.band - b.band)
        const prof = arr(d.proficiency).map((p) => ({ label: PROFICIENCY_NAME[p.id] || p.id, value: Number(p.users) || 0, id: p.id })).sort((a, b) => PROFICIENCY_ORDER.indexOf(a.id) - PROFICIENCY_ORDER.indexOf(b.id))
        const providers = arr(d.providers).map((p) => ({ label: providerName(p.id) || 'Unknown', value: Number(p.users) || 0 })).sort(byValue)
        return (
          <>
            <p className="tiny faint">{n(d.days) !== null ? `${d.days} days. ` : ''}{d.generated_at ? `Generated ${when(d.generated_at)}.` : ''}</p>
            <div className="grid g2" style={{ alignItems: 'start' }}>
              <ChartCard title="Accounts, total" sub="All accounts that exist at the end of each day." columns={['Day (UTC)', 'New', 'Total']} rows={growth.map((g) => [g.day, fmtInt(g.new_users), fmtInt(g.total_users)])}>
                <Trend labels={growth.map((g) => dayLabel(g.day))} series={[{ name: 'Accounts', values: growth.map((g) => Number(g.total_users) || 0) }]} />
              </ChartCard>
              <ChartCard title="New accounts per day" sub="First sign-ins with Google or Microsoft." columns={['Day (UTC)', 'New accounts']} rows={growth.map((g) => [g.day, fmtInt(g.new_users)])}>
                <Trend labels={growth.map((g) => dayLabel(g.day))} series={[{ name: 'New accounts', values: growth.map((g) => Number(g.new_users) || 0) }]} />
              </ChartCard>
              <ChartCard title="Daily active accounts" sub={`Accounts with at least one presence report on that day.${gaps ? ' Days before activity was first recorded are left empty.' : ''}`} columns={['Day (UTC)', 'Accounts']} rows={active.map((a) => [a.day, cell(a.users)])}>
                <Trend labels={active.map((a) => dayLabel(a.day))} series={[{ name: 'Active accounts', values: active.map((a) => measured(a.users)) }]} />
              </ChartCard>
              <ChartCard title="Guest sessions per day" sub={`Sessions, not people. One guest with two tabs is two sessions.${gaps ? ' Days before activity was first recorded are left empty.' : ''}`} columns={['Day (UTC)', 'Guest sessions']} rows={active.map((a) => [a.day, cell(a.guest_sessions)])}>
                <Trend labels={active.map((a) => dayLabel(a.day))} series={[{ name: 'Guest sessions', values: active.map((a) => measured(a.guest_sessions)) }]} />
              </ChartCard>
            </div>

            <ChartCard title="Sessions by hour of the day (UTC)" sub={`Summed over the ${n(d.days) !== null ? d.days : days} days. Hours are UTC, not the learners’ local time.`} columns={['Hour (UTC)', 'Sessions']} rows={hourly.map((h) => [`${String(h.hour).padStart(2, '0')}:00`, cell(h.sessions)])}>
              {!hourly.length || hourly.every((h) => measured(h.sessions) === null) ? <p className="small muted">Not measured yet: no presence report has been recorded.</p>
                : <BarChart data={hourly.map((h) => ({ label: String(h.hour).padStart(2, '0'), value: measured(h.sessions) || 0, tip: `${String(h.hour).padStart(2, '0')}:00 UTC: ${cell(h.sessions)}${measured(h.sessions) === null ? '' : ' sessions'}` }))} labelEvery={3} height={170} />}
            </ChartCard>

            <div className="grid g2" style={{ alignItems: 'start' }}>
              <ChartCard title="Objectives" sub="What learners said they are learning for. One account can choose several." columns={['Objective', 'Accounts']} rows={objectives.map((o) => [o.label, fmtInt(o.value)])}>
                <HBars rows={objectives} labelWidth={170} empty="No account has chosen an objective yet." />
              </ChartCard>
              <ChartCard title="Target bands" sub="The band learners plan for in Lexivane’s own pathways. Not an exam result and not a prediction." columns={['Target', 'Accounts']} rows={bands.map((b) => [b.label, fmtInt(b.value)])}>
                <HBars rows={bands} labelWidth={90} empty="No account has chosen a target band yet." />
              </ChartCard>
              <ChartCard title="Starting level" sub="The level learners chose for themselves in the set-up. A self-estimate, not a test result." columns={['Level', 'Accounts']} rows={prof.map((p) => [p.label, fmtInt(p.value)])}>
                <HBars rows={prof} labelWidth={90} empty="No account has chosen a level yet." />
              </ChartCard>
              <ChartCard title="Sign-in providers" sub="How accounts signed in." columns={['Provider', 'Accounts']} rows={providers.map((p) => [p.label, fmtInt(p.value)])}>
                <HBars rows={providers} labelWidth={90} empty="No accounts yet." />
              </ChartCard>
            </div>

            <ChartCard title="Onboarding funnel" sub="How far accounts got, counted over every account and not only those created in the period. Each row is a share of the registered accounts. Recorded activity means a presence report on any day, or a synced study session."
              columns={['Step', 'Accounts', 'Share of registered']} rows={[['Registered', funnel.registered], ['Set-up finished or skipped', funnel.onboarded], ['Had any recorded activity', funnel.first_session], ['Active in the last 7 days', funnel.active_7d]].map(([k, v]) => [k, n(v) === null ? 'Not measured' : fmtInt(v), n(v) === null || !reg ? '' : fmtShare(v / reg)])}>
              {hasFunnel ? (
                <HBars labelWidth={190} of={reg || undefined} rows={[
                  { label: 'Registered', value: funnel.registered }, { label: 'Set-up finished or skipped', value: funnel.onboarded },
                  { label: 'Had any recorded activity', value: funnel.first_session }, { label: 'Active in the last 7 days', value: funnel.active_7d },
                ].filter((r) => n(r.value) !== null)} />
              ) : <p className="small muted">Not measured: the server sent no funnel figures.</p>}
            </ChartCard>

            <div className="card">
              <div className="card-head"><div><h3>Weekly retention</h3><p className="small muted">Of the accounts created in a week, the share that was active again one, two, three and four weeks later. “No figure” means that week has not passed yet, or it fell before activity was first recorded.</p></div></div>
              <RetentionTable rows={arr(d.retention)} />
            </div>

            <ChartCard title="Correction submissions per week" sub="Error reports received from learners, and content patches created by editors." columns={['Week of', 'Reports', 'Patches']} rows={corr.map((c) => [c.week, fmtInt(c.reports), fmtInt(c.patches)])}>
              {corr.length ? <Trend labels={corr.map((c) => dayLabel(c.week))} series={[{ name: 'Reports', values: corr.map((c) => Number(c.reports) || 0) }, { name: 'Patches', values: corr.map((c) => Number(c.patches) || 0) }]} /> : <p className="small muted">No reports or patches in this period.</p>}
            </ChartCard>
          </>
        )
      }}</Frame>
      <WordStats />
    </div>
  )
}
