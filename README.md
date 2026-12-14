# CareerPilot

Finds remote/online jobs and funded scholarships worldwide, matches them to each user with explained scores, and helps the user apply, **with the user in control of every submission**.

```
src/                      React 19 SPA (plain JS) — signed-in app under /app, auth screens
  App.jsx                 main entry + router (React Router), route guards, lazy routes
  features/               profile · opportunities · matches · applications · email · dashboard · admin · settings · auth
  hooks/                  one TanStack Query hook module per resource (useMatches, useApplications, useOpportunities…)
  schemas/                Zod schemas (re-exported from the shared core: the Edge Functions re-check the same rules)
  public/                 public website: same React components rendered at build time and at the edge
  styles/tokens.css       design tokens (light + dark)
api/                      Vercel Functions: server-rendered /jobs, /scholarships, /guides, sitemaps, share images
functions/                Cloudflare Pages Functions (same handlers, in functions/_lib/public-handlers.js)
supabase/
  migrations/             every table, index, RLS policy, function, trigger, queue and cron job (numbered)
  seed.sql                local development seed (sources disabled until a terms review; demo listings)
  functions/              Edge Functions (one folder each) + _shared/
    _shared/core/         pure JS shared with the browser: scoring, readiness, approval gate, dedupe, scam flags…
    _shared/connectors/   one module per source (greenhouse, lever, remotive, manual) implementing the connector contract
    _shared/jobs/         job logic (ingest, match, applications, notify, verify) — portable to a Node worker later
    _shared/prompts/      versioned LLM prompts
tests/                    unit (Vitest + RTL), db (PGlite: migrations + RLS), e2e (Playwright), eval (LLM), fixtures
```

## Non-negotiable principles → where they are enforced

| Principle | Enforcement |
|---|---|
| No action without permission | `approvals` rows are written only by Edge Functions; `applications_guard` trigger blocks users from setting `approved`/`submitted` on API/email routes; `gate()` in `_shared/core/approval.js` requires an unused approval whose **payload hash** matches exactly, or an active standing rule. New users default to `approve_each`. |
| Narrow, visible standing rules | `automation_rules.scope` (types, routes, min score ≥ 70, sources, categories, one resume version), daily cap ≤ 20; shown on the dashboard; one **Pause all** switch (`users.automation_paused`). Rules never send unreviewed AI text. |
| Show before send | Review page renders the exact fields, files and text; the client sends the hash of what it showed; the server recomputes and refuses on mismatch (`stale_preview`). Any edit clears the approval (DB trigger). |
| Respect platform terms | Official APIs/feeds only; `sources` cannot be enabled without `tos_url` + `tos_reviewed_at` (DB constraint); robots.txt checked for link checks and curation fetches; 401/403 stop a run (never bypassed); no LinkedIn/Indeed/Glassdoor connectors; no headless form filling. |
| Accuracy over volume | Prompts restate only profile facts and return `facts_used`; LLM may not introduce an application email absent from the listing text; unverifiable fields flagged; guided steps never invented ("Check the portal for additional questions"). |
| Least access | `gmail.send` + `gmail.compose` (reply tracking is a separate opt-in); Outlook `Mail.Send` + `Mail.ReadWrite`; refresh tokens in **Supabase Vault** only. |
| Everything is logged | Append-only `audit_log` (trigger) with approver, time, payload hash, destination, fields, files; viewable and exportable in **Activity log**. |
| Fail closed | Missing items → `needs_information` with a checklist; unknown outcomes → `needs_check`, never resubmitted; failed sends → `send_manually` with a ready-to-send draft. |

## Local development

Requirements: Node 22+, Docker (for the Supabase CLI).

```bash
npm install
cp .env.example .env                       # then fill from `npx supabase status`
cp supabase/functions/.env.example supabase/functions/.env
npx supabase start                         # Postgres + Auth + Storage + Realtime + Edge runtime, applies migrations + seed
npx supabase functions serve --env-file supabase/functions/.env
npm run dev                                # http://localhost:5173  (app at /app, public pages served by `npm run preview`)
```

Make yourself an admin (admins must also enrol an authenticator app):

```sql
update public.users set role = 'admin' where email = 'you@example.com';
```

### Scheduled jobs (pg_cron → Edge Functions)

Migrations schedule `process-queue` (every minute), one staggered `ingest-source` job per enabled source (daily, default 02:00 UTC), `verify-listings` (daily), `send-notifications` (hourly), `email-replies` (every 30 min), `daily-matching`, deadline sweeps and clean-ups. They call functions through `public.call_function()`, which reads two Vault secrets. Set them once per project:

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<same value as CRON_SECRET>', 'cron_secret');
```

### Supabase Auth settings (per project)

- Email: **Confirm email** on. Leaked-password protection is Pro-only; on Free the app checks new passwords against Have I Been Pwned itself (see below).
- Rate limits (Authentication → Rate Limits, available on Free): keep sign-in attempts per IP low (e.g. 30 per 5 minutes).
- Hooks → Password verification attempt → `public.hook_password_verification_attempt` (5 failures → 15-minute lockout). **Team/Enterprise only**: skip on Free; the migration is harmless.
- Multi-factor: TOTP enabled. Admin screens and admin rows require `aal2` (enforced in RLS via `is_admin()`).
- Providers: Google and **LinkedIn (OIDC)**. Redirect URL: `https://<site>/auth/callback`.
- SMTP: Resend (same provider as Basai) so confirmation and reset emails come from your domain.
- Two-step email check: after a password sign-in, the session cannot read user data until the 6-digit code is verified (`session_ok()` in every RLS policy). OAuth and MFA sessions skip it.

## Reminders, insights and monitoring

- **Saved-search alerts**: instant (hourly), daily at the user's digest hour, or weekly on Mondays. They list only listings first seen since the last alert.
- **Reminders**: "remind me in 3 days" on matches, follow-up notes when due, and interview notes 24 hours ahead.
- **Skill-gap insights** (Home and Profile): the skills your matches ask for most that your profile lacks, each with a free learning resource.
- **Tailored resume** (review and guided pages): your own profile reordered for the listing, with a diff and Print / save as PDF. Nothing is added or reworded; tests check this.
- **Pay in your currency**: exchange rates update daily from ExchangeRate-API's open-access endpoint (attribution shown), and the rate date appears next to converted pay.
- **Support access**: users grant time-limited access (1 hour to 3 days, revocable) in Privacy & data. Admins see documents only under an active grant; each viewing is logged in the user's activity log and the user is notified.
- **Monitoring** (Admin → Health): AI cost (total, per active user, background jobs, top users) from recorded token counts only, never prompts or outputs. It also shows scheduled-job durations against the 150 s Edge Function limit, errors and the submission error rate. Admins are alerted when the submission error rate passes 5% (at least 10 sends in 24 hours) or a job nears the time limit.

## Data model: user and application records; listings are a cache

The database is a **user and application management system**, not a repository of every job and scholarship. Migration `0012_listing_cache.sql`; tested in `tests/db/migrations.test.mjs`.

| Data | Where it lives | How long |
|---|---|---|
| Users, profiles, documents, preferences, answer bank, consents | Database / private storage | Until the user deletes their account |
| **Applications**: user ID, **source ID of the opportunity** (`source_key` + `external_id`), status, dates, payload, files, approvals, notes, email history | Database | Permanent history; kept when the opportunity expires or disappears |
| Saved opportunities | `matches` row with `state = 'saved'` + small snapshot | Until the user removes it |
| **Listing cache** (`opportunities`): compact fields for cards, filters, matching and SEO key facts. **No descriptions**, no copied company profiles | Database, refreshed daily from the sources | While the source lists it; leaves after 3 days unseen. Curated scholarships: until 30 days after the deadline |
| Full descriptions | **Not stored.** Fetched live from the source when a listing is opened (`listing-details` Edge Function) | 15 minutes in the browser's memory only |
| Match scores | Database (computed, regenerable) | Removed with the cache row; capped at 300 per user |

How it behaves:
- **Fresh data.** Ingestion runs daily per source and refreshes every cached row it still sees. A listing the source stops listing is closed and leaves the cache within the hour. Opening a listing fetches the current description live, and a listing found gone at that moment is closed immediately. A dead application link (404) found by the daily link check closes it too.
- **Expired listings are never shown as active.** Once the deadline passes, the hourly maintenance marks the listing `expired`. It disappears from search, matches and public pages, and its public URL answers 410 Gone. Nothing user-related is deleted.
- **Application history.** When an application is created, the database records the source ID and a small snapshot (title, organisation, deadline, links, pay or funding). The application page first shows the cached listing. If it has left the cache, the page asks the original source live: "still listed", "no longer available", or "can't check automatically". In every case it falls back to the user's own record. Users can't edit the snapshot or source ID.
- **Status names.** "Incomplete" = needs information; "Pending your review" = ready for review; "Submitted", "Expired", and so on.
- **Sources without a per-item endpoint.** Remotive allows only 4 calls a day, and curated scholarships have no feed. For these the app shows the cached key facts and links to the original page for the full description.

## Running on the Supabase Free plan

CareerPilot is set up to run on Free. What that means, and what was adapted:

| Free-plan limit | How CareerPilot fits it |
|---|---|
| 500 MB database | Listings are a slim cache with no descriptions (see "Data model"); 512-dimension embeddings; unsaved match scores capped at 300 per user; old notifications, runs and caches pruned daily; queue messages deleted, not archived. Admin → Health shows the database size against 500 MB. |
| 1 GB storage | Documents ≤ 10 MB each; only the newest data export is kept per user. |
| Edge Functions: 2 s CPU, 150 s wall clock, 256 MB | Queue worker takes small batches within a 45 s budget; a new listing is matched against users in pages of 100 (one queue message each); exports store PDFs without recompressing. |
| 500,000 function invocations / month | Scheduled jobs use about 46,000 / month (queue worker every minute ≈ 43,200; notifications hourly; reply tracking every 30 min; daily ingestion and verification), leaving ~450,000 for users. |
| Password lockout hook and leaked-password protection are paid features | Two-step email code after every password sign-in (a guessed or leaked password alone reaches no data), Auth's per-IP rate limits, code entry limited to 5 tries per code and 10 per 15 minutes, and a browser-side Have I Been Pwned check on sign-up and password change (only a 5-character hash prefix leaves the device). |
| 2 free projects (paused projects excluded) | Use one free project for production and the local Supabase CLI stack as staging. If Basai already uses a free project, there is no room for a hosted staging project on Free. |
| Projects pause after 7 days without activity | Real traffic keeps it active. For launch, plan Pro ($25/month) to avoid pausing and to get daily backups. |
| No automatic backups | Run `npx supabase db dump` on a schedule you control and store the dump encrypted (it contains personal data). |
| Edge Function count | 21 functions (well within the limit). |

Upgrade to Pro when you need: no pausing, daily backups, leaked-password protection, the lockout hook (Team), more database space or higher function limits.

## Deployment

**Supabase** — a project separate from Basai's (on Free: production in Supabase, staging on the local CLI stack; see above):

```bash
npx supabase link --project-ref <ref>
npx supabase db push
npx supabase secrets set --env-file supabase/functions/.env   # production values
npx supabase functions deploy
```

**Vercel (current host: `careerspilot.vercel.app`)**: import the GitHub repo. `vercel.json` sets the build (`npm run build`, output `dist`), serves the app shell for `/app/*` and the auth screens, and routes `/jobs`, `/scholarships`, `/guides`, the sitemaps and `/og/*` share images to the functions in `api/`. Responses are cached on Vercel's CDN with `s-maxage` + `stale-while-revalidate`. It also sets HSTS, CSP and the other security headers.

Set these in Vercel → Project → Settings → Environment Variables:

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | the project's publishable key (`sb_publishable_…`); the legacy `VITE_SUPABASE_ANON_KEY` also works |
| `VITE_SITE_URL` | `https://careerspilot.vercel.app` (or your custom domain) |
| `VITE_SENTRY_DSN` | optional |

The functions in `api/` read the same `VITE_SUPABASE_*` variables (either key name). In Supabase, set the Edge Function secrets `SITE_URL` and `ALLOWED_ORIGINS` to the same site address, and add `https://careerspilot.vercel.app/**` to Auth → URL Configuration → Redirect URLs.

**Cloudflare Pages (alternative, as in the original spec)**: build command `npm run build`, output `dist`, Functions directory `functions`. `public/_headers` and `public/_redirects` hold the same headers and routes. Both hosts share the same renderer and handlers (`functions/_lib/public-handlers.js`).

Build pipeline: `vite build` (app + public template) → `vite build --ssr src/public/entry-server.jsx` (shared renderer, into `functions/_lib/ssr`) → `scripts/prerender.mjs` (static pages to HTML).

## Connectors (built first)

| Source | Access method | Terms notes | Apply route |
|---|---|---|---|
| Greenhouse job boards (`greenhouse`) | Official public Job Board API (GET) | Public listings API. Candidate POST needs the **employer's** API key | Link-out (manual guidance). API apply only when the employer authorises us: `config.apply_api_authorized` + secret named in `config.apply_key_secret` |
| Lever postings (`lever`) | Official public Postings API (GET) | Same as above for applying | Link-out; API only if authorised |
| Remotive (`remotive`) | Official public API | Link back + credit Remotive; ≤ 4 calls/day; **must not pass jobs to third parties incl. Google Jobs** → no JobPosting markup (`allow_structured_data = false`); never gate listings behind sign-up | Link-out |
| Scholarship curation (`manual`) | Admin adds official programme URL; fetched once if robots.txt allows; LLM extraction; **human approval** before publication | Per programme | Email when the listing asks for it, otherwise guided |

Sources are seeded **disabled**: an admin records the terms URL and review date (Admin → Sources) before enabling. Contract tests use responses recorded from the live APIs on 2026-12-14 (`tests/fixtures`).

## Testing

```bash
npm run lint            # ESLint + eslint-plugin-security + jsx-a11y; dangerouslySetInnerHTML banned
npm test                # Vitest unit/component tests + PGlite database tests (migrations, RLS, guards, lockout)
npm run test:e2e        # Playwright against the local stack (needs SUPABASE_SERVICE_ROLE_KEY from `supabase status`)
npm run build && npm run check:bundle   # bundle budgets (fails when exceeded)
npm run eval            # LLM evaluation set — calls the Claude API (costs money)
```

## GitHub accounts and commit identity

The repository is owned by the **`dukappcommunity`** GitHub account, and all commits are made under it. The tooling also supports an optional secondary account, but it is currently disabled: no secondary email is configured, so only the primary account can commit. Email addresses are stored in each clone's local Git config, not in tracked files.

```bash
scripts/git-identity.sh setup <primary-email> <secondary-email> ["Display Name"]   # once per clone
scripts/git-identity.sh secondary    # commit as the secondary account
scripts/git-identity.sh primary      # back to the default
scripts/git-identity.sh status
```

`setup` makes the primary account the clone's default `user.email` and enables the versioned hooks in `.githooks/`:
- **pre-commit** refuses a commit whose author or committer is not one of the two accounts, and says when the secondary account is being used.
- **pre-push** refuses to push any new commit recorded under another identity. Commits already on GitHub are left as they are.

The commit identity (above) is separate from the account that authenticates the push, which comes from your credential helper. Set the remote with the account's username so pushes authenticate as `dukappcommunity`: `git remote set-url origin https://dukappcommunity@github.com/dukappcommunity/careerpilot.git`.

## Decisions made while building (please confirm)

1. **Stack vs. Basai.** The spec describes Basai as plain JS + Cloudflare Pages without Tailwind; the actual Basai repo is a TypeScript Turbo monorepo on Vercel with Tailwind v4. CareerPilot follows the spec's explicit rules (plain JS, single Vite app, plain CSS, Cloudflare Pages) and reuses Basai's real patterns (numbered migrations, Resend, PGlite DB tests, lockout hook, MFA for admins).
2. **Libraries added beyond the spec's list** (each small, all removable): `react-markdown` (listing descriptions in the app, raw HTML disabled), `@tanstack/react-query-persist-client` + `@tanstack/query-async-storage-persister` + `idb-keyval` (IndexedDB cache for repeat visits), `@fontsource/dm-sans` (dev only: source of the self-hosted woff2 files), `@anthropic-ai/sdk` (dev only: eval runner; Edge Functions import it via the Deno import map), `fflate` (Edge Functions: DOCX text, data-export ZIP). **Not added:** `vite-react-ssg` (replaced by a 30-line prerender script using Vite's own SSR build, so one renderer serves build + edge) and `web-vitals` (awaiting confirmation; Cloudflare Web Analytics reports Core Web Vitals).
3. **AI crawlers** (GPTBot, OAI-SearchBot, ClaudeBot, PerplexityBot, Google-Extended) are allowed on public pages in `robots.txt`, as the spec proposes. Confirm.
4. **Public pages ship no JavaScript.** React 19's `react-dom` alone is ~60 KB gzipped, which exceeds the 70 KB public budget once page code is added, and these pages need no interactivity (search is a GET form). The same React components still render at build time and on the edge. Public first load: **0.4 KB JS**.
5. **Model:** `claude-opus-5-5` (configurable with `LLM_MODEL`), structured outputs + Zod re-validation, server-side refusal fallbacks enabled. Embeddings: Voyage `voyage-3.5` (1024 dims); without a key, a deterministic hashed embedding is used for development only.

## Known gaps, infeasible items and alternatives

- **App first-load JS: 164.4 KB gz (budget 170 KB).** React 19 (67.7) and `@supabase/supabase-js` (58.8) take most of it. To fit, i18next loads right after first paint: the shell renders English from `en.json` for that moment, and route chunks wait for i18next.
- **Malware scanning:** no scanner runs inside Edge Functions. Uploads get structural checks (real file type by magic bytes, PDF JavaScript/launch/embedded files, DOCX macros/OLE/external templates); set `CLAMAV_URL` to a self-hosted ClamAV REST service for signature scanning. User files are deliberately never sent to public services like VirusTotal.
- **Gmail reply tracking** needs `gmail.readonly` (a restricted scope → Google app verification + annual CASA security assessment). Gmail has no thread-limited scope, so the code only ever fetches threads CareerPilot started. Plan the assessment before launch or keep reply tracking Outlook-only.
- **Apply APIs** (Greenhouse/Lever POST) require each employer's own key; without employer authorisation those listings use the manual guided route. No browser automation is built.
- **Per-listing share images** are generated as SVG (`/og/<slug>`); Facebook, X and LinkedIn require PNG/JPEG. Alternative: render PNG at the edge with `workers-og` (new dependency) or pre-render images in the ingestion job.
- **Kinyarwanda** translation file is in place but empty (falls back to English) — needs a native translator. French is translated.
- **`/fr/` and `/rw/` public pages with `hreflang`**: the spec adds these *once translated pages exist*. Public pages are English only; translating the privacy policy and terms needs a professional or legal review.
- **SMTP/IMAP for other email providers** (optional in the spec): not built. Supabase Edge Functions block outbound SMTP ports 25 and 587. Users without Gmail or Outlook get the ready-to-send copy.
- **LLM evaluation set:** runner and format are ready with 3 synthetic cases; the 50+ real, consented, anonymised resumes and listings must be collected.
- **Edge Functions were not executed in this environment** (no Docker / Deno here): they pass a syntax check and share fully unit-tested core logic; run `supabase functions serve` and the e2e suite before release.
- **Legal:** privacy policy and terms are plain-language drafts — have a lawyer review them and the automation model before public launch. Sign a DPA with Anthropic and Voyage.

## Phases

1. Foundation — auth (email + 2-step code, Google, LinkedIn, TOTP), onboarding, resume parsing with review, portfolio links, preferences, answer bank, documents, audit log, export/delete. ✅
2. Discovery & matching — connector framework, Greenhouse/Lever/Remotive + scholarship curation, daily pipeline, dedupe, matching with explanations, matches UI, digest email. ✅
3. Manual guidance & tracking — guided pages, board, calendar + .ics feed, reminders, mark as submitted. ✅
4. Email applications — Gmail/Outlook OAuth, drafting, approval gate, sending, manual fallback, opt-in reply tracking. ✅
5. Automated submissions — readiness checks, authorised apply-API integration, standing rules with caps, failure handling. ✅ (needs employer authorisation per source)
