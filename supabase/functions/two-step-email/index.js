// Two-step email check on password login (Basai pattern): a 6-digit code emailed after sign-in.
// The session only gets access to user data (RLS session_ok()) after the code is verified.
import { z } from 'zod';
import { HttpError, json, rateLimit, readJson, requireUser, serve, audit, clientIp } from '../_shared/http.js';
import { sha256Hex } from '../_shared/core/text.js';
import { layout, sendSystemMail } from '../_shared/email.js';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('send') }),
  z.object({ action: z.literal('verify'), code: z.string().regex(/^\d{6}$/) }),
]);

const hashCode = (code, sessionId) => sha256Hex(`${Deno.env.get('LOGIN_CODE_PEPPER') ?? 'dev-pepper'}:${sessionId}:${code}`);

serve(async (req) => {
  const { user, row, claims, admin } = await requireUser(req, { allowUnverified: true });
  const sessionId = claims.session_id;
  if (!sessionId) throw new HttpError(400, 'No session');
  const body = await readJson(req, Body);

  if (body.action === 'send') {
    await rateLimit(admin, `2step-send:${user.id}`, 5, 900);
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    await admin.from('login_codes').update({ consumed_at: new Date().toISOString() }).eq('user_id', user.id).eq('session_id', sessionId).is('consumed_at', null);
    await admin.from('login_codes').insert({ user_id: user.id, session_id: sessionId, code_hash: await hashCode(code, sessionId), expires_at: new Date(Date.now() + 10 * 60000).toISOString() });
    await sendSystemMail({
      to: row.email,
      subject: `${code} is your CareerPilot sign-in code`,
      html: layout({ title: 'Your sign-in code', intro: 'Enter this code to finish signing in. It expires in 10 minutes.', bodyHtml: `<p style="font-size:32px;font-weight:600;letter-spacing:6px;margin:8px 0">${code}</p><p style="color:#6B6B6B">If you did not try to sign in, change your password.</p>` }),
      text: `Your CareerPilot sign-in code is ${code}. It expires in 10 minutes.`,
    });
    return json(req, { sent: true });
  }

  await rateLimit(admin, `2step-verify:${user.id}`, 10, 900);
  const { data: rec } = await admin.from('login_codes').select('*').eq('user_id', user.id).eq('session_id', sessionId).is('consumed_at', null)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!rec || new Date(rec.expires_at) < new Date()) throw new HttpError(400, 'The code expired. Send a new one.');
  if (rec.attempts >= 5) throw new HttpError(429, 'Too many attempts. Send a new code.');
  if (rec.code_hash !== (await hashCode(body.code, sessionId))) {
    await admin.from('login_codes').update({ attempts: rec.attempts + 1 }).eq('id', rec.id);
    throw new HttpError(400, 'That code is not right.');
  }
  await admin.from('login_codes').update({ consumed_at: new Date().toISOString() }).eq('id', rec.id);
  await admin.from('verified_sessions').upsert({ session_id: sessionId, user_id: user.id });
  await admin.from('users').update({ last_seen_at: new Date().toISOString() }).eq('id', user.id);
  await audit(admin, { userId: user.id, actor: 'user', action: 'auth.two_step_verified', details: { ip: clientIp(req) } });
  return json(req, { verified: true });
});
