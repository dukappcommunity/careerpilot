// Skill-gap insights: the skills most often asked for in a user's matches that their profile lacks,
// each with a free learning resource.
import { canonicalSkill, canonicalSkills } from './skills.js';
import { userSkillSet } from './scoring.js';

const FREE = {
  sql: ['Khan Academy: Intro to SQL', 'https://www.khanacademy.org/computing/computer-programming/sql'],
  python: ['The Python Tutorial', 'https://docs.python.org/3/tutorial/'],
  javascript: ['MDN: Learn JavaScript', 'https://developer.mozilla.org/en-US/docs/Learn/JavaScript'],
  typescript: ['TypeScript Handbook', 'https://www.typescriptlang.org/docs/handbook/intro.html'],
  react: ['react.dev: Learn React', 'https://react.dev/learn'],
  'node.js': ['Node.js: Learn', 'https://nodejs.org/en/learn'],
  html: ['MDN: Learn HTML', 'https://developer.mozilla.org/en-US/docs/Learn/HTML'],
  css: ['MDN: Learn CSS', 'https://developer.mozilla.org/en-US/docs/Learn/CSS'],
  git: ['Pro Git (free book)', 'https://git-scm.com/book/en/v2'],
  docker: ['Docker: Get started', 'https://docs.docker.com/get-started/'],
  kubernetes: ['Kubernetes tutorials', 'https://kubernetes.io/docs/tutorials/'],
  aws: ['AWS Skill Builder (free courses)', 'https://explore.skillbuilder.aws/'],
  statistics: ['Khan Academy: Statistics and probability', 'https://www.khanacademy.org/math/statistics-probability'],
  'machine learning': ['Google Machine Learning Crash Course', 'https://developers.google.com/machine-learning/crash-course'],
  'data analysis': ['Kaggle Learn', 'https://www.kaggle.com/learn'],
  'power bi': ['Microsoft Learn: Power BI', 'https://learn.microsoft.com/en-us/training/powerplatform/power-bi'],
  tableau: ['Tableau free training videos', 'https://www.tableau.com/learn/training'],
  excel: ['Microsoft Excel video training', 'https://support.microsoft.com/en-us/excel'],
  figma: ['Figma Learn', 'https://help.figma.com/hc/en-us'],
  seo: ['Google Search Central: SEO starter guide', 'https://developers.google.com/search/docs/fundamentals/seo-starter-guide'],
  'project management': ['Google: Project management basics (Grow with Google)', 'https://grow.google/certificates/project-management/'],
};

export function learningResource(skill) {
  const k = canonicalSkill(skill);
  const [label, url] = FREE[k] ?? [`Free courses for "${skill}" (Class Central)`, `https://www.classcentral.com/search?q=${encodeURIComponent(skill)}`];
  return { label, url };
}

/**
 * @param {Array} matches  [{ score, state, opportunity: { skills, preferred_skills } }]
 * @param {object} profile profiles.data
 * @returns {{ skill, count, share, resource }[]} most requested missing skills first
 */
export function skillGaps(matches = [], profile = {}, limit = 5) {
  const have = userSkillSet(profile);
  const counts = new Map();
  const pool = matches.filter((m) => m.state !== 'dismissed' && m.opportunity);
  for (const m of pool) {
    for (const s of new Set(canonicalSkills(m.opportunity.skills ?? []))) {
      if (!have.has(s)) counts.set(s, (counts.get(s) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 2 || pool.length < 5)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([skill, count]) => ({ skill, count, share: pool.length ? count / pool.length : 0, resource: learningResource(skill) }));
}
