// Where a listing is, or who it is open to, for ordering (Rwanda first, then East Africa, Africa and remote roles
// open worldwide) and for per-source scope filters (e.g. only a company's Africa and remote roles).

const RWANDA = /\b(rwanda|kigali|rwa)\b/i;
const EAST_AFRICA = /\b(entebbe|gulu|kakuma|dadaab|kisumu|mombasa|dodoma|kigoma|hargeisa|garowe|kismayo|baidoa|malakal|wau|bor|bunia|bukavu|kalemie|beni|uvira|kananga|kenya|nairobi|uganda|kampala|tanzania|dar es salaam|mwanza|arusha|burundi|bujumbura|muramvya|ethiopia|addis ababa|south sudan|juba|somalia|mogadishu|drc|congo|goma|kinshasa|east africa|eac)\b/i;
const AFRICA = /\b(libreville|bangui|n.djamena|niamey|bamako|ouagadougou|khartoum|el fasher|nyala|el geneina|kadugli|abyei|port sudan|tripoli|tunis|rabat|monrovia|freetown|conakry|bissau|yaound[eé]|douala|brazzaville|luanda|windhoek|gaborone|pretoria|maseru|mbabane|antananarivo|port louis|asmara|maiduguri|lom[eé]|cotonou|nouakchott|praia|malabo|moroni|africa|african|sub-saharan|nigeria|lagos|abuja|ghana|accra|senegal|dakar|c[oô]te d.ivoire|ivory coast|abidjan|cameroon|benin|togo|mali|niger|burkina faso|guinea|sierra leone|liberia|gambia|morocco|egypt|cairo|tunisia|algeria|libya|sudan|zambia|lusaka|zimbabwe|harare|malawi|lilongwe|mozambique|maputo|south africa|johannesburg|cape town|namibia|botswana|lesotho|eswatini|madagascar|mauritius|angola|gabon|chad|eritrea|djibouti|sahel|least developed countries|developing countries|low- and middle-income|lmic)\b/i;
const WORLDWIDE = /\b(home[- ]based|worldwide|anywhere|global|all countries|any country|international applicants|open to all)\b/i;

/** 3 = Rwanda, 2 = East Africa, 1 = elsewhere in Africa or open worldwide (remote anywhere / any nationality), 0 = other. */
export function regionRank(o = {}) {
  const text = [...(o.locations ?? []), ...(o.eligible_countries ?? []), o.host_country ?? ''].join(' | ');
  if (RWANDA.test(text)) return 3;
  if (EAST_AFRICA.test(text)) return 2;
  if (AFRICA.test(text)) return 1;
  if (o.remote_type === 'fully_remote' || WORLDWIDE.test(text)) return 1;
  return 0;
}

/**
 * Source scope (sources.config.scope):
 *   'africa_or_remote' -> keep listings in Africa or remote roles open worldwide (drops e.g. a company's US-only roles)
 *   'remote'           -> keep remote roles only
 *   absent             -> keep everything
 */
export function inScope(n, scope) {
  if (!scope) return true;
  if (scope === 'remote') return n.remote_type === 'fully_remote' || n.remote_type === 'remote_regions';
  if (scope === 'africa_or_remote') {
    const text = (n.locations ?? []).join(' | ');
    return RWANDA.test(text) || EAST_AFRICA.test(text) || AFRICA.test(text) || WORLDWIDE.test(text) || n.remote_type === 'fully_remote' || (n.remote_type === 'remote_regions' && /emea|africa|worldwide|anywhere/i.test(text));
  }
  return true;
}

/** Same apply page, ignoring tracking parameters, fragments, letter case of the host and a trailing slash. */
export function canonicalUrl(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|gh_src|source|src|ref|referrer|lever-source|oga)/i.test(k)) u.searchParams.delete(k);
    const path = u.pathname.replace(/\/+$/, '') || '/';
    return `${u.protocol}//${u.hostname.toLowerCase().replace(/^www\./, '')}${path}${u.search}`;
  } catch {
    return null;
  }
}
