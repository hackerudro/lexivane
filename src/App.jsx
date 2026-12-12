import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from './lib/store.jsx'
import { useCloud } from './lib/cloud.jsx'
import { computeStats } from './lib/stats.js'
import { t, translationFor, setLocale, onLocaleChange } from './i18n/index.js'
import { Icon, Logo, Wordmark, UICtx, Modal, Switch, Skeleton, useKey, useNow } from './components/ui.jsx'
import { WordModal } from './components/Word.jsx'
import { WordForm } from './components/WordForm.jsx'
import { ReportDialog } from './components/Report.jsx'
import { SITE_HOME } from './lib/config.js'
import { dayKey } from './lib/util.js'
import Onboarding from './pages/Onboarding.jsx'
import Overview from './pages/Overview.jsx'
import Today from './pages/Today.jsx'
import { Families, FamilyPage } from './pages/Families.jsx'
import Explorer from './pages/Explorer.jsx'
import Flashcards from './pages/Flashcards.jsx'
import Revision from './pages/Revision.jsx'

// Less-used screens load on demand.
const Affixes = lazy(() => import('./pages/Affixes.jsx'))
const Ielts = lazy(() => import('./pages/Ielts.jsx'))
const Pathways = lazy(() => import('./pages/Pathways.jsx'))
const SentenceLab = lazy(() => import('./pages/SentenceLab.jsx'))
const ReadingLab = lazy(() => import('./pages/ReadingLab.jsx'))
const Tests = lazy(() => import('./pages/Tests.jsx').then((m) => ({ default: m.Tests })))
const Assessment = lazy(() => import('./pages/Tests.jsx').then((m) => ({ default: m.Assessment })))
const Notebook = lazy(() => import('./pages/Notebook.jsx'))
const Bookmarks = lazy(() => import('./pages/Bookmarks.jsx'))
const Analytics = lazy(() => import('./pages/Analytics.jsx'))
const Settings = lazy(() => import('./pages/Settings.jsx'))
const Account = lazy(() => import('./pages/Account.jsx'))
const Admin = lazy(() => import('./pages/Admin.jsx'))
const Roadmap = lazy(() => import('./pages/Roadmap.jsx'))
const Speaking = lazy(() => import('./pages/Speaking.jsx'))
const Language = lazy(() => import('./pages/Language.jsx'))
const Support = lazy(() => import('./pages/Support.jsx'))
const Practice = lazy(() => import('./pages/Practice.jsx'))

// The sidebar has eight destinations. One that holds several pages shows them as a row
// of tabs at the top of the page, so nothing is more than two clicks away and the menu
// stays short. label: the string key of the sidebar name when it differs from the first page.
const SECTIONS = [
  { id: 'overview', icon: 'home' },
  { id: 'today', icon: 'today' },
  { id: 'review', icon: 'review', pages: ['review', 'flashcards'] },
  { id: 'practice', icon: 'pen', pages: ['practice', 'sentences', 'builder', 'reading', 'speaking', 'language', 'tests'] },
  { id: 'library', icon: 'families', label: 'nav.library', pages: ['families', 'explorer', 'pathways'] },
  { id: 'roadmap', icon: 'flag' },
  { id: 'mywords', icon: 'bookmark', label: 'nav.mywords', pages: ['bookmarks', 'dictionary'] },
  { id: 'analytics', icon: 'analytics' },
]
const sectionOf = (page) => SECTIONS.find((x) => (x.pages ? x.pages.includes(page) : x.id === page))
const landing = (sec) => (sec.pages ? sec.pages[0] : sec.id)
// "g" then a letter opens a page.
const KEYS = { overview: 'o', today: 't', roadmap: 'm', review: 'r', flashcards: 'c', practice: 'u', sentences: 's', builder: 'w', reading: 'l', speaking: 'k', language: 'x', tests: 'v', families: 'f', explorer: 'e', pathways: 'p', bookmarks: 'b', dictionary: 'd', analytics: 'a' }
const ITEMS = Object.entries(KEYS).map(([id, key]) => ({ id, key }))
const PARENT = { family: 'families', lesson: 'today', assessment: 'tests', ielts: 'pathways', account: 'prefs' }
// Addresses from the first version of the app keep working.
const ALIAS = { dashboard: 'overview', revision: 'review', affixes: 'builder', notebook: 'dictionary', settings: 'prefs' }

function parseHash() {
  const h = decodeURIComponent((window.location.hash || '').replace(/^#\/?/, ''))
  if (!h) return { name: 'overview', param: '' }
  const i = h.indexOf('-')
  let name = i < 0 ? h : h.slice(0, i)
  let param = i < 0 ? '' : h.slice(i + 1)
  if (name === 'notebook' && param === 'bookmarks') return { name: 'bookmarks', param: '' }
  name = ALIAS[name] || name
  return { name, param }
}

function Search({ onPick, inputRef }) {
  const { index, s } = useStore()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const [open, setOpen] = useState(false)
  const tr = s.settings.showBengali ? translationFor(s.settings.nativeLang) : null
  const results = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!term) return []
    const starts = []
    const has = []
    for (const w of index.words) {
      const forms = [w.word, ...w.forms, ...w.alt].map((x) => x.toLowerCase())
      if (forms.some((f) => f.startsWith(term))) starts.push(w)
      else if (forms.some((f) => f.includes(term)) || (w.bn && w.bn.includes(q.trim())) || (term.length > 3 && w.def.toLowerCase().includes(term))) has.push(w)
      if (starts.length >= 8) break
    }
    return [...starts, ...has].slice(0, 8)
  }, [q, index])
  useEffect(() => setSel(0), [q])
  const choose = (w) => { onPick(w.key); setQ(''); setOpen(false) }
  const show = open && q.trim()
  return (
    <div className="search" role="search">
      <Icon name="search" size={15} />
      <input ref={inputRef} id="global-search" type="search" placeholder={t('search.placeholder')} value={q} autoComplete="off"
        role="combobox" aria-expanded={!!show} aria-controls="search-results" aria-autocomplete="list" aria-label={t('search.label')}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setSel((x) => Math.min(results.length - 1, x + 1)) }
          if (e.key === 'ArrowUp') { e.preventDefault(); setSel((x) => Math.max(0, x - 1)) }
          if (e.key === 'Enter' && results[sel]) choose(results[sel])
          if (e.key === 'Escape') { setQ(''); e.target.blur() }
        }} />
      {!q ? <span className="search-hint" aria-hidden="true"><kbd>Ctrl</kbd> <kbd>K</kbd></span> : null}
      {show ? (
        <div className="search-pop" id="search-results" role="listbox">
          {results.length ? results.map((w, i) => (
            <button key={w.key} role="option" aria-selected={i === sel} className={`search-row${i === sel ? ' on' : ''}`} onMouseDown={(e) => { e.preventDefault(); choose(w) }}>
              <strong>{w.word}</strong><span className="pill">{w.pos}</span>
              <span className="muted small grow trunc">{w.def}{tr && w[tr.field] ? <span className="bn"> · {w[tr.field]}</span> : null}</span>
            </button>
          )) : <div className="search-row muted">{t('search.none', { q })}</div>}
        </div>
      ) : null}
    </div>
  )
}

function PageFallback() {
  return <div className="page" aria-busy="true"><Skeleton w={220} h={24} /><Skeleton h={120} /><Skeleton h={220} /></div>
}

export default function App() {
  const { s, index, act, storage, tick } = useStore()
  const cloud = useCloud()
  const [route, setRoute] = useState(parseHash)
  const [menu, setMenu] = useState(false)
  const [wordKeyOpen, setWordKeyOpen] = useState(null)
  const [edit, setEdit] = useState(null)
  const [report, setReport] = useState(null)
  const [toast, setToast] = useState('')
  const [confirm, setConfirm] = useState(null)
  const [help, setHelp] = useState(false)
  const searchRef = useRef(null)
  const gRef = useRef(0)
  const now = useNow(30000)
  const stats = useMemo(() => computeStats(s, index, now), [s, index, now, tick]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const on = () => setRoute(parseHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  // Real activity (a key press or a tap) counts study sessions and active minutes.
  useEffect(() => {
    const on = () => act.touch()
    window.addEventListener('keydown', on, { passive: true })
    window.addEventListener('pointerdown', on, { passive: true })
    return () => { window.removeEventListener('keydown', on); window.removeEventListener('pointerdown', on) }
  }, [act])

  // Corrections published by the editors since this build reach the learner as an overlay.
  useEffect(() => {
    const words = {}
    const families = {}
    for (const p of cloud.contentPatches || []) {
      if (p.word_key) { const v = cloud.patchFor(p.word_key); if (v) words[p.word_key] = v }
      else if (p.family_id) { const v = cloud.familyPatchFor(p.family_id); if (v) families[p.family_id] = v }
    }
    act.setPublished({ words, families })
  }, [cloud.contentPatches]) // eslint-disable-line react-hooks/exhaustive-deps

  // Interface language. Only languages with a finished catalogue can be chosen.
  const [, setLocaleTick] = useState(0)
  useEffect(() => onLocaleChange(() => setLocaleTick((n) => n + 1)), [])
  useEffect(() => { setLocale(s.settings.uiLocale || 'en') }, [s.settings.uiLocale])

  const themeSeen = useRef(false)
  useEffect(() => {
    const th = s.settings.theme
    const root = document.documentElement
    // After the first paint, a change of theme fades for a moment instead of snapping.
    if (themeSeen.current) { root.classList.add('theme-fade'); setTimeout(() => root.classList.remove('theme-fade'), 260) }
    themeSeen.current = true
    if (th === 'light' || th === 'dark') root.setAttribute('data-theme', th)
    else root.removeAttribute('data-theme')
  }, [s.settings.theme])

  const go = useCallback((name, param = '') => {
    if (name === 'notebook' && param === 'bookmarks') { name = 'bookmarks'; param = '' }
    name = ALIAS[name] || name
    const h = param ? `${name}-${param}` : name
    if (window.location.hash.replace(/^#/, '') === h) setRoute({ name, param })
    else window.location.hash = h
    setMenu(false)
    const el = document.querySelector('.content')
    if (el) el.scrollTop = 0
  }, [])

  const toastTimer = useRef(null)
  const ui = useMemo(() => ({
    go,
    route,
    openWord: (key) => setWordKeyOpen(key),
    closeWord: () => setWordKeyOpen(null),
    editWord: (key) => setEdit({ key }),
    newWord: (famId) => setEdit({ famId: famId || '' }),
    reportWord: (target) => setReport(target),
    toast: (msg) => { setToast(msg); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 3200) },
    confirm: (c) => setConfirm(c),
  }), [go, route])

  useKey((e, typing) => {
    if (typing || e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current && searchRef.current.focus() }
      return
    }
    if (e.key === '/') { e.preventDefault(); searchRef.current && searchRef.current.focus(); return }
    if (e.key === '?') { setHelp(true); return }
    if (e.key === '[') { act.setSetting({ sideMini: !s.settings.sideMini }); return }
    if (e.key === 'g') { gRef.current = Date.now(); return }
    if (Date.now() - gRef.current < 1200) {
      const hit = ITEMS.find((n) => n.key === e.key.toLowerCase())
      gRef.current = 0
      if (hit) { e.preventDefault(); go(hit.id) }
      else if (e.key === ',') go('prefs')
    }
  }, [go, s.settings.sideMini])

  // Reminder: after the chosen time, if nothing was studied today. In the app, and as a
  // browser notification when the learner allowed one. No email is ever sent.
  const rem = s.settings.reminders || {}
  const todayKey = dayKey(now)
  const todayLog = s.log[todayKey] || {}
  const studiedToday = (todayLog.reviews || 0) + (todayLog.newFam || 0) + (todayLog.ex || 0) > 0
  const [remH, remM] = String(rem.time || '19:00').split(':').map(Number)
  const remAt = new Date(now); remAt.setHours(remH || 0, remM || 0, 0, 0)
  const remindNow = s.settings.onboarded && !studiedToday && now >= remAt.getTime() && (stats.due.length > 0 || stats.plan.newLeft > 0)
  const remindText = stats.due.length ? `${stats.due.length} ${stats.due.length === 1 ? 'review is' : 'reviews are'} waiting, and you have not studied today.` : 'You have not studied today. Your next word family is ready.'
  const [dismissed, setDismissed] = useState('')
  useEffect(() => {
    if (!remindNow || !rem.browser || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    try {
      if (localStorage.getItem('lexivane-reminded') === todayKey) return
      localStorage.setItem('lexivane-reminded', todayKey)
      new Notification('Lexivane', { body: remindText, tag: 'lexivane-daily' }) // eslint-disable-line no-new
    } catch (e) { /* notifications unavailable */ }
  }, [remindNow, rem.browser, todayKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // First visit: choose how to come in, then a short set-up. It is asked once per learner:
  // anyone with progress, and anyone whose account already holds a finished set-up, goes
  // straight to the workspace.
  const hasProgress = Object.keys(s.families).length > 0 || Object.keys(s.words).length > 0
  const needsSetup = !s.settings.onboarded && !hasProgress && !s.settings.welcomed
  // Just signed in: wait for the account's copy before deciding, so a returning learner is never asked again.
  if (needsSetup && cloud.enabled && (!cloud.ready || (cloud.user && cloud.firstSync === 'pending'))) {
    return <div className="onb" aria-busy="true"><div className="onb-card" style={{ alignItems: 'center', textAlign: 'center' }}><Logo size={28} /><p className="muted" role="status">{cloud.user ? 'Loading your account…' : 'Starting…'}</p></div></div>
  }
  if (needsSetup) {
    return (
      <UICtx.Provider value={ui}>
        <Onboarding />
        {toast ? <div className="toast" role="status">{toast}</div> : null}
      </UICtx.Provider>
    )
  }

  const dark = s.settings.theme === 'dark' || (s.settings.theme === 'system' && typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches)
  const mini = !!s.settings.sideMini
  const active = PARENT[route.name] || route.name
  const section = sectionOf(active)
  const props = { stats, param: route.param }
  const tr = translationFor(s.settings.nativeLang)
  let page
  switch (route.name) {
    case 'today': case 'lesson': page = <Today {...props} lessonId={route.name === 'lesson' ? route.param : ''} />; break
    case 'families': page = <Families {...props} />; break
    case 'family': page = <FamilyPage {...props} />; break
    case 'explorer': page = <Explorer {...props} />; break
    case 'pathways': page = <Pathways {...props} />; break
    case 'ielts': page = <Ielts {...props} />; break
    case 'review': page = <Revision {...props} />; break
    case 'flashcards': page = <Flashcards {...props} />; break
    case 'builder': page = <Affixes {...props} />; break
    case 'sentences': page = <SentenceLab {...props} />; break
    case 'reading': page = <ReadingLab {...props} />; break
    case 'tests': page = <Tests {...props} />; break
    case 'assessment': page = <Assessment {...props} />; break
    case 'dictionary': page = <Notebook {...props} />; break
    case 'bookmarks': page = <Bookmarks {...props} />; break
    case 'analytics': page = <Analytics {...props} />; break
    case 'prefs': page = <Settings {...props} />; break
    case 'account': page = <Account {...props} />; break
    case 'admin': page = <Admin {...props} />; break
    case 'roadmap': page = <Roadmap {...props} />; break
    case 'speaking': page = <Speaking {...props} />; break
    case 'language': page = <Language {...props} />; break
    case 'support': page = <Support {...props} />; break
    case 'practice': page = <Practice {...props} />; break
    default: page = <Overview {...props} />
  }

  const dueCount = stats.due.length
  const syncState = !cloud.enabled
    ? { cls: storage === 'unavailable' ? 'warn' : '', text: storage === 'unavailable' ? t('storage.unavailable') : t('storage.device') }
    : !cloud.user ? { cls: '', text: t('storage.signin') }
      : cloud.status === 'syncing' ? { cls: '', text: t('storage.syncing') }
        : cloud.status === 'error' ? { cls: 'warn', text: t('storage.error') }
          : cloud.status === 'offline' ? { cls: 'warn', text: t('storage.offline') }
            : { cls: 'ok', text: t('storage.synced') }
  const navLink = (id, icon, extra) => (
    <a key={id} href={`#${id}`} title={mini ? t(`nav.${id}`) : undefined} className={`nav-item${active === id ? ' on' : ''}`} aria-current={active === id ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(id) }}>
      <Icon name={icon} size={16} /><span className="nav-text">{t(`nav.${id}`)}</span>{extra}
    </a>
  )

  return (
    <UICtx.Provider value={ui}>
      <a className="skip" href="#main">{t('skip')}</a>
      <div className={`shell${mini ? ' mini' : ''}`}>
        {menu ? <div className="scrim" onClick={() => setMenu(false)} /> : null}
        <aside className={`side${menu ? ' open' : ''}`}>
          <div className="brand">
            <button className="brand-link" onClick={() => (mini ? act.setSetting({ sideMini: false }) : go('overview'))} title={mini ? t('nav.expand') : t('brand.name')} aria-label={mini ? t('nav.expand') : t('nav.overview')}>
              <Logo /><span className="brand-name"><Wordmark /></span>
            </button>
            <button className="side-collapse" onClick={() => act.setSetting({ sideMini: true })} aria-label={t('nav.collapse')} title={`${t('nav.collapse')} ( [ )`}><Icon name="sidebar" size={16} /></button>
          </div>
          <nav className="nav" aria-label={t('nav.main')}>
            {SECTIONS.map((sec) => {
              const on = section === sec
              const id = landing(sec)
              const name = t(sec.label || `nav.${sec.id}`)
              return (
                <a key={sec.id} href={`#${id}`} title={mini ? name : undefined} className={`nav-item${on ? ' on' : ''}`} aria-current={on ? (active === id ? 'page' : 'true') : undefined} onClick={(e) => { e.preventDefault(); go(id) }}>
                  <Icon name={sec.icon} size={16} /><span className="nav-text">{name}</span>
                  {sec.id === 'review' && dueCount ? <span className="nav-badge" title={t('nav.due')}>{dueCount}</span> : null}
                </a>
              )
            })}
          </nav>
          <div className="side-foot">
            {cloud.isStaff ? navLink('admin', 'shield') : null}
            {navLink('prefs', 'settings')}
            {navLink('support', 'heart')}
            {SITE_HOME ? <a className="nav-item" href={SITE_HOME} {...(/^https:/.test(SITE_HOME) ? { target: '_blank', rel: 'noopener noreferrer' } : {})} title={mini ? t('nav.site') : undefined}><Icon name="external" size={16} /><span className="nav-text">{t('nav.site')}</span></a> : null}
            <div className="side-meta">{t('library.count', { families: stats.totalFamilies, words: stats.totalWords })}</div>
          </div>
        </aside>

        <div className="main">
          <header className="top">
            <button className="btn ghost icon menu-btn" onClick={() => setMenu(true)} aria-label={t('nav.open')}><Icon name="menu" /></button>
            <Search inputRef={searchRef} onPick={(key) => setWordKeyOpen(key)} />
            <div className="top-actions">
              {tr ? <span className="hide-s" style={{ marginInlineEnd: 8 }}><Switch id="tr-toggle" checked={s.settings.showBengali} onChange={(v) => act.setSetting({ showBengali: v })} label={<span className={tr.id === 'bn' ? 'bn' : ''}>{tr.native}</span>} /></span> : null}
              <button className={`sync ${syncState.cls}`} onClick={() => go(cloud.enabled ? 'account' : 'prefs', cloud.enabled ? '' : 'data')} title={syncState.text}><i aria-hidden="true" /><span className="hide-s">{syncState.text}</span><span className="sr-only">{syncState.text}</span></button>
              <button className="btn ghost icon hide-s" onClick={() => setHelp(true)} aria-label={t('top.shortcuts')} title={`${t('top.shortcuts')} (?)`}><Icon name="keyboard" size={16} /></button>
              <button className="btn ghost icon" onClick={() => act.setSetting({ theme: dark ? 'light' : 'dark' })} aria-label={dark ? t('top.theme.light') : t('top.theme.dark')} title={dark ? t('top.theme.light') : t('top.theme.dark')}><Icon name={dark ? 'sun' : 'moon'} size={16} /></button>
            </div>
          </header>
          <main className="content" id="main" tabIndex={-1} key={route.name + route.param}>
            {remindNow && rem.inApp && dismissed !== todayKey && !['review', 'today', 'lesson'].includes(route.name) ? (
              <div className="page" style={{ marginBottom: 16 }}><div className="note accent row between" role="status"><span className="row grow" style={{ gap: 8, flexWrap: 'nowrap' }}><Icon name="bell" size={15} /><span>{remindText}</span></span><span className="row"><button className="btn sm primary" onClick={() => go(stats.due.length ? 'review' : 'today')}>Start</button><button className="btn sm ghost" onClick={() => setDismissed(todayKey)}>Not now</button></span></div></div>
            ) : null}
            {section && section.pages && route.name !== 'lesson' ? (
              <nav className="subnav" aria-label={t('nav.section')}>
                {section.pages.map((id) => (
                  <a key={id} href={`#${id}`} className={active === id ? 'on' : ''} aria-current={active === id ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(id) }}>
                    {t(id === 'practice' ? 'nav.practice.all' : `nav.${id}`)}
                    {id === 'review' && dueCount ? <span className="nav-badge">{dueCount}</span> : null}
                  </a>
                ))}
              </nav>
            ) : null}
            <Suspense fallback={<PageFallback />}>{page}</Suspense>
          </main>
        </div>

        <nav className="tabbar" aria-label={t('nav.main')}>
          {[['overview', 'home'], ['today', 'today'], ['review', 'review'], ['practice', 'pen']].map(([id, icon]) => (
            <a key={id} href={`#${id}`} className={section && section.id === id ? 'on' : ''} aria-current={active === id ? 'page' : undefined} onClick={(e) => { e.preventDefault(); go(id) }}>
              <Icon name={icon} size={20} /><span>{t(`nav.${id}`)}</span>
              {id === 'review' && dueCount ? <i className="dot" aria-hidden="true" /> : null}
            </a>
          ))}
          <button onClick={() => setMenu(true)}><Icon name="more" size={20} /><span>{t('nav.more')}</span></button>
        </nav>
      </div>

      {wordKeyOpen ? <WordModal wkey={wordKeyOpen} onClose={() => setWordKeyOpen(null)} /> : null}
      {edit ? <WordForm edit={edit} onClose={() => setEdit(null)} /> : null}
      {report ? <ReportDialog target={report} onClose={() => setReport(null)} /> : null}
      {confirm ? (
        <Modal narrow title={confirm.title} onClose={() => setConfirm(null)} foot={<>
          <button className="btn" onClick={() => setConfirm(null)}>{t('confirm.cancel')}</button>
          <button className={`btn ${confirm.danger ? 'danger' : 'primary'}`} onClick={() => { const c = confirm; setConfirm(null); c.onYes() }}>{confirm.yes || t('confirm.yes')}</button>
        </>}><p>{confirm.body}</p></Modal>
      ) : null}
      {help ? (
        <Modal narrow title={t('top.shortcuts')} onClose={() => setHelp(false)}>
          <table><tbody>
            <tr><td><kbd>/</kbd> or <kbd>Ctrl</kbd> <kbd>K</kbd></td><td>Search vocabulary</td></tr>
            <tr><td><kbd>g</kbd> then a letter</td><td>Go to a page: {ITEMS.map((n) => `${n.key} ${t(`nav.${n.id}`)}`).join(', ')}, <kbd>,</kbd> Settings</td></tr>
            <tr><td><kbd>[</kbd></td><td>Collapse or expand the sidebar</td></tr>
            <tr><td><kbd>Space</kbd> / <kbd>Enter</kbd></td><td>Flashcards: show the answer</td></tr>
            <tr><td><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd></td><td>Flashcards: Forgot, Difficult, Good, Easy. Tests: choose an option</td></tr>
            <tr><td><kbd>Enter</kbd></td><td>Tests: check the answer, then next question</td></tr>
            <tr><td><kbd>R</kbd></td><td>Play the pronunciation again</td></tr>
            <tr><td><kbd>B</kbd></td><td>Flashcards: bookmark the word</td></tr>
            <tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>Lessons: previous and next step. Word graph: move between words</td></tr>
            <tr><td><kbd>Esc</kbd></td><td>Close a dialog</td></tr>
            <tr><td><kbd>?</kbd></td><td>Show this list</td></tr>
          </tbody></table>
        </Modal>
      ) : null}
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </UICtx.Provider>
  )
}
