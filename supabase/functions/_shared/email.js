// System email (login codes, digests, reminders) via Resend, the same provider as Basai.
// Without RESEND_API_KEY emails are only logged (development). Never used for application emails:
// those go from the user's own mailbox after approval (see mail/).

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export { esc as escapeHtml };

export async function sendSystemMail({ to, subject, html, text, unsubscribeUrl }) {
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) {
    console.log('[mail:dev] not sent (RESEND_API_KEY missing):', subject);
    return { id: null, dev: true };
  }
  const headers = unsubscribeUrl ? { 'List-Unsubscribe': `<${unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } : undefined;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: Deno.env.get('MAIL_FROM') ?? 'CareerPilot <hello@careerpilot.example>', to, subject, html, text, headers }),
  });
  if (!res.ok) throw new Error(`Resend error ${res.status}`);
  return res.json();
}

/** Inline-styled shell (email clients ignore <style>). Colours follow the app tokens. */
export function layout({ title, intro, bodyHtml = '', cta, footer, unsubscribeUrl }) {
  return `<!doctype html><html><body style="margin:0;background:#F7F4F1;font-family:'DM Sans',Helvetica,Arial,sans-serif;color:#111">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:20px;overflow:hidden;border:1px solid #E8E4E0">
<tr><td style="padding:24px 32px;background:#DCEBFA;font-size:22px;font-weight:600">CareerPilot</td></tr>
<tr><td style="padding:32px"><h1 style="margin:0 0 12px;font-size:22px;font-weight:600">${esc(title)}</h1>
${intro ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#333">${esc(intro)}</p>` : ''}
<div style="font-size:15px;line-height:1.6">${bodyHtml}</div>
${cta ? `<p style="margin:28px 0 0"><a href="${esc(cta.href)}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:12px 24px;border-radius:999px;font-weight:600">${esc(cta.label)}</a></p>` : ''}
</td></tr>
<tr><td style="padding:20px 32px;font-size:12px;color:#6B6B6B;border-top:1px solid #E8E4E0">${esc(footer ?? 'You get this email because you have a CareerPilot account.')}
${unsubscribeUrl ? ` <a href="${esc(unsubscribeUrl)}" style="color:#6B6B6B">Unsubscribe or change email settings</a>` : ''}</td></tr>
</table></td></tr></table></body></html>`;
}

export function listHtml(items) {
  return `<table width="100%" cellpadding="0" cellspacing="0">${items
    .map((i) => `<tr><td style="padding:12px 0;border-bottom:1px solid #E8E4E0"><a href="${esc(i.href)}" style="color:#111;font-weight:600;text-decoration:none">${esc(i.title)}</a><br><span style="color:#6B6B6B;font-size:13px">${esc(i.meta ?? '')}</span></td>${i.badge != null ? `<td align="right" style="padding:12px 0;border-bottom:1px solid #E8E4E0"><span style="background:#C7EDDC;border-radius:999px;padding:4px 10px;font-size:13px;font-weight:600">${esc(i.badge)}</span></td>` : ''}</tr>`)
    .join('')}</table>`;
}
