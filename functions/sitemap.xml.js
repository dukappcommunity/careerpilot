import { publicEnv, sitemapIndex } from './_lib/public-handlers.js';

export const onRequestGet = ({ request, env }) => sitemapIndex(publicEnv(env).siteUrl ?? new URL(request.url).origin);
