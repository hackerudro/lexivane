---
title: "Cookie and browser storage disclosure"
description: "Lexivane sets no cookies. This page lists every item it keeps in your browser, why it is there, how long it lasts and how to clear it."
updated: 2026-12-06
legalDraft: true
---

> Draft for review. This text describes how the software works today. It has not been reviewed by a lawyer and must be checked against the operator's legal obligations before the site is published.

Last updated: {{updated}}

## Cookies

Lexivane sets no cookies itself.

There are no advertising scripts and no third-party trackers on the site, and nothing is used to fingerprint your browser. Fonts are served from the same site, so no request goes to a third-party font service.

## What is kept in your browser

Lexivane does use your browser's own storage. This is how the learning workspace remembers your progress when you are a guest. The table lists every key and store.

| Key or store | Type | Purpose | How long it lasts | How to clear it |
|---|---|---|---|---|
| `wordfamily` (object store `kv`) | IndexedDB database | Holds your learning data: settings, goals and study plan, each studied word's review schedule and scores, the daily activity log, answer counts per exercise type, ticked roadmap items, recent mistakes, bookmarks, personal notes and sentences, your own added or imported words, writing drafts, placement-test result, and locally saved error reports. | Until you clear it. It has no expiry date. | The reset option in the workspace resets your progress. Clearing the site's data in your browser settings removes everything stored here. |
| `wordfamily-state` | `localStorage` key | A fallback store for the same learning data, used when IndexedDB is not available. | Until you clear it. It has no expiry date. | The reset option in the workspace resets your progress. Clearing the site's data in your browser settings removes everything stored here. |
| `lexivane-theme` | `localStorage` key | Remembers your choice of light or dark theme on the public website. | Until you clear it. It has no expiry date. | Clear the site's data in your browser settings. |
| `lexivane-bn` | `localStorage` key | Remembers whether you switched on Bengali meanings on the public vocabulary pages. | Until you clear it. It has no expiry date. | Clear the site's data in your browser settings. |
| `lexivane-session` | `sessionStorage` key | A random session identifier for the optional anonymous usage statistics. It is created only where the operator has configured the server and the statistics are switched on. It is not linked to your device. | Until you close the tab. | Close the tab, switch the statistics off in Settings, or clear the site's data in your browser settings. |
| Service worker cache | Service worker and its cache storage | Keeps copies of the site's own files so that the workspace opens offline. It holds no information about you. | Until you clear it. | Clear the site's data in your browser settings, or remove the service worker there. |
| Supabase session token | `localStorage` key, set by the Supabase client | Keeps you signed in. Present only if you sign in with Google or Microsoft. | Until you sign out or clear it. Token lifetime: to be completed by the operator. | Sign out in the workspace, or clear the site's data in your browser settings. |
| `lexivane-sync` | `localStorage` key | Remembers the version and time of the last sync, so that the next sync sends only what is needed. Present only if you sign in. | Until you sign out or clear it. | Sign out in the workspace, or clear the site's data in your browser settings. |
| `lexivane-reminded` | `localStorage` key | Remembers the date of the last daily browser notification, so that the reminder is shown at most once a day. Present only if you allowed browser notifications. | Until you clear it. It has no expiry date. | Clear the site data in your browser settings. |

The names `wordfamily` and `wordfamily-state` come from the first version of the app. They were kept so that existing progress survived the rebrand to Lexivane.

Exact key name of the Supabase session token, any other small key the sign-in module keeps while a sign-in is in progress, confirmation that signing out removes them, the name of the service worker cache, and exactly which items the reset option removes: to be completed by the operator.

## Optional anonymous usage statistics

Where the operator has configured the server, the workspace sends a small signal about once a minute while you are using it. It carries only the random identifier kept under `lexivane-session`, and it is counted as a session, not as a person. Nothing is stored on your device for it apart from that identifier.

The statistics are off when your browser sends a Do Not Track or Global Privacy Control signal, and you can switch them off in Settings in the workspace. The public pages of the website send nothing. The [privacy policy](/privacy/) describes this in full.

## What is stored when you sign in

Signing in is optional, uses Google or Microsoft only, and exists only where the operator has configured it. When you sign in:

- In your browser: the Supabase session token and the `lexivane-sync` key described in the table above, kept in `localStorage`. Neither is a cookie set by Lexivane.
- On the server, in the operator's Supabase project: your account record (email address, sign-in provider, name and profile picture address from the provider, sign-up time, last sign-in time), a profile (display name, goals and preferences you chose), one copy of the learning data listed above so that it can sync between your devices, and totals calculated from it.

Sign-in is handled by Supabase Auth together with Google or Microsoft. Lexivane stores no password and sends no email.

During sign-in your browser visits Google's or Microsoft's own sign-in page. Those sites set their own cookies on their own addresses, under their own terms.

Whether Supabase Auth sets any cookie of its own in the operator's configuration while the sign-in is completed: to be confirmed by the operator.

## Clearing everything

To remove all Lexivane storage from a browser, clear the site's data for {{siteUrl}} in that browser's settings. This removes your guest progress permanently, so export a backup file first if you want to keep it.

Clearing your browser does not delete an account or its server copy. To do that, delete the account in the workspace. See the [privacy policy](/privacy/).

## Points for review

- Whether this storage, and the optional usage statistics, need consent or only disclosure under the law that applies to the operator. This page does not state or imply compliance with any cookie or privacy law.
- The items marked "to be completed" or "to be confirmed" above.
