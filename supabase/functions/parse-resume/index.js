// Scan an uploaded resume, then parse it into the profile schema with Claude. The parsed profile is a draft:
// the user confirms or edits every section side by side with the original. Uncertain fields are marked.
import { z } from 'zod';
import { HttpError, audit, json, rateLimit, readJson, requireUser, serve } from '../_shared/http.js';
import { emptyProfileData, parsedResumeSchema } from '../_shared/core/schemas.js';
import { docxText, scanFile, toBase64 } from '../_shared/docs.js';
import { LlmUnavailable, LlmOutputError, pdfBlock, structured, untrusted } from '../_shared/llm.js';
import { resumeParse } from '../_shared/prompts/index.js';

const Body = z.object({ document_id: z.uuid(), replace: z.boolean().default(false) });

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  const { document_id, replace } = await readJson(req, Body);
  await rateLimit(admin, `parse:${user.id}`, 10, 3600);

  const { data: doc } = await admin.from('documents').select('*').eq('id', document_id).eq('user_id', user.id).single();
  if (!doc) throw new HttpError(404, 'Document not found');
  if (doc.type !== 'resume') throw new HttpError(400, 'Only resumes are parsed');
  const { data: file, error } = await admin.storage.from('documents').download(doc.storage_key);
  if (error) throw new HttpError(400, 'Could not read the file');
  const bytes = new Uint8Array(await file.arrayBuffer());

  const scan = await scanFile(bytes, doc.mime, doc.file_name);
  const checksum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await admin.from('documents').update({ scan_status: scan.status, checksum }).eq('id', doc.id);
  if (scan.status !== 'clean') {
    await audit(admin, { userId: user.id, action: 'document.scan_failed', target: doc.id, details: { reasons: scan.reasons } });
    if (scan.status === 'infected') await admin.storage.from('documents').remove([doc.storage_key]);
    throw new HttpError(422, scan.status === 'infected' ? `This file was blocked: ${scan.reasons.join('; ')}` : 'We could not scan this file. Try again later.');
  }

  const { data: consent } = await admin.from('consents').select('granted').eq('user_id', user.id).eq('purpose', 'ai_drafting').maybeSingle();
  if (!consent?.granted) return json(req, { parsed: false, reason: 'consent', message: 'AI parsing is off. Fill in your profile manually or allow AI processing in Settings.' });

  await admin.from('documents').update({ parse_status: 'parsing' }).eq('id', doc.id);
  try {
    const content = doc.mime === 'application/pdf'
      ? [pdfBlock(toBase64(bytes)), { type: 'text', text: 'Parse the attached resume.' }]
      : [{ type: 'text', text: `Parse this resume:\n\n${untrusted('resume', docxText(bytes))}` }];
    const { data, meta } = await structured({ prompt: resumeParse, schema: parsedResumeSchema, content, effort: 'medium', track: { admin, userId: user.id } });

    const { data: existing } = await admin.from('profiles').select('data, confirmed_sections').eq('user_id', user.id).single();
    const hasData = (existing?.data?.experience ?? []).length || (existing?.data?.education ?? []).length;
    const next = !hasData || replace ? data.profile : existing.data; // never silently overwrite a confirmed profile
    await admin.from('profiles').update({
      data: next, headline: next.headline, summary: next.summary, uncertain: data.uncertain,
      confirmed_sections: !hasData || replace ? [] : existing.confirmed_sections,
    }).eq('user_id', user.id);
    await admin.from('documents').update({ parse_status: 'parsed' }).eq('id', doc.id);
    await audit(admin, { userId: user.id, action: 'resume.parsed', target: doc.id, details: { prompt: meta.prompt, model: meta.model, uncertain: data.uncertain.length } });
    return json(req, { parsed: true, profile: data.profile, uncertain: data.uncertain, applied: !hasData || replace });
  } catch (e) {
    await admin.from('documents').update({ parse_status: 'failed' }).eq('id', doc.id);
    if (e instanceof LlmUnavailable) return json(req, { parsed: false, reason: 'unavailable', message: 'Automatic parsing is not available right now. Fill in your profile manually.', profile: emptyProfileData() });
    if (e instanceof LlmOutputError) return json(req, { parsed: false, reason: 'failed', message: 'We could not read this resume reliably. Fill in your profile manually.' });
    throw e;
  }
});
