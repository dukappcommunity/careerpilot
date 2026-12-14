# CareerPilot build progress

All 5 phases have been built (2026-12-14). The README holds the setup steps, the decisions taken and the known gaps.

## Verified here
- `npm run lint`: 0 errors. The 19 warnings are regex-safety heuristics.
- `npx vitest run`: 105 tests passing. They cover core logic, connectors (recorded fixtures), approval gate, readiness, security fixtures, public SEO and components.
- `npm run test:db`: passing. PGlite runs migrations 0001–0010 plus the seed, then checks RLS isolation, the two-step gate, approval guards, Vault, deletion and lockout.
- `npm run build`: passing. It runs the client build, the SSR bundle and the prerender (7 pages plus 404).
- `npm run check:bundle`: public pages 0.4 KB and fonts 41.6 KB pass. App first load is 164.4 KB, within the 170 KB budget, after the user chose lazy-loaded translations on 2026-12-14.

## Not verified here (no Docker or Deno in this environment)
- Edge Functions have not been executed; they pass `node --check` only. Running the downloaded Deno binary was blocked by the sandbox.
- The Playwright e2e suite needs `supabase start`.
- The LLM eval has not been run, because it costs money.

## Supabase Free plan (user confirmed 2026-12-14)
- 512-dim embeddings, daily `run_retention()`, queue messages deleted, listing matching paged per 100 users, one export kept.
- The lockout hook (Team) and leaked-password protection (Pro) are unavailable. Replaced by the two-step code, Auth rate limits and a browser-side HIBP check.
- Staging: local CLI stack (2 free projects). No backups; projects pause after 7 days idle. README "Running on the Supabase Free plan" has the details.
- Tests now: 109 unit, DB suite incl. retention, lint 0 errors.

## Data model revision (requested 2026-12-14, replaces the 5-day deletion design)
- The database stores users and applications. `opportunities` is a slim, daily-refreshed cache with no descriptions; descriptions are fetched live (`listing-details` function, connector `fetchOne`).
- Applications store `source_key` + `external_id` + a snapshot at creation (trigger). History is kept when a listing leaves the cache.
- Hourly `maintain_listing_cache()`: past-deadline listings are hidden as `expired`; rows leave the cache when gone at the source, unseen for 3 days, or (curated) 30 days past deadline. Inactive listing URLs answer 410.
- Tests: 114 unit, DB suite (cache + history), build, size budget 164.4 KB.

## Hosting and CI (2026-12-14)
- Repo: github.com/dukappcommunity/careerpilot. All commits are by dukappcommunity@gmail.com; the identity hooks block other emails.
- Deployed on Vercel (careerspilot.vercel.app): vercel.json + api/ functions; the Cloudflare files are kept as an alternative.
- CI fixes: branch coverage 78.9% (gate 70%); Lighthouse runs all categories, 100 on all four for the public pages.
- Needs the user: push with a dukappcommunity token; Vercel env vars; a Supabase project. See README "Deployment".

## Remaining spec features (2026-12-14)
- Built: saved-search alerts; match and note reminders; skill-gap insights; tailored resume with diff; daily exchange rates with the rate date shown; support grants; monitoring (AI cost per user, job durations, admin alerts above a 5% error rate). Migration 0013.
- Not built, with reasons (README "Known gaps"): /fr/ and /rw/ pages (need translated content); SMTP/IMAP (Edge Functions block SMTP ports).
- Tests: 142 unit, DB suite, lint 0 errors; all 20 app screens render in Chrome against a mocked backend with no JS errors.

## Open decisions for the user
1. Confirm the extra libraries and that AI crawlers are allowed (README "Decisions").
2. Share images are SVG; social networks need PNG.
3. Kinyarwanda translations, 50+ real eval cases, legal review, Google CASA assessment for reply tracking.
