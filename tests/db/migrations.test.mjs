// Applies every migration + the seed to an in-memory Postgres (PGlite) with Supabase's auth/vault schemas stubbed,
// then checks RLS (user A can never read user B's data), the two-step session gate and the approval guards.
//   node tests/db/migrations.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite({ extensions: { vector } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth; create schema extensions; create schema vault;
  grant usage on schema extensions to anon, authenticated, service_role;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object(
      'aal', coalesce(nullif(current_setting('request.jwt.claim.aal', true), ''), 'aal1'),
      'session_id', nullif(current_setting('request.jwt.claim.session_id', true), ''),
      'amr', coalesce(nullif(current_setting('request.jwt.claim.amr', true), ''), '[]')::jsonb) $$;
  create table vault.secrets (id uuid primary key default gen_random_uuid(), name text, secret text, description text);
  create view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
  create function vault.create_secret(s text, n text, d text default null) returns uuid language sql as $$ insert into vault.secrets (secret, name, description) values (s, n, d) returning id $$;
  create function vault.update_secret(i uuid, s text) returns void language sql as $$ update vault.secrets set secret = s where id = i $$;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
`);

process.on('unhandledRejection', (e) => { console.error('✗', e.message, e.detail ?? '', e.position ? `(position ${e.position})` : ''); process.exit(1); });
const dir = 'supabase/migrations';
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(`${dir}/${f}`, 'utf8'));
    console.log(`✓ ${f}`);
  } catch (e) {
    console.error(`✗ ${f}: ${e.message}`);
    process.exit(1);
  }
}
await db.exec(readFileSync('supabase/seed.sql', 'utf8'));
console.log('✓ seed.sql');

const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const all = async (sql, params) => (await db.query(sql, params)).rows;

/** Run fn as a role with JWT claims. Default: a fully signed-in (code-verified) password session. */
const as = async (uid, fn, { role = 'authenticated', aal = 'aal1', session = sessions.get(uid), amr = '[{"method":"password"}]' } = {}) => {
  await db.exec(`set role ${role};
    select set_config('request.jwt.claim.sub', '${uid ?? ''}', false), set_config('request.jwt.claim.aal', '${aal}', false),
           set_config('request.jwt.claim.session_id', '${session ?? ''}', false), set_config('request.jwt.claim.amr', '${amr}', false);`);
  try {
    return await fn();
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.session_id', '', false), set_config('request.jwt.claim.amr', '', false), set_config('request.jwt.claim.aal', '', false);`);
  }
};
const denied = (p, re = /permission denied|row-level security|violates|append-only|set by the approval gate|read-only|computed by the system/i) => assert.rejects(p, re);
const sessions = new Map();
const newUser = async (email, meta = {}) => {
  const id = (await one(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, meta])).id;
  const sid = crypto.randomUUID();
  await db.query(`insert into public.verified_sessions (session_id, user_id) values ($1, $2)`, [sid, id]);
  sessions.set(id, sid);
  return id;
};

// ----------------------------------------------------------------------------- accounts
const a = await newUser('aline@example.com', { full_name: 'Aline', role: 'admin' });
const b = await newUser('bob@example.com');
assert.equal((await one('select role from public.users where id = $1', [a])).role, 'user', 'metadata can never grant a role');
assert.ok(await one('select 1 x from public.preferences where user_id = $1', [a]), 'preferences row created');
assert.ok(await one('select 1 x from public.profiles where user_id = $1', [a]), 'profile row created');
await denied(as(a, () => db.query(`update public.users set role = 'admin' where id = $1`, [a])));
console.log('✓ sign-up creates rows; roles cannot be self-granted');

// ----------------------------------------------------------------------------- two-step session gate
await as(a, () => db.query(`update public.profiles set headline = 'Data analyst' where user_id = $1`, [a]));
const unverified = crypto.randomUUID();
assert.equal((await as(a, () => all('select * from public.profiles'), { session: unverified })).length, 0, 'unverified password session sees nothing');
assert.equal((await as(a, () => all('select id from public.users'), { session: unverified })).length, 1, 'but can read its own users row (to show the code screen)');
assert.equal((await as(a, () => all('select * from public.profiles'), { session: unverified, amr: '[{"method":"oauth"}]' })).length, 1, 'OAuth sessions skip the email code');
assert.equal((await as(a, () => all('select * from public.profiles'), { session: unverified, aal: 'aal2' })).length, 1, 'MFA sessions skip the email code');
assert.equal((await as(a, () => all('select * from public.profiles'))).length, 1, 'verified session sees own profile');
console.log('✓ two-step email gate enforced in RLS');

// ----------------------------------------------------------------------------- isolation (user A can never read user B's data)
const job = (await one(`select id from public.opportunities where slug like 'demo-frontend%'`)).id;
const sch = (await one(`select id from public.opportunities where type = 'scholarship' limit 1`)).id;
await as(b, () => db.query(`insert into public.documents (user_id, type, file_name, storage_key, mime, size_bytes) values ($1, 'resume', 'cv.pdf', $2, 'application/pdf', 1000)`, [b, `${b}/cv.pdf`]));
await as(b, () => db.query(`insert into public.answer_bank (user_id, question_key, answer) values ($1, 'phone', '+250788000000')`, [b]));
const bApp = (await as(b, () => one(`insert into public.applications (user_id, opportunity_id, route) values ($1, $2, 'email') returning id`, [b, job]))).id;
await db.query(`insert into public.matches (user_id, opportunity_id, score) values ($1, $2, 88), ($3, $2, 70)`, [b, job, a]);
await db.query(`insert into public.audit_log (user_id, actor, action) values ($1, 'system', 'test')`, [b]);

for (const t of ['profiles', 'documents', 'answer_bank', 'applications', 'matches', 'preferences', 'audit_log', 'approvals', 'notifications', 'email_accounts']) {
  const rows = await as(a, () => all(`select user_id from public.${t}`));
  assert.ok(rows.every((r) => r.user_id === a), `${t}: user A sees only their own rows`);
}
assert.equal((await as(a, () => all('select id from public.users'))).length, 1, 'users: only own row');
await as(a, () => db.query(`update public.applications set status = 'withdrawn' where id = $1`, [bApp]));
assert.equal((await one('select status from public.applications where id = $1', [bApp])).status, 'saved', 'cannot update another user\'s application');
await denied(as(a, () => db.query(`insert into public.documents (user_id, type, file_name, storage_key, mime, size_bytes) values ($1, 'resume', 'x.pdf', 'x', 'application/pdf', 10)`, [b])));
const anonProfiles = await as(null, () => all('select * from public.profiles'), { role: 'anon' }).catch((e) => (/permission denied/.test(e.message) ? [] : Promise.reject(e)));
assert.equal(anonProfiles.length, 0, 'anon sees no profiles');
console.log('✓ RLS isolation across users and anon');

// ----------------------------------------------------------------------------- approval guards
await denied(as(b, () => db.query(`insert into public.approvals (application_id, user_id, payload_hash) values ($1, $2, 'x')`, [bApp, b])));
await denied(as(b, () => db.query(`update public.applications set status = 'approved' where id = $1`, [bApp])));
await denied(as(b, () => db.query(`update public.applications set status = 'submitted' where id = $1`, [bApp])), /approval gate/);
await denied(as(b, () => db.query(`update public.applications set payload_hash = 'abc' where id = $1`, [bApp])));
await denied(as(b, () => db.query(`insert into public.applications (user_id, opportunity_id, route, status) values ($1, $2, 'email', 'approved')`, [b, sch])));
// Service role approves; any user edit of the payload then invalidates the approval hash.
await db.query(`update public.applications set status = 'approved', payload_hash = 'h1', payload = '{"email":{"to":"jobs@example.com"}}' where id = $1`, [bApp]);
await as(b, () => db.query(`update public.applications set payload = '{"email":{"to":"else@example.com"}}' where id = $1`, [bApp]));
const after = await one('select status, payload_hash from public.applications where id = $1', [bApp]);
assert.deepEqual(after, { status: 'ready_for_review', payload_hash: null }, 'editing the payload drops the approval');
// Manual route: the user marks it submitted themselves.
const manual = (await as(b, () => one(`insert into public.applications (user_id, opportunity_id, route) values ($1, $2, 'manual') returning id`, [b, sch]))).id;
await as(b, () => db.query(`update public.applications set status = 'submitted', confirmation = 'ABC-1' where id = $1`, [manual]));
assert.ok((await one('select submitted_at from public.applications where id = $1', [manual])).submitted_at, 'manual submission recorded with date');
console.log('✓ approvals only via service role; payload edits invalidate approvals; manual "mark as submitted" works');

// ----------------------------------------------------------------------------- matches, audit, answer bank
await as(b, () => db.query(`update public.matches set state = 'saved' where user_id = $1`, [b]));
await denied(as(b, () => db.query(`update public.matches set score = 100 where user_id = $1`, [b])));
await denied(db.query(`update public.audit_log set action = 'x'`));
await denied(db.query(`delete from public.audit_log`));
await as(b, () => db.query(`select public.log_action('application.marked_submitted', $1, '{}')`, [manual]));
assert.equal((await one(`select actor from public.audit_log where action = 'application.marked_submitted'`)).actor, 'user');
await as(b, () => db.query(`insert into public.answer_bank (user_id, question_key, answer) values ($1, 'disability', 'no')`, [b]));
assert.equal((await one(`select is_sensitive from public.answer_bank where question_key = 'disability'`)).is_sensitive, true, 'sensitive keys are always flagged');
console.log('✓ match scores read-only, audit log append-only, sensitive answers flagged');

// ----------------------------------------------------------------------------- listings & sources
await db.query(`update public.opportunities set status = 'flagged' where slug like 'demo-product-designer%'`);
const publicRows = await as(null, () => all(`select slug, status from public.public_opportunities`), { role: 'anon' });
assert.ok(publicRows.length >= 4 && publicRows.every((r) => r.status !== 'flagged'), 'anon sees published listings, never flagged ones');
await denied(as(null, () => db.query(`select email from public.users`), { role: 'anon' }));
await denied(db.query(`update public.sources set enabled = true where key = 'remotive'`), /sources_reviewed_before_enable/);
await db.query(`update public.sources set tos_reviewed_at = '2026-12-14', enabled = true where key = 'remotive'`);
assert.equal((await one(`select allow_structured_data from public.sources where key = 'remotive'`)).allow_structured_data, false, 'Remotive: no JobPosting markup');
console.log('✓ public listings, flagged hidden, sources need a terms review before enabling');

// ----------------------------------------------------------------------------- RPCs
const search = await as(null, () => all(`select * from public.search_opportunities('{"type":"job","q":"analyst"}')`), { role: 'anon' });
assert.equal(search[0].slug.startsWith('demo-senior-data-analyst'), true, 'full-text search works for anon');
const mine = await as(b, () => all(`select slug, score from public.search_opportunities('{"type":"job","min_score":80}')`));
assert.deepEqual(mine.map((r) => r.score), [88], 'signed-in search shows own match scores and filters by score');
const summary = (await as(b, () => one(`select public.dashboard_summary() s`))).s;
assert.equal(summary.submitted_all, 1);
assert.equal(summary.by_month.length, 12);
await denied(as(b, () => db.query(`select public.match_candidates($1, 'job', 10)`, [b])));
await db.query(`select public.store_email_token(null, 'x')`).catch(() => null);
const acct = (await one(`insert into public.email_accounts (user_id, provider, address) values ($1, 'gmail', 'bob@gmail.com') returning id`, [b])).id;
await db.query(`select public.store_email_token($1, 'refresh-123')`, [acct]);
assert.equal((await one(`select public.read_email_token($1) t`, [acct])).t, 'refresh-123');
assert.equal((await one(`select refresh_token_secret_id is not null ok from public.email_accounts where id = $1`, [acct])).ok, true, 'token stored in Vault, not in the row');
await denied(as(b, () => db.query(`select public.read_email_token($1)`, [acct])));
await db.query(`select public.delete_email_token($1)`, [acct]);
assert.equal((await one(`select status from public.email_accounts where id = $1`, [acct])).status, 'revoked');
const sweep = (await one(`select public.sweep_deadlines() r`)).r;
assert.ok('expired' in sweep);
console.log('✓ search, dashboard summary, Vault token helpers, deadline sweep');

// ----------------------------------------------------------------------------- account deletion
await db.query(`delete from auth.users where id = $1`, [b]);
assert.equal(Number((await one(`select count(*) n from public.applications where user_id = $1`, [b])).n), 0, 'deleting the account removes the user data');
assert.equal(Number((await one(`select count(*) n from public.audit_log where user_id is null and action = 'test'`)).n), 1, 'audit entries are kept, unlinked');
console.log('✓ account deletion cascades; audit log kept without the user link');

// ----------------------------------------------------------------------------- lockout hook (runs after the main suite)
{
  const u = await newUser('lock@example.com');
  for (let i = 0; i < 4; i++) assert.equal((await one(`select public.hook_password_verification_attempt($1) r`, [{ user_id: u, valid: false }])).r.decision, 'continue');
  assert.equal((await one(`select public.hook_password_verification_attempt($1) r`, [{ user_id: u, valid: false }])).r.decision, 'reject', '5th failure locks');
  assert.equal((await one(`select public.hook_password_verification_attempt($1) r`, [{ user_id: u, valid: true }])).r.decision, 'reject', 'locked even with the right password');
  await denied(as(u, () => db.query(`update public.users set locked_until = null where id = $1`, [u])));
  console.log('✓ 5 failed sign-ins lock the account for 15 minutes; users cannot unlock themselves');
}
{
  const r = (await one(`select public.run_retention() r`)).r;
  assert.ok('matches_over_cap' in r);
  assert.ok(Number((await one(`select public.database_size_mb() mb`)).mb) > 0);
  console.log('✓ retention job and database size check run');
}
// ----------------------------------------------------------------------------- listing cache + application history
{
  const owner = await newUser('cache@example.com');
  const other = await newUser('cache2@example.com');
  const gh = (await one(`insert into public.sources (key, connector, name, type, access_method, config) values ('greenhouse:acme', 'greenhouse', 'Acme board', 'job', 'official_api', '{"board":"acme"}') returning id`)).id;
  const cur = (await one(`select id from public.sources where key = 'curation:scholarships'`)).id;
  const mk = async (slug, { deadline = 'null', status = 'open', ttl = "now() + interval '3 days'", source = gh, type = 'job' } = {}) =>
    (await one(`insert into public.opportunities (type, slug, external_id, title, organization, source_id, deadline, status, cache_expires_at)
                values ($1, $2, $2, $2, 'Acme', $3, ${deadline}, $4, ${ttl}) returning id`, [type, slug, source, status])).id;

  const active = await mk('ext-active', { deadline: "now() + interval '20 days'" });
  const noDeadline = await mk('ext-no-deadline');
  const pastStillListed = await mk('ext-past-deadline', { deadline: "now() - interval '2 days'" });
  const removedAtSource = await mk('ext-removed', { status: 'closed', ttl: 'now()' });
  const notSeen = await mk('ext-not-seen', { ttl: "now() - interval '1 hour'" });
  const curatedRecent = await mk('sch-recent', { source: cur, type: 'scholarship', ttl: 'null', deadline: "now() - interval '10 days'" });
  const curatedOld = await mk('sch-old', { source: cur, type: 'scholarship', ttl: 'null', deadline: "now() - interval '40 days'" });

  // Applications record the ORIGINAL SOURCE ID and a snapshot as soon as they are created.
  const sent = (await as(owner, () => one(`insert into public.applications (user_id, opportunity_id, route) values ($1, $2, 'manual') returning id`, [owner, removedAtSource]))).id;
  let a = await one(`select source_key, external_id, opportunity_snapshot s from public.applications where id = $1`, [sent]);
  assert.deepEqual([a.source_key, a.external_id, a.s.title], ['greenhouse:acme', 'ext-removed', 'ext-removed'], 'source ID + snapshot captured at creation');
  assert.equal(a.s.description_md, undefined, 'no descriptions are copied');
  await as(owner, () => db.query(`update public.applications set status = 'submitted', confirmation = 'R-9' where id = $1`, [sent]));
  await db.query(`insert into public.application_notes (application_id, user_id, body) values ($1, $2, 'note')`, [sent, owner]);
  const draft = (await as(owner, () => one(`insert into public.applications (user_id, opportunity_id, route) values ($1, $2, 'email') returning id`, [owner, pastStillListed]))).id;
  const savedM = (await one(`insert into public.matches (user_id, opportunity_id, score, state) values ($1, $2, 80, 'new') returning id`, [owner, notSeen])).id;
  await as(owner, () => db.query(`update public.matches set state = 'saved' where id = $1`, [savedM]));
  assert.equal((await one(`select opportunity_snapshot s from public.matches where id = $1`, [savedM])).s.title, 'ext-not-seen', 'saving captures a snapshot');
  await db.query(`insert into public.matches (user_id, opportunity_id, score, state) values ($1, $2, 70, 'new')`, [other, notSeen]);
  await db.query(`insert into public.matches (user_id, opportunity_id, score, state) values ($1, $2, 90, 'new')`, [other, active]);

  const r = (await one(`select public.maintain_listing_cache() r`)).r;
  const status = async (id) => (await one(`select status from public.opportunities where id = $1`, [id]))?.status ?? 'evicted';
  assert.equal(await status(active), 'open', 'active listings untouched');
  assert.equal(await status(noDeadline), 'open', 'no deadline: untouched');
  assert.equal(await status(pastStillListed), 'expired', 'past deadline: hidden, not deleted while the source still lists it');
  assert.equal(await status(removedAtSource), 'evicted', 'removed at the source: leaves the cache');
  assert.equal(await status(notSeen), 'evicted', 'not seen for 3 days: leaves the cache');
  assert.equal(await status(curatedRecent), 'expired', 'curated scholarship kept (hidden) for 30 days after its deadline');
  assert.equal(await status(curatedOld), 'evicted', 'curated scholarship leaves 30 days after its deadline');
  assert.ok(r.evicted >= 3);

  a = await one(`select opportunity_id, status, confirmation, source_key, external_id, opportunity_snapshot s from public.applications where id = $1`, [sent]);
  assert.deepEqual([a.opportunity_id, a.status, a.confirmation, a.external_id, a.s.organization], [null, 'submitted', 'R-9', 'ext-removed', 'Acme'], 'application history kept with the source ID');
  assert.equal(Number((await one(`select count(*) n from public.application_notes where application_id = $1`, [sent])).n), 1, 'notes kept');
  assert.equal((await one(`select status from public.applications where id = $1`, [draft])).status, 'expired', 'unsent application on an expired listing: marked expired, kept');
  const sm = await one(`select opportunity_id, state, opportunity_snapshot s from public.matches where id = $1`, [savedM]);
  assert.deepEqual([sm.opportunity_id, sm.state, sm.s.title], [null, 'saved', 'ext-not-seen'], 'saved opportunity kept');
  assert.equal(Number((await one(`select count(*) n from public.matches where user_id = $1 and opportunity_id is null`, [other])).n), 0, 'computed scores for evicted listings removed');
  assert.equal(Number((await one(`select count(*) n from public.matches where user_id = $1 and opportunity_id = $2`, [other, active])).n), 1);

  // Users cannot rewrite their history once the listing is gone.
  await as(owner, () => db.query(`update public.applications set opportunity_snapshot = '{"title":"forged"}', external_id = 'x' where id = $1`, [sent]));
  a = await one(`select external_id, opportunity_snapshot s from public.applications where id = $1`, [sent]);
  assert.deepEqual([a.external_id, a.s.title], ['ext-removed', 'ext-removed']);
  // Expired listings are never presented as active.
  const pub = await as(null, () => all(`select slug from public.public_opportunities`), { role: 'anon' });
  assert.ok(!pub.some((x) => x.slug === 'ext-past-deadline' || x.slug === 'sch-recent'));
  assert.ok(pub.some((x) => x.slug === 'ext-active'));
  console.log('✓ listing cache: expired hidden, evicted when gone at source; applications and saved items keep source IDs and history');
}
// ----------------------------------------------------------------------------- reminders, monitoring, support grants
{
  const u = await newUser('support@example.com');
  await as(u, () => db.query(`insert into public.support_grants (user_id, reason, expires_at) values ($1, 'help', now() + interval '1 day')`, [u]));
  await denied(as(u, () => db.query(`insert into public.support_grants (user_id, reason, expires_at) values ($1, 'too long', now() + interval '30 days')`, [u])));
  const stranger = await newUser('stranger@example.com');
  assert.equal((await as(stranger, () => all(`select * from public.support_grants`))).length, 0, 'grants are private');
  await db.query(`insert into public.notifications (user_id, type, title) values ($1, 'reminder', 'r'), ($1, 'saved_search', 's'), ($1, 'admin_alert', 'a')`, [u]);
  await db.query(`insert into public.llm_usage (user_id, feature, model, input_tokens, output_tokens) values ($1, 'draft', 'claude-opus-5-5', 1000000, 100000), (null, 'listing-extract', 'claude-opus-5-5', 500000, 0)`, [u]);
  await db.query(`insert into public.job_runs (fn, duration_ms, items) values ('process-queue', 130000, 4), ('process-queue', 2000, 1)`);
  const m = (await one(`select public.monitoring_summary(30) m`)).m;
  assert.equal(Number(m.ai_cost_usd), 8, '1M in + 0.1M out ($4 + $2) + 0.5M in ($2)');
  assert.equal(Number(m.ai_cost_system_usd), 2);
  assert.equal(m.jobs[0].near_timeout, 1);
  await denied(as(u, () => db.query(`select public.monitoring_summary(30)`)));
  const recent = await as(null, () => all(`select slug from public.search_opportunities('{"type":"job","first_seen_after":"2999-01-01"}')`), { role: 'anon' });
  assert.equal(recent.length, 0, 'saved-search alerts only see listings first seen after the last alert');
  console.log('✓ support grants (max 7 days, private), new notification types, AI cost and job monitoring, saved-search filter');
}
{
  // More sources: all added disabled; a guest reads region order and link policy from the public view; service_role
  // (Edge Functions) can read and write tables.
  const added = await all(`select key, enabled, follow_links, schedule_every_hours from public.sources where key in ('greenhouse:alu', 'reliefweb:eastafrica', 'remoteok', 'official:scholarships')`);
  assert.equal(added.length, 4);
  assert.ok(added.every((s) => !s.enabled), 'new sources start disabled');
  assert.equal(added.find((s) => s.key === 'remoteok').follow_links, true);
  await denied(db.query(`update public.sources set enabled = true where key = 'official:scholarships'`));
  const rows = await as(null, () => all(`select region_rank, source_follow_links from public.public_opportunities limit 5`), { role: 'anon' });
  assert.ok(Array.isArray(rows), 'guests can read the public view with the new columns');
  await db.query('set role service_role');
  await db.query(`select id from public.users limit 1`);
  await db.query('reset role');
  console.log('✓ new sources disabled until reviewed, public view readable by guests, service_role table access');
}
{
  // Work arrangement: computed for every job; hybrid is its own category; the search filter matches any chosen one.
  const mk = (slug, remote, emp) => one(`insert into public.opportunities (type, slug, title, organization, status, remote_type, employment_type) values ('job', $1, $1, 'Org', 'open', $2, $3) returning work_arrangement`, [slug, remote, emp]);
  assert.equal((await mk('w-remote', 'fully_remote', 'full_time')).work_arrangement, 'remote');
  assert.equal((await mk('w-hybrid', 'hybrid', null)).work_arrangement, 'hybrid');
  assert.equal((await mk('w-onsite', 'onsite', null)).work_arrangement, 'onsite');
  assert.equal((await mk('w-part', 'fully_remote', 'part_time')).work_arrangement, 'part_time');
  const slugs = async (work) => (await as(null, () => all(`select slug from public.search_opportunities($1::jsonb)`, [JSON.stringify({ type: 'job', work, limit: 48 })]), { role: 'anon' })).map((r) => r.slug).filter((x) => x.startsWith('w-')).sort();
  assert.deepEqual(await slugs(['remote']), ['w-part', 'w-remote'], 'remote includes part-time remote');
  assert.deepEqual(await slugs(['hybrid']), ['w-hybrid'], 'hybrid is never remote or on-site');
  assert.deepEqual(await slugs(['onsite', 'part_time']), ['w-onsite', 'w-part']);
  const pub = await as(null, () => all(`select work_arrangement, description_sections from public.public_opportunities where slug like 'w-%'`), { role: 'anon' });
  assert.equal(pub.length, 4, 'guests see the category');
  console.log('✓ work arrangement categories and filter');
}
console.log('\nAll database tests passed.');
