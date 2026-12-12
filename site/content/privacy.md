---
title: "Privacy policy"
description: "What Lexivane keeps in your browser, what signing in with Google or Microsoft stores, the optional anonymous usage statistics, and the controls you have."
updated: 2026-12-06
legalDraft: true
---

> Draft for review. This text describes how the software works today. It has not been reviewed by a lawyer and must be checked against the operator's legal obligations before the site is published.

Last updated: {{updated}}

This policy explains what information Lexivane handles when you use the website at {{siteUrl}} and its learning workspace, where that information is kept, and what you can do about it.

## Who operates Lexivane

Lexivane is operated by {{operator}} ("the operator", "we"). For any privacy question or request, write to {{contactEmail}}.

## In short

- You can use Lexivane as a guest, without signing in. In that case your learning data stays in your own browser.
- Signing in is optional and exists only where the operator has configured it. The only sign-in methods are Google and Microsoft. Lexivane stores no passwords.
- When you sign in, Lexivane receives your name, your email address and your profile picture from the provider. It never reads your mailbox.
- Lexivane sends no emails: no verification messages, no newsletters and no reminders by email.
- Lexivane sets no cookies and contains no advertising scripts and no third-party trackers. It does not fingerprint your browser.
- Where the operator has configured the server, the workspace can send optional anonymous usage statistics. They count sessions, not people, and you can switch them off.
- Lexivane never receives or stores audio.
- You can export your data, reset your progress and delete your account.

## Using Lexivane as a guest

Guest use is the default, and a guest gets every educational feature. All learning data stays in your browser on your device. It is not sent to a Lexivane server.

The following is stored in your browser:

- your settings, goals and study plan
- the review schedule and scores of each word you have studied
- a daily activity log, which holds counts per day: reviews, answers, sessions and active minutes
- counts of your answers for each type of exercise
- the roadmap items you have ticked yourself
- recent mistakes (the last 400 wrong answers)
- bookmarks
- your personal notes and sentences
- words you have added or imported yourself
- writing drafts
- your placement-test result
- error reports that were saved locally

The public website stores two further items: your choice of light or dark theme, and whether you switched on Bengali meanings.

A service worker also saves copies of the site's own files in your browser so that the workspace opens offline. These are files of the site, not information about you.

The exact names of these stores, how long they last and how to clear them are listed on the [cookie and browser storage page](/storage/).

## Signing in with Google or Microsoft

Sign-in is available only when the operator has configured it. It is provided through Supabase Auth, the authentication part of Supabase, a third-party database service.

There are two sign-in methods, "Continue with Google" and "Continue with Microsoft", and no others. There is no sign-up with an email address and a password, no sign-in link or code by email, and no phone number.

If you sign in:

- You are sent to Google or Microsoft, sign in there, and are sent back. Lexivane never sees the password of your Google or Microsoft account, and no password is stored by Lexivane.
- Lexivane asks the provider for the minimum: your identity, your email address and your basic profile. It receives your name, your email address and the address of your profile picture.
- Lexivane does not ask for, and never has, access to your mailbox, your contacts, your calendar or your files.
- A session token issued by Supabase is kept in your browser's `localStorage` to keep you signed in.

Google or Microsoft learns that you signed in to this site. How they handle that is governed by their own privacy terms.

### What is stored on the server for an account

In the operator's Supabase project:

- The account record kept by Supabase Auth: your email address, the provider you signed in with, the name and profile picture address the provider supplied, the sign-up time and the last sign-in time.
- A profile: your display name, the address of your profile picture, your sign-in provider, your role, the account status, and the things you choose to tell the workspace: native language, preferred language, country (optional), learning objectives, your own estimate of your level, a previous and a target band, the test module, daily minutes, an exam date, the time you finished the set-up questions, and whether you have opted out of usage statistics. Your email address is not copied into the profile.
- One copy of the learning data described under "Using Lexivane as a guest", so that it can sync between your devices.
- Learning totals that the server calculates from that copy: sessions, active minutes, exercises and reviews with the number answered correctly, families and words started, words mastered, active days and the date of your last activity.
- The days on which the account was active.

If you were learning as a guest before you signed in, the workspace asks what to do with the progress on the device, and it can bring that progress into the account without duplicate records.

## Optional anonymous usage statistics

Where the operator has configured the server, the learning workspace can send a small signal, a "heartbeat", so that the operator can see how much the service is used.

- What is sent: a random session identifier, and nothing else about you or your device. No name, no address, no user agent and no list of what you studied is sent with it.
- Where the identifier lives: it is made in your browser and kept in `sessionStorage` under the key `lexivane-session`. It is not linked to your device, and it is gone when you close the tab.
- When it is sent: about once a minute, and only while the workspace is open, visible and in use.
- What is counted: sessions, not people. For guests, the server knows only that a session was active. If you are signed in, the heartbeat is linked to your account, so that the account's last activity and active days can be recorded.
- What it is turned into: totals per day and per hour, such as the number of guest sessions and signed-in sessions.
- No fingerprinting: Lexivane does not combine browser or device details to recognise you.
- Abuse protection: the server limits how many new sessions one network address can open in an hour. For this it uses a salted hash of the address. The address itself is not stored in readable form.

The statistics are switched off automatically when your browser sends a Do Not Track or Global Privacy Control signal. You can also switch them off yourself in Settings in the workspace. When they are off, no heartbeat is sent, and a signed-in account is left out of the learning totals that administrators see.

The public pages of this website send no statistics at all. Where the operator has not configured the server, and in the single-file edition, nothing is sent from the workspace either.

## What administrators can see

Administrators are people the operator has given that role in the database.

- In the administration screens they see totals: accounts, new accounts, active sessions, guest sessions, learning totals and reports.
- They see which words are studied most and missed most. These are totals across the accounts that have not opted out of usage statistics, not a view of one person's work.
- For an individual account they see the display name, the sign-in provider, the sign-up and last-activity dates, the account's status and role, the goals the learner set (for example objectives, target band and level), and counts such as sessions.
- The administration screens do not show your notes or your email address.

The email address stays in the account record kept by Supabase Auth. Whoever administers the operator's Supabase project itself has technical access to that record.

An administrator can suspend an account that is used for abuse. A suspended account can still sign in, read and export its own data and delete itself, but it cannot save new data to the server.

## Error reports and contact messages

When you choose to send an error report or a contact message through the site, the following is stored in the operator's Supabase project:

- the text you wrote
- the entry the report concerns
- the page you sent it from
- a reply email address, if the form offers that field and you choose to fill it in
- a salted hash of your network address, used only for rate limiting

Where the operator has not configured this server, an error report is saved in your own browser and is not transmitted.

If you write to {{contactEmail}}, the operator receives your email address and whatever you include in the message.

## Email

Lexivane's software sends no email. There is no verification email, no password email, no newsletter, no marketing email and no reminder by email.

If you write to the operator, a person may answer you by ordinary email.

## Reminders and notifications

Study reminders appear inside the workspace. You can also choose browser notifications. Your browser asks for your permission first, and you can withdraw it in your browser's settings at any time. Reminders are never sent by email.

## Speech features

- Listening uses your browser's built-in speech synthesis. Some browsers use an online voice service for certain voices, in which case the text to be spoken may be sent to that service by your browser.
- Speaking practice uses your browser's speech recognition, and only when you press the microphone button. In Chrome and Edge the audio is processed by the browser vendor's speech service.
- Lexivane never receives or stores audio.

How a browser vendor handles speech data is governed by that vendor's own privacy terms.

## Voluntary support

Supporting Lexivane is voluntary and never changes what you can use. The [support page](/support/) links to external providers only when the operator has set one up.

A payment is made on the provider's own website, under that provider's terms and privacy policy. Lexivane never handles card details, and its software does not receive them.

What a provider tells the operator about a supporter, for example a name or an email address: to be completed by the operator for each provider that is set up.

## Hosting and server logs

The website is delivered by a static hosting provider chosen by the operator. Like any web host, it receives the normal web requests your browser makes and may keep server logs that include IP addresses.

Hosting provider and its log retention: to be completed by the operator.

## Advertising, tracking and sale of data

- Lexivane sets no cookies.
- There are no advertising scripts, no advertising trackers and no third-party analytics scripts.
- There is no cross-site tracking and no fingerprinting.
- The only usage measurement is the optional heartbeat described above. Individual page views are not recorded.
- Fonts are served from the same site and are not loaded from a third-party font service.
- The operator does not sell personal data.

## Who else handles data

- The static hosting provider, for delivering the site (see "Hosting and server logs").
- Supabase, for sign-in, sync, usage statistics, error reports and contact messages, only where the operator has configured it.
- Google or Microsoft, when you choose to sign in with one of them.
- Your browser vendor, for the speech features described above, if you use them.
- A support provider, if you choose to give through one.

Names, locations and contractual terms of these providers: to be completed by the operator.

## Retention

- Data in your browser stays there until you reset your progress, clear the site's data in your browser, or remove it in some other way. Lexivane cannot delete it for you, because it never leaves your device.
- Account data and the server copy of your learning data are kept while the account exists. Deleting the account deletes the profile, the server copy, the learning totals and the account's session and activity records.
- Session records from the heartbeat are short-lived, and the daily and hourly totals are kept longer. The software's default settings are 2 days for session records and 400 days for the totals. The operator can change these settings, so the periods that apply are to be confirmed by the operator.
- Retention periods for error reports, contact messages, the salted hashes used for rate limiting, the administrators' audit log, any backups of the Supabase project, and hosting logs: to be completed by the operator.

## Your controls

- Export: you can export all of your data as a file from the workspace.
- Reset: you can reset your progress.
- Usage statistics: you can switch them off in Settings.
- Sign out: you can sign out at any time.
- Delete account: you can delete your account, which deletes the server copy of your data.
- Browser controls: you can clear the site's stored data in your browser settings at any time.
- Provider controls: you can remove Lexivane's access in the security settings of your Google or Microsoft account.

For anything these controls do not cover, for example a question about a report you sent, write to {{contactEmail}}.

Depending on where you live, the law may give you further rights over your personal information. Which rights apply, and how requests are handled, is to be completed by the operator after legal review.

## Children

Lexivane is not directed at children under 13. The software does not ask for or check a user's age. Google and Microsoft set their own age rules for their accounts. The right minimum age for signing in differs between countries and must be set after legal review.

## International transfers

Where your data is stored and processed depends on where the operator's hosting provider and Supabase project are located, and on where Google or Microsoft process a sign-in.

Locations and any transfer safeguards: to be completed by the operator.

## Changes to this policy

When this policy changes, the new version is published on this page with a new "Last updated" date. Significant changes to the software are also listed in the [changelog](/changelog/). Lexivane does not announce changes by email, because it sends no email.

## Related pages

- [Terms of service](/terms/)
- [Cookie and browser storage disclosure](/storage/)
- [Contact](/contact/)

## Points for legal review

The following points are open and must be settled by the operator, with legal advice, before publication. This draft does not state or imply compliance with any privacy law.

1. Operator identity: the legal name, legal form and postal address of {{operator}}, and whether a representative or data protection contact must be named.
2. Applicable law: which privacy laws apply, given where the operator is established and where users are located.
3. Legal grounds: whether the applicable law requires a stated legal basis for each use of data (account, sync, usage statistics, reports, rate limiting, hosting logs), and what those are.
4. User rights: which rights apply (access, correction, deletion, portability, objection, complaint to an authority), how requests are verified and answered, and within what time.
5. Children: the correct minimum age per country, whether parental consent is required anywhere, and whether the software needs an age statement at sign-in. No age check exists today.
6. Hosting provider: its name and location, what its logs contain, and how long they are kept.
7. Supabase: the region of the project, the provider's data processing terms, backup retention, and whether deleted accounts persist in backups for a time.
8. Google and Microsoft sign-in: confirm in each provider's console that only the identity, email and basic profile scopes are requested, what the consent screen shows, and whether either provider must be listed as a recipient or processor.
9. Usage statistics: whether the heartbeat needs consent or only disclosure under the applicable law, whether being on by default is acceptable, whether the random session identifier and the salted address hash count as personal data, and confirmation that the Do Not Track and Global Privacy Control signals are honoured as described.
10. Administrators: who holds the role, what they are told about confidentiality, and who has direct access to the Supabase project, where email addresses are visible.
11. International transfers: the countries involved and any safeguards the law requires.
12. Retention: the periods in force for session records, activity totals, the audit log, error reports, contact messages, reply addresses, salted hashes and email correspondence.
13. Reset and account deletion: confirm exactly what the reset option removes from the browser, exactly what account deletion removes, and what happens to error reports and contact messages the person sent earlier.
14. Suspension: the reasons for which an account may be suspended, whether the person is told why, and whether there is a way to object.
15. Notifications: confirm that browser notifications are produced on the device and that no push service receives data, or describe the service if one is used.
16. Support providers: for each provider that is set up, what it shares with the operator, and whether the operator then holds supporter data that this policy must describe.
17. Operator email: which provider handles mail sent to {{contactEmail}}, and how long correspondence is kept.
18. Speech features: whether the wording about browser vendors' speech services is sufficient, and whether a notice is needed next to the microphone button.
19. Browser storage: whether the storage described on the [storage page](/storage/) needs consent or only disclosure under the applicable law.
20. "No sale of data": confirm the statement and whether the applicable law requires specific wording.
21. Security: whether the policy should describe security measures and a procedure for notifying users of a breach. None is described in this draft.
22. Policy changes: how people who have signed in learn about a change, given that no email is sent.
