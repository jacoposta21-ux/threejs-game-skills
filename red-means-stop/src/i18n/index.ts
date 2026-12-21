/**
 * Minimal i18n: the English source string is the key. `t('Deliver {n} vehicles', { n: 25 })`
 * looks the phrase up in the active dictionary and falls back to English, so a missing
 * translation never breaks the UI. `npm run test:unit` checks every locale covers every key.
 */
import it from './locales/it';
import es from './locales/es';
import pt from './locales/pt';
import fr from './locales/fr';
import de from './locales/de';
import ru from './locales/ru';
import tr from './locales/tr';
import pl from './locales/pl';

export type Lang = 'en' | 'it' | 'es' | 'pt' | 'fr' | 'de' | 'ru' | 'tr' | 'pl';
export type Dict = Record<string, string>;

/** Languages in the order the settings screen lists them, each named in its own language. */
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Español' },
  { id: 'pt', name: 'Português' },
  { id: 'fr', name: 'Français' },
  { id: 'de', name: 'Deutsch' },
  { id: 'it', name: 'Italiano' },
  { id: 'ru', name: 'Русский' },
  { id: 'tr', name: 'Türkçe' },
  { id: 'pl', name: 'Polski' },
];

export const DICTS: Record<Exclude<Lang, 'en'>, Dict> = { it, es, pt, fr, de, ru, tr, pl };

let lang: Lang = 'en';
let dict: Dict = {};
const listeners = new Set<(l: Lang) => void>();

export function getLang(): Lang { return lang; }

export function setLang(l: Lang) {
  if (!LANGS.some((x) => x.id === l)) l = 'en';
  lang = l;
  dict = l === 'en' ? {} : DICTS[l];
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  for (const fn of listeners) fn(l);
}

export function onLangChange(fn: (l: Lang) => void) { listeners.add(fn); return () => listeners.delete(fn); }

/** Picks a supported language from a BCP-47 locale such as "pt-BR"; English otherwise. */
export function langFromLocale(locale: string | undefined | null): Lang {
  const base = (locale ?? '').toLowerCase().split(/[-_]/)[0];
  return (LANGS.find((x) => x.id === base)?.id) ?? 'en';
}

/** Marks a literal as a translation key for the extractor; returns it unchanged. */
export const tk = (key: string) => key;

export function t(key: string, params?: Record<string, string | number>): string {
  let s = dict[key] ?? key;
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
  return s;
}

/** Locale-aware integer formatting for scores. */
export function fmtNum(n: number): string {
  return Math.round(n).toLocaleString(lang === 'en' ? 'en-US' : lang);
}
