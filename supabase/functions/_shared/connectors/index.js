// Connector registry. Adding a source = adding a module here + a row in `sources` (enabled after a terms review).
// LinkedIn, Indeed and Glassdoor are deliberately absent: their terms forbid scraping and automated applying.
import * as greenhouse from './greenhouse.js';
import * as lever from './lever.js';
import * as remotive from './remotive.js';
import * as manual from './manual.js';

export const CONNECTORS = { greenhouse, lever, remotive, manual };

export function getConnector(name) {
  const c = CONNECTORS[name];
  if (!c) throw new Error(`Unknown connector: ${name}`);
  for (const fn of ['fetch', 'normalize', 'applyRoute']) if (typeof c[fn] !== 'function') throw new Error(`Connector ${name} is missing ${fn}()`);
  return c;
}
