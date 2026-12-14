import { describe, expect, it } from 'vitest';
import { fallbackT, i18nReady } from '@/i18n/lazy';
import en from '@/i18n/locales/en.json';

describe('lazy translations', () => {
  it('fallback renders English with interpolation and plurals before i18next loads', () => {
    expect(fallbackT('nav.home')).toBe('Home');
    expect(fallbackT('greeting.morning', { name: 'Aline' })).toBe('Good morning, Aline.');
    expect(fallbackT('greeting.matches', { count: 1 })).toBe('1 new match today');
    expect(fallbackT('greeting.matches', { count: 12 })).toBe('12 new matches today');
    expect(fallbackT('missing.key')).toBe('missing.key');
  });
  it('the fallback and i18next give the same English output', async () => {
    const { default: i18n } = await i18nReady;
    for (const [k, opts] of [['nav.settings', {}], ['greeting.evening', { name: 'Jean' }], ['home.rulesActive', { count: 3 }]]) {
      expect(fallbackT(k, opts)).toBe(i18n.t(k, opts));
    }
    expect(Object.keys(en).length).toBeGreaterThan(5);
  });
});
