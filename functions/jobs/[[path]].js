// Edge-rendered public pages (listing, category/country/level and guide pages).
import { renderPublic } from '../_lib/edge.js';

export const onRequestGet = (context) => renderPublic(context);
