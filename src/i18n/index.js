// i18next + react-i18next. Loaded after first paint (see ./lazy.js) to keep the app's first-load JS within budget.
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import { LOCALES } from './locales.js';

export { LOCALES };

const loaders = { fr: () => import('./locales/fr.json'), rw: () => import('./locales/rw.json') };

export const initPromise = i18n.use(initReactI18next).init({
  resources: { en: { translation: en } },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React escapes
  returnNull: false,
});

/** Load a locale on demand (English is bundled; others are split chunks). */
export async function setLocale(code) {
  await initPromise;
  if (code !== 'en' && !i18n.hasResourceBundle(code, 'translation') && loaders[code]) {
    const mod = await loaders[code]();
    i18n.addResourceBundle(code, 'translation', mod.default ?? mod, true, true);
  }
  await i18n.changeLanguage(code);
  document.documentElement.lang = code;
}

export default i18n;
