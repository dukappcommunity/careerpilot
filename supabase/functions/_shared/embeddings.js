// Embeddings (512 dims, cosine). Voyage AI when VOYAGE_API_KEY is set (Anthropic's recommended embeddings
// provider); otherwise a deterministic hashed bag-of-words vector so local development and tests work offline.
// 512 dims (Voyage supports 256/512/1024/2048): half the storage of 1024 on the 500 MB Free-plan database.
export const DIMS = 512;

function hashedEmbedding(text) {
  const v = new Float32Array(DIMS);
  const tokens = String(text).toLowerCase().match(/[a-z0-9+#.]{2,}/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    for (const t of [tokens[i], i + 1 < tokens.length ? `${tokens[i]} ${tokens[i + 1]}` : null]) {
      if (!t) continue;
      let h = 2166136261;
      for (let j = 0; j < t.length; j++) h = Math.imul(h ^ t.charCodeAt(j), 16777619) >>> 0;
      v[h % DIMS] += (h & 1 ? 1 : -1) * (t.includes(' ') ? 0.5 : 1);
    }
  }
  const norm = Math.hypot(...v) || 1;
  return [...v].map((x) => x / norm);
}

/** @param {string[]} texts @param {'document'|'query'} inputType */
export async function embed(texts, inputType = 'document') {
  const key = Deno.env.get('VOYAGE_API_KEY');
  if (!key) return texts.map(hashedEmbedding);
  const res = await fetch('https://api.voyageai.com/v1/embeddings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: texts.map((t) => String(t).slice(0, 30000)), model: Deno.env.get('EMBEDDING_MODEL') ?? 'voyage-3.5', input_type: inputType, output_dimension: DIMS }),
  });
  if (!res.ok) throw new Error(`Embeddings error ${res.status}`);
  const body = await res.json();
  return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}

/** pgvector literal */
export const toVector = (arr) => `[${arr.map((x) => Number(x).toFixed(6)).join(',')}]`;

export function profileText(profile = {}, prefs = {}) {
  const d = profile.data ?? profile;
  return [
    d.headline, d.summary,
    ...(d.experience ?? []).map((e) => `${e.title} at ${e.employer}. ${(e.achievements ?? []).join(' ')}`),
    ...(d.education ?? []).map((e) => `${e.degree ?? e.level ?? ''} ${e.field ?? ''} ${e.institution}`),
    `Skills: ${(d.skills ?? []).map((s) => s.name).join(', ')}`,
    `Targets: ${(prefs.job?.target_titles ?? []).join(', ')} ${(prefs.scholarship?.fields ?? []).join(', ')}`,
    `Interests: ${[...(d.interests ?? []), ...(prefs.interests ?? [])].join(', ')}`,
  ].filter(Boolean).join('\n');
}

export function listingText(o) {
  return [o.title, o.organization, o.summary, `Skills: ${(o.skills ?? []).join(', ')}`, (o.requirements ?? []).join('; '), (o.fields_of_study ?? []).join(', '), (o.description_md ?? '').slice(0, 6000)]
    .filter(Boolean).join('\n');
}
