import { ogImage } from '../_lib/public-handlers.js';

export const onRequestGet = ({ params, env }) => ogImage(params.slug, env);
