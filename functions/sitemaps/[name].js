import { publicEnv, sitemap } from '../_lib/public-handlers.js';

export const onRequestGet = ({ params, env, request }) => sitemap(params.name, env, publicEnv(env).siteUrl ?? new URL(request.url).origin);
