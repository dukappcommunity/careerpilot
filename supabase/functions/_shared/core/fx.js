// Daily exchange rates (base USD) from ExchangeRate-API's open-access endpoint: no key, refreshed daily,
// attribution required ("Rates By Exchange Rate API"). On any failure the previous rates are kept.
export const FX_URL = 'https://open.er-api.com/v6/latest/USD';
export const FX_ATTRIBUTION = { label: 'Rates By Exchange Rate API', url: 'https://www.exchangerate-api.com' };

/** @returns {Promise<{ rows: {currency, usd_rate, as_of, source}[] } | { error: string }>} */
export async function fetchUsdRates(fetchFn = globalThis.fetch) {
  let body;
  try {
    const res = await fetchFn(FX_URL, { headers: { Accept: 'application/json' } });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    body = await res.json();
  } catch (e) {
    return { error: e.message };
  }
  if (body?.result !== 'success' || !body.rates || body.base_code !== 'USD') return { error: 'Unexpected response' };
  const asOf = new Date((body.time_last_update_unix ?? Date.now() / 1000) * 1000).toISOString().slice(0, 10);
  const rows = Object.entries(body.rates)
    .filter(([c, r]) => /^[A-Z]{3}$/.test(c) && Number.isFinite(r) && r > 0)
    .map(([currency, usd_rate]) => ({ currency, usd_rate, as_of: asOf, source: 'exchangerate-api' }));
  if (rows.length < 50 || !rows.some((r) => r.currency === 'USD')) return { error: 'Too few rates' };
  return { rows };
}
