# Setting up sign-in with Google and Microsoft

Lexivane has three ways in: Google, Microsoft, or no account at all (guest). There is no
email-and-password sign-in, no email link, no code by email or phone, and the project never
sends email. This document is the operator's set-up for the two providers.

**Status: none of this has been run against real providers.** No Supabase project, Google
client or Microsoft app registration exists for this project. The steps below were written
from the application code (`src/lib/cloud.jsx`), the installed Supabase client library
(`@supabase/supabase-js` 2.120), and what the three services document. The console screens
of Google, Microsoft and Supabase are renamed and rearranged often, so this document names
**what** to set and where it lives, and does not claim a click-by-click path. Where a screen
differs from the wording here, follow the screen and the provider's own guide. Section 9 is
the test to run before you trust the set-up.

Do the steps in order. You need: the Supabase project from `docs/DATABASE.md` with both
migrations applied (`0001_init.sql`, then `0002_oauth_presence_admin.sql`), a Google
account that can use Google Cloud, and a Microsoft account that can use the Microsoft Entra
admin centre.

## 1. Two addresses you will need

Write these down first. Both are used several times.

1. **The Supabase callback address.** This is where Google and Microsoft send the person
   back to, and it belongs to Supabase, not to your site:

   ```
   https://<project-ref>.supabase.co/auth/v1/callback
   ```

   `<project-ref>` is the first part of your project URL. The Supabase dashboard shows the
   exact address on each provider's settings panel; copy it from there rather than typing it.
2. **The workspace address.** This is where Supabase sends the person afterwards: the
   address the learning workspace is served from, ending in `/app/`, for example
   `https://example.org/app/`. For local development it is the address your dev server
   prints, for example `http://localhost:5173/`.

The app always asks to come back to `location.origin + location.pathname`: the workspace
address with nothing after it.

## 2. Google: create an OAuth client

In the Google Cloud console, in a project you own:

1. Configure the **OAuth consent screen** (Google also calls this area "Google Auth
   Platform"). Choose the *External* user type so that any Google account can sign in. Give
   the application name, a support email address and a developer contact address. Add your
   site's domain and the domain `supabase.co` to the authorised domains if the screen asks
   for them.
2. Scopes: keep only the non-sensitive identity scopes `openid`, `.../auth/userinfo.email`
   and `.../auth/userinfo.profile`. Do not add any other scope. Lexivane reads a name, an
   email address and a picture address, and nothing else.
3. While the consent screen is in *Testing*, only the test users you list can sign in.
   Publish it (move it to *In production*) before launch. With only the three identity
   scopes above, Google does not normally require a verification review, but that is
   Google's decision: check what the console tells you.
4. Create **credentials** of the kind *OAuth client ID*, application type *Web application*.
5. Under *Authorised redirect URIs* add the Supabase callback address from section 1, and
   nothing else. Your own site's address does not belong in this list.
6. *Authorised JavaScript origins* can stay empty: the app does not use Google's in-page
   sign-in script.
7. Save, then copy the **Client ID** and the **Client secret**.

## 3. Microsoft: create an app registration

In the Microsoft Entra admin centre (the same registration can be reached from the Azure
portal):

1. Create a new **app registration**.
2. **Supported account types**: choose the option that includes *accounts in any
   organizational directory* **and** *personal Microsoft accounts*. This is the choice that
   lets people with a personal Outlook, Hotmail or Live address sign in as well as people
   with a work or school account. The single-tenant option admits only your own
   organisation, and the "organizational directory only" option shuts out personal accounts.
3. **Redirect URI**: platform *Web*, value the Supabase callback address from section 1.
4. After the registration exists, copy the **Application (client) ID** from its overview.
5. Under *Certificates & secrets*, create a **client secret**. Copy the secret's **Value**
   at once (it is shown only once). The "Secret ID" next to it is not the secret.
   Microsoft secrets expire. Note the expiry date somewhere you will see it: when it
   passes, Microsoft sign-in stops working until you create a new secret and paste it into
   Supabase.
6. **API permissions**: the registration needs only the delegated Microsoft Graph
   permissions for signing in: `openid`, `email` and `profile` (`User.Read` is added by
   default and may stay). Do **not** add `Mail.*`, `Calendars.*`, `Contacts.*`,
   `Files.*` or `offline_access`. Lexivane asks Microsoft for `openid email profile` and
   nothing else.
7. Supabase's guide for this provider describes an extra step for confirming that an email
   address really belongs to the person (an optional claim named `xms_edov` in the app
   registration). Read the current version of that guide and follow it. This project could
   not test what happens without it.

## 4. Supabase: switch on the two providers

In the Supabase dashboard, under Authentication, in the list of sign-in providers:

1. Open **Google**, switch it on, and paste the Client ID and Client secret from section 2.
2. Open **Azure** (Supabase's name for Microsoft), switch it on, and paste the Application
   (client) ID and the secret **Value** from section 3. The panel also has a field for the
   tenant address. For the account types chosen in section 3 it must be the `common`
   endpoint, `https://login.microsoftonline.com/common`, which is what Supabase uses when
   the field is left empty according to its guide. A specific tenant ID here would again
   shut out everyone outside that tenant.
3. Each panel shows the callback address. Check that it is the one you gave Google and
   Microsoft, character for character.

The client secrets live in the Supabase dashboard only. They must never be put in
`.env.local`, in a build variable, or anywhere else in this project.

## 5. Supabase: switch off every other way in

Still under Authentication:

1. **Email provider: off.** This is the switch that removes email-and-password sign-up,
   email links and password resets from the service itself. The app has no screen for any
   of them, but the service would still answer direct requests while the provider is on.
2. **Phone provider: off.**
3. **Anonymous sign-ins: off.** A Lexivane guest is not a Supabase user of any kind: guest
   progress stays in the browser.
4. Leave **"Allow new users to sign up"** on. With it off, a person's first sign-in with
   Google or Microsoft is refused, and the app can only say that new accounts are switched
   off.
5. Every provider other than Google and Azure stays off.
6. **Do not configure a custom SMTP sender.** Nothing in Lexivane needs one.

The System settings section of the administration workspace reads the project's public
sign-in settings and shows a red line if the Email or Phone provider is reported as on.
That check was only exercised against a local stand-in.

### Confirming that no email is sent

With the Email provider off, the app has no code path that asks Supabase to send an email:
it calls `signInWithOAuth`, `signOut`, and the session calls the library makes on its own,
and nothing else from the auth API. One case is outside the app's control and you must
check it yourself:

- When a provider signs a person in **without confirming their email address**, Supabase
  Auth documents that it may refuse the sign-in and send that person a confirmation email
  (error code `provider_email_needs_verification`). Google confirms addresses. For
  Microsoft, this is what the `xms_edov` step in section 3 is about. If it happens, the app
  shows: "Your sign-in provider has not confirmed your email address."

To confirm on your project: after the test in section 9, open the Supabase Auth logs and
search the period of the test for mail events. There should be none. If there is one, find
which sign-in caused it before you launch.

## 6. Supabase: Site URL and the redirect allow-list

Under Authentication, in the URL configuration:

1. **Site URL**: the production workspace address, for example `https://example.org/app/`.
   Supabase falls back to this address when a redirect it was asked for is not allowed.
2. **Redirect URLs** (the allow-list): add every address the workspace is served from,
   exactly as the browser shows it:
   - production: `https://example.org/app/`
   - local development: the dev server's address, for example `http://localhost:5173/`
   - a local preview of the built site, if you use one: for example `http://localhost:4173/app/`
3. Do not use a wildcard that covers more than your own site.

If an address is missing from the list, the sign-in still succeeds at the provider, but the
person lands on the Site URL instead of where they started. On a local machine that looks
like "it sent me to the live site".

## 7. The build values

In `.env.local` (or as build variables on your host), see `.env.example`:

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<the anon / publishable key>
VITE_AUTH_PROVIDERS=google,azure
```

`VITE_AUTH_PROVIDERS` decides which buttons are shown and in which order. Allowed names are
`google` and `azure`; anything else is ignored. Leave it out for both. If you have set up
only one provider so far, list only that one: a button for a provider that is switched off
in Supabase leads to "This way of signing in is not switched on for this site."

Build again after changing any of the three values. They are compiled into the JavaScript.
All three are public. The service-role key is never used and must not appear anywhere.

## 8. What the app does, so you can recognise it

1. "Continue with Google" or "Continue with Microsoft" saves the learner's work, then sends
   the browser to `<project URL>/auth/v1/authorize?provider=google|azure&redirect_to=<workspace
   address>&code_challenge=...` (the PKCE flow). For Microsoft it adds `scopes=email profile`;
   for Google it adds no scopes and relies on Supabase's defaults for that provider.
   This project could confirm from the installed client library that it sends only what is
   written here. Which scopes the Supabase **server** adds by default (`openid` for
   Microsoft; email and profile for Google) could not be confirmed from this repository:
   check the consent screens in section 9.
2. The provider shows its own sign-in and consent screens and returns to the Supabase
   callback address.
3. Supabase returns to the workspace address with `?code=...`. The app exchanges the code
   for a session and removes the code from the address. The person is back at the
   workspace's start address, signed in. No token ever appears in the address.
4. If the person cancels, or the provider or Supabase refuses, the address carries
   `error`, `error_code` and `error_description`. The app reads them, cleans the address,
   opens the Account page and shows one sentence. A cancelled sign-in reads "Sign-in was
   cancelled, so nothing changed. You can try again, or keep learning as a guest."
   Learning as a guest continues either way.

## 9. Test script

Run this on a staging build before launch, in a private window, with the browser's network
panel open. Each line is one check.

Providers

1. The Account page shows "Continue with Google" and "Continue with Microsoft" and no
   email or password field anywhere.
2. Google, new account: the consent screen asks only for name, email address and profile
   picture. After consent the workspace opens signed in; the address has no `code=` left;
   `profiles` has a row with `auth_provider` = `google`, a display name and an `avatar_url`.
3. Google, same account again: signed in without a new consent question, and no second
   `profiles` row.
4. Microsoft with a **personal** account (an outlook.com or hotmail.com address): the
   consent screen asks only to sign you in and read your basic profile; the workspace
   opens signed in; `auth_provider` = `azure`.
5. Microsoft with a **work or school** account from an organisation other than your own:
   the same. (Some organisations forbid their members to consent to outside applications;
   that refusal comes from their administrator and cannot be fixed here.)
6. Neither consent screen mentions mail, calendar, contacts, files or "maintain access to
   data you have given it access to" (that last line would mean `offline_access`).
7. Cancel at the Google screen, and separately at the Microsoft screen: back in the
   workspace on the Account page with the cancelled message, still a guest, and the
   address clean.
8. Switch the Azure provider off in Supabase and press "Continue with Microsoft": the app
   says this way of signing in is not switched on. Switch it back on.
9. Start a sign-in from a deep page such as `#family-decide`: after returning, the app is
   signed in. (It returns to the workspace's start address; this is expected.)
10. Start a sign-in from the local dev server: you return to the local address, not to
    production (section 6).
11. Sign in with Google, sign out, then sign in with a Microsoft account that has the same
    email address. Note what happens: Supabase documents that it links sign-ins that share
    a confirmed email address into one account. Check that the result is what you want to
    tell your learners.

No email, no other way in

12. During all of the above, no email arrived at any of the addresses used, and the Auth
    logs show no mail event.
13. From a terminal, ask the service for an email sign-up directly and confirm it is
    refused. Replace the two placeholders; the address is one you own:

    ```
    curl -s -X POST "<project URL>/auth/v1/signup" \
      -H "apikey: <anon key>" -H "Content-Type: application/json" \
      -d '{"email":"you@example.org","password":"not-a-real-password-1"}'
    ```

    The answer must be an error saying email sign-ups are disabled, and no email arrives.
14. The same for an email link and a password reset: `POST <project URL>/auth/v1/otp` with
    `{"email":"you@example.org"}` and `POST <project URL>/auth/v1/recover` with the same
    body. Both are refused or send nothing. Check the inbox and the Auth logs.
15. `GET <project URL>/auth/v1/settings` with the `apikey` header lists `email: false` and
    `phone: false` under `external`, and `google: true`, `azure: true`.

Then continue with the list in `docs/ACCOUNTS.md`, section 10.

## 10. When something goes wrong

| What the person sees | Likely cause |
|---|---|
| Google: "redirect_uri_mismatch" | The Supabase callback address is missing from, or differs from, the client's authorised redirect URIs (section 2). |
| Microsoft: an error code beginning `AADSTS50011` | The same, in the app registration (section 3). |
| Microsoft: a personal account is told it cannot sign in here | The supported account types leave out personal accounts, or the tenant address in Supabase is not the `common` endpoint (sections 3 and 4). |
| Microsoft sign-in stopped working after months | The client secret expired (section 3, step 5). |
| "This way of signing in is not switched on for this site." | The provider is off in Supabase, or `VITE_AUTH_PROVIDERS` lists one that is not set up. |
| "New accounts are switched off on this site at the moment." | "Allow new users to sign up" is off (section 5). |
| Lands on the live site after signing in locally | The local address is not in the redirect allow-list (section 6). |
| "The sign-in was started in another browser or has expired." | The person finished the sign-in in a different browser or profile from the one that started it, or waited too long. Starting again in one browser fixes it. |
| "Your sign-in provider has not confirmed your email address." | See "Confirming that no email is sent" in section 5. |
| Only Google test users can sign in | The Google consent screen is still in *Testing* (section 2, step 3). |
