// Translations load right after first paint instead of before it (saves ~13 KB gzipped on the first load).
// - `i18nReady` starts loading i18next immediately; lazy route chunks wait for it, so screens using react-i18next's
//   useTranslation() always render with i18next initialised.
// - `useT()` is for the few components in the first-load bundle (the app shell): it renders English from en.json
//   until i18next is ready, then switches to i18next (and the user's language) automatically.
import { useSyncExternalStore } from 'react';
import en from './locales/en.json';

let instance = null;
const listeners = new Set();
const emit = () => listeners.forEach((l) => l());

export const i18nReady = import('./index.js').then(async (m) => {
  await m.initPromise;
  instance = m.default;
  instance.on('languageChanged', emit);
  emit();
  return m;
});

/** Change language once i18next has loaded. */
export const setLocaleLater = (code) => i18nReady.then((m) => m.setLocale(code));

const lookup = (key) => key.split('.').reduce((o, k) => (o == null ? undefined : o[k]), en);

/** Minimal English fallback: nested keys, {{var}} interpolation and _one/_other plurals. */
export function fallbackT(key, opts = {}) {
  let s = opts.count != null ? lookup(`${key}_${opts.count === 1 ? 'one' : 'other'}`) ?? lookup(key) : lookup(key);
  if (typeof s !== 'string') return key;
  return s.replace(/\{\{(\w+)\}\}/g, (_, v) => (opts[v] != null ? String(opts[v]) : ''));
}

const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snapshot = () => (instance ? instance.language : 'boot');

export function useT() {
  useSyncExternalStore(subscribe, snapshot, () => 'boot');
  return { t: instance ? instance.t.bind(instance) : fallbackT };
}

/** React.lazy loader that waits for i18next, for route chunks that use useTranslation(). */
export const withI18n = (loader) => () => Promise.all([loader(), i18nReady]).then(([mod]) => mod);
