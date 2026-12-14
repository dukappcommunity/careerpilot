// Skill vocabulary with synonyms ("JS" = "JavaScript"). Canonical names are lowercase.

const SYNONYMS = {
  javascript: ['js', 'ecmascript', 'es6', 'es2015', 'vanilla js'],
  typescript: ['ts'],
  react: ['reactjs', 'react.js', 'react js'],
  'react native': ['react-native'],
  vue: ['vuejs', 'vue.js'],
  angular: ['angularjs', 'angular.js'],
  'node.js': ['node', 'nodejs', 'node js'],
  'next.js': ['nextjs', 'next js'],
  python: ['py', 'python3'],
  golang: ['go', 'go lang'],
  'c#': ['csharp', 'c sharp', '.net', 'dotnet', 'asp.net'],
  'c++': ['cpp'],
  java: [],
  kotlin: [],
  swift: [],
  php: ['laravel'],
  ruby: ['ruby on rails', 'rails', 'ror'],
  rust: [],
  sql: ['mysql', 'postgres', 'postgresql', 'sql server', 'mssql', 't-sql', 'pl/sql', 'sqlite'],
  nosql: ['mongodb', 'mongo', 'dynamodb', 'cassandra'],
  aws: ['amazon web services'],
  gcp: ['google cloud', 'google cloud platform'],
  azure: ['microsoft azure'],
  docker: ['containers'],
  kubernetes: ['k8s'],
  terraform: ['iac', 'infrastructure as code'],
  'ci/cd': ['cicd', 'continuous integration', 'github actions', 'gitlab ci', 'jenkins'],
  git: ['github', 'gitlab', 'version control'],
  'machine learning': ['ml', 'deep learning', 'scikit-learn', 'sklearn', 'pytorch', 'tensorflow'],
  'data analysis': ['data analytics', 'analytics'],
  'data engineering': ['etl', 'elt', 'data pipelines', 'airflow', 'dbt'],
  statistics: ['statistical analysis', 'stats', 'r'],
  excel: ['microsoft excel', 'spreadsheets', 'google sheets'],
  tableau: [],
  'power bi': ['powerbi'],
  figma: [],
  'ux research': ['user research', 'usability testing'],
  'ui design': ['interface design', 'visual design'],
  'product management': ['product manager', 'roadmapping'],
  'project management': ['pmp', 'scrum', 'agile', 'kanban'],
  seo: ['search engine optimization'],
  'content writing': ['copywriting', 'technical writing', 'content creation'],
  'social media': ['social media marketing', 'smm'],
  'digital marketing': ['performance marketing', 'sem', 'google ads', 'paid media'],
  sales: ['business development', 'account executive', 'b2b sales'],
  'customer support': ['customer service', 'customer success', 'helpdesk', 'zendesk'],
  accounting: ['bookkeeping', 'quickbooks', 'xero'],
  finance: ['financial analysis', 'financial modeling', 'fp&a'],
  'graphic design': ['adobe photoshop', 'photoshop', 'illustrator', 'indesign'],
  'video editing': ['premiere pro', 'final cut', 'after effects'],
  css: ['css3', 'sass', 'scss', 'tailwind'],
  html: ['html5'],
  graphql: [],
  'rest apis': ['rest', 'restful', 'api design'],
  linux: ['unix', 'bash', 'shell scripting'],
  security: ['cybersecurity', 'infosec', 'application security'],
  french: ['français'],
  english: [],
  kinyarwanda: [],
  swahili: ['kiswahili'],
};

const LOOKUP = new Map();
for (const [canon, alts] of Object.entries(SYNONYMS)) {
  LOOKUP.set(canon, canon);
  for (const a of alts) if (!LOOKUP.has(a)) LOOKUP.set(a, canon);
}

export function canonicalSkill(name = '') {
  const s = String(name).toLowerCase().trim().replace(/\s+/g, ' ');
  return LOOKUP.get(s) ?? LOOKUP.get(s.replace(/[.\s]/g, '')) ?? s;
}

export function canonicalSkills(list = []) {
  return [...new Set(list.filter(Boolean).map(canonicalSkill))];
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\#/]/g, '\\$&');
const PATTERNS = [...LOOKUP.keys()]
  .filter((k) => k.length > 1 && !['go', 'r', 'ts', 'py', 'rest', 'node', 'analytics', 'containers', 'stats'].includes(k))
  .map((k) => [k, new RegExp(`(^|[^a-z0-9+#])${escape(k)}($|[^a-z0-9+#])`, 'i')]);

/** Dictionary skill extraction (used when the LLM is unavailable, and to cross-check LLM output). */
export function extractSkills(text = '') {
  const found = new Set();
  const t = String(text);
  for (const [k, re] of PATTERNS) if (re.test(t)) found.add(LOOKUP.get(k));
  if (/\bgolang\b|\bgo (developer|engineer)\b/i.test(t)) found.add('golang');
  return [...found];
}
