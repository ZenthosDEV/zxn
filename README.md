# ZXN Work Management

Project management for a game development team. React, TypeScript and Vite on the front end; Supabase for auth, Postgres, realtime and file storage.

## Set up Supabase

1. Create a project at https://supabase.com/dashboard.
2. Open **SQL Editor**, paste all of `supabase/migrations/0001_init.sql`, and run it once. It creates the tables, triggers, security policies, storage buckets and realtime publication. Then do the same with `supabase/migrations/0002_team_roles.sql`, which adds the predefined team roles, and `supabase/migrations/0003_instant_updates.sql`, which publishes work updates without approval, and `supabase/migrations/0004_timelines.sql`, which adds project and work timelines, and `supabase/migrations/0005_admin_access.sql`, which protects the last admin from deletion and approves people who are made admin directly in the database, and `supabase/migrations/0006_members_only_feed.sql`, which limits Live Team Updates to approved members, and `supabase/migrations/0007_archive_projects.sql`, which adds project archiving, and `supabase/migrations/0008_share_every_update.sql`, which shares every new update on the Home Page, and `supabase/migrations/0009_google_sign_in.sql`, which creates profiles for first Google sign-ins.
3. Open **Authentication → URL Configuration**. Set **Site URL** to where the app runs (`http://localhost:5173` for development) and add `<site>/app` to **Redirect URLs**.
4. Run any remaining files in `supabase/migrations` in number order, ending with `0010_google_only_default_admin.sql`.
5. Open **Authentication → Sign In / Providers → Email** and turn it **off**. Removing the form alone does not disable the email sign-up API.

## Turn on Continue with Google

Google is the only way to register or log in. The app asks for basic sign-in only (`openid`, `userinfo.email`, `userinfo.profile`).

1. Open https://console.cloud.google.com/auth and create or pick a project. Under **Branding**, set the app name and support email. Under **Audience**, choose **External**. Publishing is not needed: with only the three basic scopes under **Data Access**, the test-user list does not restrict who can sign in.
2. Under **Clients**, create a client of type **Web application**:
   - **Authorized JavaScript origins**: `http://localhost:5173` and `https://YOUR-DOMAIN`
   - **Authorized redirect URIs**: `https://YOUR-PROJECT.supabase.co/auth/v1/callback` (shown on the Supabase Google provider page)
3. In Supabase, open **Authentication → Sign In / Providers → Google**, turn it on, and paste the client ID and client secret. The secret belongs only there, never in this app or its `.env` files.
4. In **Authentication → URL Configuration**, set **Site URL** to `https://YOUR-DOMAIN` once the site is live, and add these **Redirect URLs**: `http://localhost:5173/app`, `https://YOUR-DOMAIN/app`.

After the first sign-in a member picks their name and team role, then waits for approval. If the address already has an account, Supabase signs into that account, and its profile, role and approval stay the same.

## Configure and run

Copy `.env.example` to `.env` and fill in the values from **Project Settings → API Keys**:

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | Your project URL |
| `VITE_SUPABASE_ANON_KEY` | The publishable (or legacy anon) key |

Never put the secret or `service_role` key in a `VITE_` variable. It bypasses all security and would be visible in the browser.

```
npm install
npm run dev
```

## Set the default admin

Set `ADMIN_EMAIL` and `SUPABASE_SECRET_KEY` in `.env`, then run this once (Node 22 or newer):

```
npm run set-admin
```

That Google account is an approved admin from its first sign-in. If it already had an email/password account, sign in with Google once and run the command again. Also run it after changing `ADMIN_EMAIL`; earlier admins keep their access until you change it in the Admin Panel.

After that, approve members and grant admin access from **Admin Panel → Members**. You can also do it in Supabase: **Table Editor → profiles**, set `role` to `admin` (or `member`). Someone still waiting is approved at the same time; a suspended person also needs `status` set to `approved`. Open sessions pick up the change without signing in again.

## How it behaves

- **Progress** is always completed tasks divided by all tasks. Updates, requests and reports change a task's status; they are never counted themselves, so nothing counts twice.
- **Work updates** set the status of the selected task if it is assigned to the author. Updates appear as soon as they are submitted; no approval is needed. Authors can edit the text, status and sharing later. The server sets the submission time, and editing never changes it. Requesting changes on a "completed" update reopens its task. Requesting changes on a report does not.
- **Timelines:** the database records every status change of a project, task or update in `status_events`; nobody can edit that history. A task keeps its first start time, and completion times are set by the server. Updates linked to a task share its timeline. Durations run from start to completion, with time On Hold shown separately. Admins choose a project's start; without one, duration counts from when it was created. All times are entered and shown in Sri Lanka time.
- **Requests** create one task when accepted, and the two stay in sync from then on.
- **Team roles** (Main Developer, Animator and so on) are chosen after the first sign-in and changed only by admins in **Admin Panel → Members**. They are labels: access still depends only on Admin or Team Member.
- **Archive and delete:** admins use the three-dot menu on a completed project. Archiving keeps every record and can be undone from the **Archived** tab; deleting is permanent and also removes the project's tasks, updates, reports, requests, stories, history and screenshots.
- **Visibility:** every approved member can see the whole workspace. Story drafts are visible to admins only.
- **Home Page:** every new update appears at once. Its author can take it off by editing it. Admins can remove it, and then only an admin can put it back. Signed-in, approved members see the latest shared update from each of the six most recently active members. Earlier updates stay in Project Activity. Visitors can read only the list of projects marked public. Updates from projects not marked public show as "Private project".

## Deploy

`npm run build` writes a static site to `dist/`. Set the two environment variables on your host. Single-page routing is already configured for Vercel (`vercel.json`) and Netlify (`public/_redirects`); other hosts must serve `index.html` for unknown paths.

## Install as an app

Open the site in Edge or Chrome and choose **Install App** on the Home Page. The button shows only when the browser can install the app and it is not installed yet. Installing needs HTTPS, except on `localhost`. An app installed from `localhost` opens only while `npm run dev` is running, and it is separate from one installed from your hosted address.

The service worker (`public/sw.js`) stores only the offline page and its logo. Pages, sign-ins and Supabase data always come from the network and are never cached by it.

## Tests

- `npm test` runs the real migrations in an embedded Postgres and checks permissions, syncing, privacy and timelines.
- `npm run test:server` and `npm run dev:test` (in two terminals) run the app at http://localhost:5174 against an in-memory stand-in for Supabase. It is for local testing only and loses its data when stopped.

## Layout

- `supabase/migrations/` database schema and security
- `src/lib/` Supabase client, auth, shared live data, helpers
- `src/components/` shared UI, forms, navigation, task and update components
- `src/pages/` public pages; `src/pages/app/` workspace sections and Admin Panel
- `tests/` schema tests and the local test server
