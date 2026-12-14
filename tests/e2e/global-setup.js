// Creates confirmed e2e users on the LOCAL Supabase stack only (refuses to run against a remote project).
import { createClient } from '@supabase/supabase-js';

export const USERS = {
  fresh: { email: 'e2e-fresh@example.test', password: 'E2e-Password-123', full_name: 'Aline Uwase' },
  ready: { email: 'e2e-ready@example.test', password: 'E2e-Password-123', full_name: 'Jean Mugisha' },
};

export default async function globalSetup() {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('E2E setup only runs against a local Supabase stack');
  if (!key) throw new Error('Set SUPABASE_SERVICE_ROLE_KEY (from `npx supabase status`)');
  const admin = createClient(url, key, { auth: { persistSession: false } });

  for (const [kind, u] of Object.entries(USERS)) {
    const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
    const existing = list.users.find((x) => x.email === u.email);
    if (existing) await admin.auth.admin.deleteUser(existing.id);
    const { data, error } = await admin.auth.admin.createUser({ email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.full_name } });
    if (error) throw error;
    const id = data.user.id;
    // E2E sessions skip the emailed login code (tested separately in the DB tests); everything else is real.
    await admin.from('users').update({ two_step_enabled: false }).eq('id', id);
    if (kind === 'ready') {
      await admin.from('users').update({ onboarding_step: 'done' }).eq('id', id);
      await admin.from('consents').upsert([{ user_id: id, purpose: 'matching', granted: true }, { user_id: id, purpose: 'ai_drafting', granted: true }]);
      await admin.from('profiles').update({
        headline: 'Frontend engineer',
        data: {
          contact: { name: u.full_name, email: u.email, phone: '+250788123456', location: 'Kigali', country: 'RW', links: [] }, headline: 'Frontend engineer', summary: 'React developer.',
          experience: [{ employer: 'Kigali Tech', title: 'Frontend Engineer', start_date: '2020-01', end_date: null, current: true, location: 'Kigali', achievements: ['Built a React dashboard'] }],
          education: [{ institution: 'University of Rwanda', degree: 'BSc', level: 'bachelors', field: 'Computer Science', start_date: '2015', end_date: '2019', grade: null, honours: null }],
          skills: ['react', 'javascript', 'css'].map((name) => ({ name, level: null })), languages: [{ name: 'English', cefr: 'C1' }], certifications: [], publications: [], awards: [], volunteer: [], interests: [],
        },
        confirmed_sections: ['contact', 'experience', 'education', 'skills'],
      }).eq('user_id', id);
      await admin.from('answer_bank').upsert({ user_id: id, question_key: 'cover_letter_template', answer: 'I am excited to apply for the {role} role at {organization}.' }, { onConflict: 'user_id,question_key' });
      // A clean resume already in storage.
      const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
      const keyPath = `${id}/e2e-resume.pdf`;
      await admin.storage.from('documents').upload(keyPath, pdf, { contentType: 'application/pdf', upsert: true });
      await admin.from('documents').insert({ user_id: id, type: 'resume', version_label: 'Software', file_name: 'resume.pdf', storage_key: keyPath, mime: 'application/pdf', size_bytes: pdf.length, scan_status: 'clean', is_default: true });
    }
  }
}
