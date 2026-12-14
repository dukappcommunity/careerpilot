// RFC 5322 / MIME message builder for application emails (Gmail API takes it base64url-encoded).

const encodeHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(new TextEncoder().encode(s))}?=`);
const safeHeader = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim(); // header injection guard

export function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const b64url = (str) => b64(new TextEncoder().encode(str)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n').trimEnd();

/**
 * @param {{from: string, to: string, subject: string, text: string, inReplyTo?: string,
 *          attachments?: {name: string, mime: string, base64: string}[]}} m
 */
export function buildMime(m, boundary = `cp_${Math.random().toString(36).slice(2)}`) {
  const headers = [
    `From: ${safeHeader(m.from)}`,
    `To: ${safeHeader(m.to)}`,
    `Subject: ${encodeHeader(safeHeader(m.subject))}`,
    'MIME-Version: 1.0',
    m.inReplyTo ? `In-Reply-To: ${safeHeader(m.inReplyTo)}` : null,
  ].filter(Boolean);
  const textPart = ['Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', wrap76(b64(new TextEncoder().encode(m.text)))].join('\r\n');
  if (!m.attachments?.length) return [...headers, textPart].join('\r\n');
  const parts = [textPart];
  for (const a of m.attachments) {
    const name = safeHeader(a.name).replace(/"/g, '');
    parts.push([`Content-Type: ${a.mime}; name="${name}"`, `Content-Disposition: attachment; filename="${name}"`, 'Content-Transfer-Encoding: base64', '', wrap76(a.base64)].join('\r\n'));
  }
  return [...headers, `Content-Type: multipart/mixed; boundary="${boundary}"`, '', ...parts.map((p) => `--${boundary}\r\n${p}`), `--${boundary}--`, ''].join('\r\n');
}

/** "Open in my email app" fallback link (attachments are downloaded separately). */
export function mailtoLink({ to, subject, body }) {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
