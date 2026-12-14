// Official ATS apply APIs. Used ONLY when the employer has authorized us: the source row has
// config.apply_api_authorized = true and config.apply_key_secret names an Edge Function secret holding the employer's key.
// Without that, listings from these boards use manual guidance.

function keyFor(source) {
  const name = source.config?.apply_key_secret;
  const key = name && /^[A-Z0-9_]+$/.test(name) ? Deno.env.get(name) : null;
  if (!source.config?.apply_api_authorized || !key) throw Object.assign(new Error('Apply API not authorized for this source'), { status: 403 });
  return key;
}

function formFromPayload(payload, files) {
  const form = new FormData();
  for (const f of payload.fields ?? []) if (f.type !== 'file' && f.value != null) form.append(f.key, String(f.value));
  for (const file of files) form.append(file.field, new Blob([file.bytes], { type: file.mime }), file.name);
  return form;
}

/** @returns {Promise<{ confirmation: string|null, response: object }>} */
export async function submitViaApi({ source, externalId, payload, files }) {
  const key = keyFor(source);
  let url;
  let headers = {};
  if (source.connector === 'greenhouse') {
    url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(source.config.board)}/jobs/${encodeURIComponent(externalId)}`;
    headers = { Authorization: `Basic ${btoa(`${key}:`)}` };
  } else if (source.connector === 'lever') {
    url = `https://api.lever.co/v0/postings/${encodeURIComponent(source.config.site)}/${encodeURIComponent(externalId)}?key=${encodeURIComponent(key)}`;
  } else {
    throw Object.assign(new Error('No apply API for this source'), { status: 400 });
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  let res;
  try {
    res = await fetch(url, { method: 'POST', headers, body: formFromPayload(payload, files), signal: ctrl.signal });
  } catch (e) {
    // The request may have reached the server: outcome unknown, never retried automatically.
    throw Object.assign(e, { unknownOutcome: true });
  } finally {
    clearTimeout(timer);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Apply API ${res.status}`), { status: res.status, body });
  return { confirmation: body.applicationId ?? body.id ?? body.success?.toString() ?? null, response: { status: res.status, body } };
}
