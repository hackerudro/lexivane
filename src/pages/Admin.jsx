// Administration workspace for editors and administrators: #admin, and #admin-<section>.
//
// What a person may read or change is decided by the database (row-level security and
// the admin_* functions, see docs/DATABASE.md). This page only mirrors those rules so
// that nobody is shown a control the server would refuse, and it never sends a request
// for a visitor who is not staff. The sections live in src/pages/admin/.
import React, { useEffect, useMemo, useState } from 'react'
import { useCloud } from '../lib/cloud.jsx'
import { Empty, Skeleton, useUI } from '../components/ui.jsx'
import { AdminCtx, getLib } from './admin/shared.jsx'
import { withFields, VocabularySection, FamiliesSection, TranslationsSection, ReviewSection, FeedbackSection } from './admin/content.jsx'
import { OverviewSection, LiveSection, AnalyticsSection } from './admin/insights.jsx'
import { UsersSection } from './admin/users.jsx'
import { PathwaysSection, RoadmapSection } from './admin/reference.jsx'
import { SettingsSection, AuditSection } from './admin/system.jsx'

// `admin: true` marks what only administrators may see. Editors get the content sections.
const SECTIONS = [
  { group: 'Site' },
  { id: 'overview', name: 'Overview', view: OverviewSection, about: 'Accounts, activity, learning and content at a glance.' },
  { id: 'live', name: 'Live activity', view: LiveSection, admin: true, about: 'Who has the workspace open right now.' },
  { id: 'users', name: 'Users', view: UsersSection, admin: true, about: 'Accounts, their status and their roles.' },
  { id: 'analytics', name: 'Learning analytics', view: AnalyticsSection, admin: true, about: 'Growth, activity, goals, retention and the words learners find hard.' },
  { group: 'Content' },
  { id: 'vocabulary', name: 'Vocabulary', view: VocabularySection, about: 'Correct single entries and import new families.' },
  { id: 'families', name: 'Word families', view: FamiliesSection, about: 'Family-level text and retire proposals.' },
  { id: 'pathways', name: 'IELTS pathways', view: PathwaysSection, about: 'The band pathways and their planning targets, next to what the library holds.' },
  { id: 'roadmap', name: 'Roadmap management', view: RoadmapSection, about: 'The roadmap’s stages, milestones and how each is measured.' },
  { id: 'translations', name: 'Translations', view: TranslationsSection, about: 'Coverage per language and translation patches.' },
  { id: 'review', name: 'Content review', view: ReviewSection, about: 'The patch review queue and the library’s quality checks.' },
  { id: 'feedback', name: 'User feedback', view: FeedbackSection, about: 'Problems that learners reported on entries.' },
  { group: 'System' },
  { id: 'settings', name: 'System settings', view: SettingsSection, admin: true, about: 'Sign-in providers, presence and retention, feature flags and staff roles.' },
  { id: 'audit', name: 'Audit logs', view: AuditSection, about: 'Every change, as the database recorded it.' },
]
const PAGES = SECTIONS.filter((s) => s.id)
// Addresses of the earlier nine tabs keep working.
const OLD = { reports: 'feedback', content: 'vocabulary', import: 'vocabulary-import', quality: 'review-quality', usage: 'overview', history: 'audit' }

function useNarrow(query = '(max-width: 1040px)') {
  const [narrow, setNarrow] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches)
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return undefined
    const mq = matchMedia(query)
    const on = () => setNarrow(mq.matches)
    on()
    if (mq.addEventListener) mq.addEventListener('change', on); else mq.addListener(on)
    return () => { if (mq.removeEventListener) mq.removeEventListener('change', on); else mq.removeListener(on) }
  }, [query])
  return narrow
}

function Refusal({ title, children, action }) {
  return (
    <div className="page narrow">
      <div className="page-head"><div><h1>Administration</h1></div></div>
      <Empty title={title} action={action}>{children}</Empty>
    </div>
  )
}

function SectionNav({ current, isAdmin, onGo, narrow }) {
  const visible = SECTIONS.filter((s) => !s.id || isAdmin || !s.admin)
  // A group label is kept only when a section under it is shown.
  const items = visible.filter((s, i) => s.id || (visible[i + 1] && visible[i + 1].id))
  if (narrow) {
    return (
      <label className="row nowrap" htmlFor="admin-section" style={{ gap: 8 }}>
        <span className="small muted">Section</span>
        <select id="admin-section" className="select" style={{ maxWidth: 320 }} value={current.id} onChange={(e) => onGo(e.target.value)}>
          {items.filter((s) => s.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          {!items.some((s) => s.id === current.id) ? <option value={current.id}>{current.name}</option> : null}
        </select>
      </label>
    )
  }
  return (
    <nav aria-label="Administration sections" style={{ position: 'sticky', top: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
      {items.map((s) => (s.group ? (
        <div key={s.group} className="tiny faint" style={{ padding: '10px 8px 4px', fontWeight: 500, letterSpacing: '0.02em' }}>{s.group}</div>
      ) : (
        <a key={s.id} href={`#admin${s.id === 'overview' ? '' : `-${s.id}`}`} className={`tree-row${current.id === s.id ? ' on' : ''}`} style={{ paddingInlineStart: 8, textDecoration: 'none' }}
          aria-current={current.id === s.id ? 'page' : undefined} onClick={(e) => { e.preventDefault(); onGo(s.id) }}>
          <span>{s.name}</span>
        </a>
      )))}
    </nav>
  )
}

export default function Admin({ param }) {
  const cloud = useCloud()
  const ui = useUI()
  const narrow = useNarrow()
  const wanted = OLD[param] || param || 'overview'
  const [sectionId, sub] = (() => { const i = wanted.indexOf('-'); return i < 0 ? [wanted, ''] : [wanted.slice(0, i), wanted.slice(i + 1)] })()
  const section = PAGES.find((s) => s.id === sectionId) || PAGES[0]

  const ctx = useMemo(() => {
    if (!cloud.isStaff || !cloud.client || !cloud.user) return null
    const lib = getLib()
    const overlay = (base, fields) => (base && fields ? withFields(base, fields) : base || null)
    return {
      client: cloud.client,
      user: cloud.user,
      isAdmin: cloud.isAdmin,
      lib,
      currentWord: (key) => overlay(lib.byKey[key], cloud.patchFor(key)),
      currentFamily: (id) => overlay(lib.famById[id], cloud.familyPatchFor(id)),
      reloadPublished: cloud.reloadPatches,
      refreshProfile: cloud.refreshProfile,
    }
  }, [cloud.isStaff, cloud.isAdmin, cloud.client, cloud.user, cloud.patchFor, cloud.familyPatchFor, cloud.reloadPatches, cloud.refreshProfile])

  if (!cloud.enabled) return <Refusal title="Not available in this copy">The administration workspace needs an account server, and this copy of Lexivane has none. Vocabulary can still be imported for personal use in Settings.</Refusal>
  if (!cloud.ready || (cloud.user && (cloud.profileStatus === 'loading' || cloud.profileStatus === 'idle'))) return <div className="page" aria-busy="true"><Skeleton w={220} h={24} /><Skeleton h={36} /><Skeleton h={220} /></div>
  if (cloud.user && cloud.profileStatus === 'error') return <Refusal title="Your role could not be checked" action={<button className="btn primary" onClick={() => cloud.refreshProfile()}>Try again</button>}>The server did not answer when your account’s role was requested, so nothing is shown or loaded. Check your connection and try again.</Refusal>
  if (!cloud.user) return <Refusal title="Sign in first" action={<button className="btn primary" onClick={() => ui.go('account')}>Go to the account page</button>}>The administration workspace is for the editorial team. Sign in with an editor or administrator account.</Refusal>
  if (cloud.suspended) return <Refusal title="Your account is suspended" action={<button className="btn primary" onClick={() => ui.go('account')}>Go to the account page</button>}>A suspended account has no editor or administrator access, so nothing is shown or loaded here. The Account page shows the reason that was given.</Refusal>
  if (!cloud.isStaff || !ctx) return <Refusal title="No access" action={<button className="btn" onClick={() => ui.go('overview')}>Back to learning</button>}>Your account does not have an editor or administrator role, so nothing is shown or loaded here. If you should have access, ask an administrator and give them the account ID from your Account page.</Refusal>

  const go = (id) => ui.go('admin', id === 'overview' ? '' : id)
  const View = section.view
  return (
    <AdminCtx.Provider value={ctx}>
      <div className="page" style={{ maxWidth: 1320 }}>
        <div className="page-head">
          <div>
            <div className="crumbs"><span>Administration</span><span aria-hidden="true">/</span><span style={{ color: 'var(--ink)' }}>{section.name}</span></div>
            <h1 style={{ marginTop: 4 }}>{section.name}</h1>
            <p>{section.about}</p>
          </div>
          <span className="pill accent">{cloud.isAdmin ? 'Administrator' : 'Editor'}</span>
        </div>
        <div style={narrow ? { display: 'flex', flexDirection: 'column', gap: 16 } : { display: 'grid', gridTemplateColumns: '188px minmax(0, 1fr)', gap: 28, alignItems: 'start' }}>
          <SectionNav current={section} isAdmin={cloud.isAdmin} onGo={go} narrow={narrow} />
          <div style={{ minWidth: 0 }} key={section.id}>
            <View sub={sub} />
          </div>
        </div>
      </div>
    </AdminCtx.Provider>
  )
}
