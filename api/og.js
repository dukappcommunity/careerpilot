// Vercel: /og/<slug> share images.
import { ogImage } from '../functions/_lib/public-handlers.js';

export async function GET(request) {
  return ogImage(new URL(request.url).searchParams.get('slug'), process.env);
}
