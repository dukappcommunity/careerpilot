// Self-service export: every row about the user (JSON) plus their files, as one ZIP in the private exports bucket,
// returned as a signed URL valid for 10 minutes.
import { zipSync, strToU8 } from 'fflate';
import { audit, json, rateLimit, requireUser, serve } from '../_shared/http.js';

const TABLES = ['profiles', 'documents', 'portfolio_links', 'preferences', 'answer_bank', 'consents', 'referees', 'matches', 'applications', 'approvals',
  'application_notes', 'recommendation_requests', 'automation_rules', 'email_messages', 'notifications', 'audit_log', 'saved_searches'];

serve(async (req) => {
  const { user, row, admin } = await requireUser(req);
  await rateLimit(admin, `export:${user.id}`, 3, 86400);
  const out = { exported_at: new Date().toISOString(), user: { ...row, calendar_token: undefined } };
  for (const t of TABLES) {
    const { data } = await admin.from(t).select('*').eq('user_id', user.id);
    out[t] = (data ?? []).map((r) => ({ ...r, embedding: undefined }));
  }
  const { data: accounts } = await admin.from('email_accounts').select('id, provider, address, scopes, reply_tracking, status, created_at').eq('user_id', user.id);
  out.email_accounts = accounts; // tokens are never exported

  const files = { 'careerpilot-data.json': strToU8(JSON.stringify(out, null, 2)) };
  for (const d of out.documents) {
    const { data } = await admin.storage.from('documents').download(d.storage_key);
    // Stored, not recompressed: PDFs/DOCX are already compressed and Free-plan functions get 2 s of CPU.
    if (data) files[`documents/${d.id}-${d.file_name.replace(/[^\w.-]+/g, '_')}`] = [new Uint8Array(await data.arrayBuffer()), { level: 0 }];
  }
  const zip = zipSync(files, { level: 6 });
  // Keep only the newest export (1 GB storage on the Free plan).
  const { data: old } = await admin.storage.from('exports').list(user.id, { limit: 100 });
  if (old?.length) await admin.storage.from('exports').remove(old.map((f) => `${user.id}/${f.name}`));
  const key = `${user.id}/export-${Date.now()}.zip`;
  await admin.storage.from('exports').upload(key, zip, { contentType: 'application/zip', upsert: true });
  const { data: signed } = await admin.storage.from('exports').createSignedUrl(key, 600);
  await audit(admin, { userId: user.id, actor: 'user', action: 'account.exported', details: { files: Object.keys(files).length } });
  return json(req, { url: signed.signedUrl, expires_in: 600 });
});
