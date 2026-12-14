// Readable public URL segments: job categories, scholarship levels and countries.

export const JOB_CATEGORY_SLUGS = {
  'remote-software-engineering': 'it-software',
  'remote-data-analyst': 'data',
  'remote-design': 'design',
  'remote-business': 'business',
  'remote-marketing': 'marketing',
  'remote-sales': 'sales',
  'remote-customer-support': 'support',
  'remote-finance': 'finance',
  'remote-writing-and-media': 'media',
  'remote-education': 'education',
  'remote-health': 'health',
};
export const CATEGORY_TO_SLUG = Object.fromEntries(Object.entries(JOB_CATEGORY_SLUGS).map(([s, c]) => [c, s]));

export const LEVEL_SLUGS = { bachelors: 'bachelors', masters: 'masters', phd: 'phd', postdoc: 'postdoc' };

const ISO = 'AF AL DZ AO AR AM AU AT AZ BD BE BJ BO BA BW BR BG BF BI KH CM CA CV CF TD CL CN CO KM CG CD CR CI HR CU CY CZ DK DJ DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GT GN GW GY HT HN HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KR KW KG LA LV LB LS LR LY LT LU MG MW MY MV ML MT MR MU MX MD MN ME MA MZ MM NA NP NL NZ NI NE NG MK NO OM PK PS PA PG PY PE PH PL PT QA RO RU RW SA SN RS SL SG SK SI SO ZA SS ES LK SD SE CH SY TW TJ TZ TH TG TN TR TM UG UA AE GB US UY UZ VE VN YE ZM ZW'.split(' ');

const display = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();
export const countryName = (code) => display?.of(code) ?? code;
const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const COUNTRY_SLUGS = Object.fromEntries(ISO.map((c) => [slug(countryName(c)), c]));
export const COUNTRY_TO_SLUG = Object.fromEntries(Object.entries(COUNTRY_SLUGS).map(([s, c]) => [c, s]));
