// Cloudflare Pages: the home page lists open jobs, so it is rendered live at the edge (cached briefly).
import { renderPublic } from './_lib/edge.js';

export const onRequestGet = (context) => renderPublic(context);
