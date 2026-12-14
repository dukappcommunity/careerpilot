// Admin curation (scholarships and one-off listings). Nothing is fetched on a schedule: staff submit an official URL
// in the admin tool, the LLM extracts the fields, and an admin approves before the listing is published.
export const meta = { id: 'manual', type: 'mixed', accessMethod: 'manual_curation', docs: null };

export async function fetch() {
  return { items: [] };
}

export function normalize(raw) {
  return { ...raw, apply_routes: raw.apply_email ? ['email', 'link'] : ['link'] };
}

export const applyRoute = (listing) => (listing?.apply_email ? ['email', 'link'] : ['link']);
