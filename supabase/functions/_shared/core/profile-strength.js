// Profile strength 0–100 with the 3 changes that would most improve matches.

const CHECKS = [
  { key: 'resume', points: 15, test: (c) => c.documents.some((d) => d.type === 'resume'), tip: 'Upload your resume', to: '/app/profile#documents' },
  { key: 'confirmed', points: 10, test: (c) => (c.profile.confirmed_sections ?? []).length >= 3, tip: 'Review and confirm your parsed profile', to: '/app/profile' },
  { key: 'skills', points: 15, test: (c) => (c.data.skills ?? []).length >= 8, tip: 'Add at least 8 skills', to: '/app/profile#skills' },
  { key: 'experience', points: 10, test: (c) => (c.data.experience ?? []).length >= 1, tip: 'Add your work history', to: '/app/profile#experience' },
  { key: 'achievements', points: 10, test: (c) => (c.data.experience ?? []).some((e) => (e.achievements ?? []).length >= 2), tip: 'Add achievements to your recent roles', to: '/app/profile#experience' },
  { key: 'education', points: 10, test: (c) => (c.data.education ?? []).length >= 1, tip: 'Add your education', to: '/app/profile#education' },
  { key: 'languages', points: 5, test: (c) => (c.data.languages ?? []).length >= 1, tip: 'Add the languages you speak, with levels', to: '/app/profile#languages' },
  { key: 'portfolio', points: 5, test: (c) => c.links.length >= 1, tip: 'Add a portfolio, GitHub or LinkedIn link', to: '/app/profile#links' },
  { key: 'targets', points: 10, test: (c) => (c.prefs.job?.target_titles ?? []).length > 0 || (c.prefs.scholarship?.degree_levels ?? []).length > 0, tip: 'Set target job titles or degree levels', to: '/app/settings/preferences' },
  { key: 'eligibility', points: 5, test: (c) => (c.prefs.work_authorization?.authorized_countries ?? []).length > 0 || (c.prefs.scholarship?.citizenships ?? []).length > 0, tip: 'Add where you can work or your citizenship', to: '/app/settings/preferences' },
  { key: 'answers', points: 5, test: (c) => c.answers.filter((a) => a.answer).length >= 4, tip: 'Fill your answer bank (phone, notice period, start date…)', to: '/app/profile#answers' },
];

export function profileStrength({ profile = {}, documents = [], links = [], preferences = {}, answers = [] }) {
  const c = { profile, data: profile.data ?? {}, documents, links, prefs: preferences, answers };
  let score = 0;
  const todo = [];
  for (const chk of CHECKS) {
    if (chk.test(c)) score += chk.points;
    else todo.push(chk);
  }
  todo.sort((a, b) => b.points - a.points);
  return { score, next: todo.slice(0, 3).map(({ key, tip, to, points }) => ({ key, tip, to, points })) };
}
