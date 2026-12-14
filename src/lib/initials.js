// Kept separate from format.js so the app shell does not pull date-fns into the first load.
export const initials = (s = '') => s.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
