// Scan any uploaded document (transcripts, certificates, passports...). Unscanned files are never attached to applications.
import { z } from 'zod';
import { HttpError, audit, json, readJson, requireUser, serve } from '../_shared/http.js';
import { scanFile } from '../_shared/docs.js';

serve(async (req) => {
  const { user, admin } = await requireUser(req);
  const { document_id } = await readJson(req, z.object({ document_id: z.uuid() }));
  const { data: doc } = await admin.from('documents').select('*').eq('id', document_id).eq('user_id', user.id).single();
  if (!doc) throw new HttpError(404, 'Document not found');
  const { data: file, error } = await admin.storage.from('documents').download(doc.storage_key);
  if (error) throw new HttpError(400, 'Could not read the file');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const scan = await scanFile(bytes, doc.mime, doc.file_name);
  const checksum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await admin.from('documents').update({ scan_status: scan.status, checksum }).eq('id', doc.id);
  if (scan.status === 'infected') {
    await admin.storage.from('documents').remove([doc.storage_key]);
    await audit(admin, { userId: user.id, action: 'document.blocked', target: doc.id, details: { reasons: scan.reasons } });
  }
  return json(req, { status: scan.status, reasons: scan.reasons });
});
