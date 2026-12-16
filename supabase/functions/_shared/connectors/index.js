// Connector registry. Adding a source = adding a module here + a row in `sources` (enabled after a terms review).
// LinkedIn, Indeed and Glassdoor are deliberately absent: their terms forbid scraping and automated applying.
import * as greenhouse from './greenhouse.js';
import * as lever from './lever.js';
import * as remotive from './remotive.js';
import * as manual from './manual.js';
import * as ashby from './ashby.js';
import * as smartrecruiters from './smartrecruiters.js';
import * as workable from './workable.js';
import * as reliefweb from './reliefweb.js';
import * as remoteok from './remoteok.js';
import * as arbeitnow from './arbeitnow.js';
import * as official_pages from './official_pages.js';
import * as oracle_hcm from './oracle_hcm.js';
import * as workday from './workday.js';
import * as un_careers from './un_careers.js';
import * as jsonld_sitemap from './jsonld_sitemap.js';

export const CONNECTORS = { greenhouse, lever, remotive, manual, ashby, smartrecruiters, workable, reliefweb, remoteok, arbeitnow, official_pages, oracle_hcm, workday, un_careers, jsonld_sitemap };

export function getConnector(name) {
  const c = CONNECTORS[name];
  if (!c) throw new Error(`Unknown connector: ${name}`);
  for (const fn of ['fetch', 'normalize', 'applyRoute']) if (typeof c[fn] !== 'function') throw new Error(`Connector ${name} is missing ${fn}()`);
  return c;
}
