// Voluntary support. Nothing here unlocks anything: every feature is free for everyone.
// A provider appears only when the project owner has put its address in site/site.config.json.
import React from 'react'
import { REPO_URL, SUPPORT_LINKS, SOCIAL_LINKS } from '../lib/config.js'
import { Icon } from '../components/ui.jsx'

export default function Support() {
  return (
    <div className="page narrow">
      <div className="page-head"><div><h1>Support me</h1></div></div>
      <div className="card stack">
        <p>Lexivane is free forever and open to learners everywhere. I am Golam Morshed, and I build and maintain it in my own time. If Lexivane has helped you, you can support me so that I can keep improving it.</p>
        <p>Your support helps cover development and future improvements. It is entirely voluntary and does not unlock extra learning content or special privileges.</p>
        {SUPPORT_LINKS.length ? (
          <div className="row">
            {SUPPORT_LINKS.map((l) => <a key={l.id} className="btn primary" href={l.url} target="_blank" rel="noopener noreferrer">{l.label}<Icon name="external" size={14} /></a>)}
          </div>
        ) : (
          <div className="note">No support page has been set up for this copy of Lexivane yet, so there is nothing to click here. Everything stays free either way.</div>
        )}
        {SUPPORT_LINKS.length ? <p className="small muted">The button opens my support page in your browser. Lexivane never sees or stores your payment details.</p> : null}
      </div>
      <div className="card stack">
        <h2>Other ways to help</h2>
        <ul className="plain">
          <li>Report a mistake in a word entry with the flag button on any word. Corrections improve the library for everyone.</li>
          <li>Tell another learner about Lexivane.</li>
          {REPO_URL ? <li>Read the source code, report a bug or suggest an improvement in the <a href={REPO_URL} target="_blank" rel="noopener noreferrer">public repository</a>.</li> : <li>Lexivane's code is released under the MIT licence. The link to the public repository appears here once the project owner publishes it.</li>}
        </ul>
      </div>
      {SOCIAL_LINKS.length ? (
        <div className="card stack">
          <h2>Follow me</h2>
          <p className="muted small">News about Lexivane and new versions.</p>
          <div className="row">
            {SOCIAL_LINKS.map((l) => <a key={l.id} className="btn" href={l.url} target="_blank" rel="noopener noreferrer">{l.label}<Icon name="external" size={14} /></a>)}
          </div>
        </div>
      ) : null}
      <p className="small muted">Supporters receive no extra features, no badge and no priority. Learners who cannot give anything get exactly the same Lexivane.</p>
    </div>
  )
}
