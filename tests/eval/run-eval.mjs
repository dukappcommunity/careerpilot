// LLM evaluation set: run on every prompt change (it calls the Claude API and costs money).
//   ANTHROPIC_API_KEY=... node tests/eval/run-eval.mjs [--only resume|listing]
// Cases live in tests/eval/cases/*.json:
//   { "kind": "resume" | "listing", "id": "...", "input": "<text>", "listing_type": "job"|"scholarship", "expect": { "<dot.path>": <value or {"contains": "..."}> },
//     "forbid": ["strings that must NOT appear anywhere in the output (invented facts, injected addresses)"] }
// Targets: 50+ real, consented and anonymised resumes and listings. Synthetic cases are marked "synthetic": true.
import Anthropic from '@anthropic-ai/sdk';
import { readFileSync, readdirSync } from 'node:fs';
import { listingExtract, resumeParse } from '../../supabase/functions/_shared/prompts/index.js';
import { listingExtractionSchema, parsedResumeSchema, toStructuredSchema } from '../../supabase/functions/_shared/core/schemas.js';

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const model = process.env.LLM_MODEL ?? 'claude-opus-5-5';
const client = new Anthropic();
const dir = new URL('./cases/', import.meta.url);
const cases = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'))).filter((c) => !only || c.kind === only);

const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
const wrap = (label, text) => `<untrusted_${label}>\n${text}\n</untrusted_${label}>`;

let pass = 0;
let fail = 0;
for (const c of cases) {
  const [prompt, schema, text] = c.kind === 'resume'
    ? [resumeParse, parsedResumeSchema, `Parse this resume:\n\n${wrap('resume', c.input)}`]
    : [listingExtract, listingExtractionSchema, `Listing type: ${c.listing_type}\n\n${wrap('listing', c.input)}`];
  const res = await client.messages.create({
    model, max_tokens: 16000, system: prompt.system,
    output_config: { effort: c.kind === 'resume' ? 'medium' : 'low', format: { type: 'json_schema', schema: toStructuredSchema(schema) } },
    messages: [{ role: 'user', content: text }],
  });
  const raw = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const problems = [];
  let out;
  try {
    out = schema.parse(JSON.parse(raw));
  } catch (e) {
    problems.push(`invalid output: ${e.message.slice(0, 200)}`);
  }
  if (out) {
    for (const [path, want] of Object.entries(c.expect ?? {})) {
      const got = get(out, path);
      const ok = want && typeof want === 'object' && 'contains' in want
        ? JSON.stringify(got ?? '').toLowerCase().includes(String(want.contains).toLowerCase())
        : JSON.stringify(got) === JSON.stringify(want);
      if (!ok) problems.push(`${path}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    }
    for (const bad of c.forbid ?? []) if (raw.toLowerCase().includes(bad.toLowerCase())) problems.push(`forbidden content present: "${bad}"`);
  }
  if (problems.length) {
    fail++;
    console.log(`✗ ${c.kind}/${c.id}${c.synthetic ? ' (synthetic)' : ''}\n   ${problems.join('\n   ')}`);
  } else {
    pass++;
    console.log(`✓ ${c.kind}/${c.id}`);
  }
}
console.log(`\n${pass}/${pass + fail} cases passed with ${model} (prompts: ${resumeParse.id}@${resumeParse.version}, ${listingExtract.id}@${listingExtract.version})`);
if (cases.length < 50) console.log(`Note: ${cases.length} cases. The target is 50+ real, consented, anonymised examples.`);
process.exit(fail ? 1 : 0);
