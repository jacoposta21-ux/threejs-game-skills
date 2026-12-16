/**
 * Lightweight i18n. The game is written in English; every display sink (HUD, menus, 3D signs)
 * passes its English text through `tr()`. Dictionaries are keyed by line number of `en.txt`.
 * Keys containing `{0}`, `{1}`… are patterns for composed strings; their captured parts are
 * translated recursively, so names and numbers pass through untouched.
 */
import EN from './en.txt?raw';
import IT from './it.txt?raw';
import ES from './es.txt?raw';
import PT from './pt.txt?raw';
import FR from './fr.txt?raw';
import DE from './de.txt?raw';

export type Lang = 'en' | 'it' | 'es' | 'pt' | 'fr' | 'de';
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'it', name: 'Italiano' },
  { id: 'es', name: 'Español' },
  { id: 'pt', name: 'Português' },
  { id: 'fr', name: 'Français' },
  { id: 'de', name: 'Deutsch' },
];
const RAW: Record<Exclude<Lang, 'en'>, string> = { it: IT, es: ES, pt: PT, fr: FR, de: DE };

const enLines = EN.split('\n');
const exact = new Map<string, number>();
interface Pattern {
  id: number;
  re: RegExp;
  weight: number;
}
const patterns: Pattern[] = [];
enLines.forEach((s, i) => {
  if (!s) return;
  if (/\{\d\}/.test(s)) {
    const parts = s.split(/(\{\d\})/);
    const src = parts.map((p) => (/^\{\d\}$/.test(p) ? '(.*?)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
    patterns.push({ id: i, re: new RegExp(`^${src}$`, 's'), weight: s.replace(/\{\d\}/g, '').length });
  } else exact.set(s.trim(), i);
});
patterns.sort((a, b) => b.weight - a.weight);

let lang: Lang = 'en';
let table: string[] = [];
const cache = new Map<string, string>();
const miss = new Set<string>();

function parse(raw: string): string[] {
  const out: string[] = [];
  for (const line of raw.split('\n')) {
    const k = line.indexOf('|');
    if (k <= 0) continue;
    const n = Number(line.slice(0, k));
    if (Number.isFinite(n)) out[n] = line.slice(k + 1);
  }
  return out;
}

export function getLang(): Lang {
  return lang;
}

export function setLang(l: string): void {
  const next = (LANGS.some((x) => x.id === l) ? l : 'en') as Lang;
  lang = next;
  table = next === 'en' ? [] : parse(RAW[next]);
  cache.clear();
  document.documentElement.lang = next;
}

export function detectLang(): Lang {
  const list = [...(navigator.languages ?? []), navigator.language ?? 'en'];
  for (const l of list) {
    const c = String(l).slice(0, 2).toLowerCase();
    if (LANGS.some((x) => x.id === c)) return c as Lang;
  }
  return 'en';
}

/** Returns [translation, fully translated?]. Text without letters (numbers, icons) counts as translated. */
function lookup(s: string, depth: number, record: boolean): [string, boolean] {
  const id = exact.get(s);
  if (id !== undefined) return [table[id] ?? s, true];
  if (!/[A-Za-z]{2}/.test(s.replace(/<[^>]*>/g, ''))) return [s, true];
  if (depth > 3) return [s, false];
  // Several patterns can match ("Zap {0}" and "{0}…"): prefer one whose parts all translate.
  let fallback: string | null = null;
  for (const p of patterns) {
    const m = p.re.exec(s);
    if (!m) continue;
    const out = table[p.id];
    if (!out) continue;
    let ok = true;
    const r = out.replace(/\{(\d)\}/g, (_, d: string) => {
      const [t, good] = core(m[Number(d) + 1] ?? '', depth + 1, false);
      ok &&= good;
      return t;
    });
    if (ok) return [r, true];
    fallback ??= r;
  }
  if (record && miss.size < 3000) miss.add(s);
  return [fallback ?? s, false];
}

function core(s: string, depth: number, record: boolean): [string, boolean] {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!;
  if (!m[2]) return [s, true];
  const [t, ok] = lookup(m[2], depth, record);
  return [m[1] + t + m[3], ok];
}

/** Translate a display string (plain text or simple HTML). */
export function tr(s: string): string {
  if (lang === 'en' || !s) return s;
  let r = cache.get(s);
  if (r !== undefined) return r;
  r = core(s, 0, true)[0];
  if (cache.size > 4000) cache.clear();
  cache.set(s, r);
  return r;
}

/** Translate a pattern key and fill its placeholders with already-display-ready values. */
export function trf(key: string, ...args: (string | number)[]): string {
  const id = exact.get(key);
  const t = id !== undefined && lang !== 'en' ? (table[id] ?? key) : key;
  return t.replace(/\{(\d)\}/g, (_, d: string) => String(args[Number(d)] ?? ''));
}

const ATTRS = ['aria-label', 'title', 'alt', 'placeholder'];
/** Translate every text node and label attribute under a DOM element, in place. */
export function trDom(root: Element): void {
  if (lang === 'en') return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  for (const t of nodes) {
    const v = t.nodeValue ?? '';
    if (!/[A-Za-z]{2}/.test(v)) continue;
    const r = tr(v);
    if (r !== v) t.nodeValue = r;
  }
  root.querySelectorAll('[aria-label],[title],[alt],[placeholder]').forEach((el) => {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && /[A-Za-z]{2}/.test(v)) el.setAttribute(a, tr(v));
    }
  });
}

/** Dev helper: English strings that reached a sink without a dictionary entry. */
export function i18nMisses(): string[] {
  return [...miss];
}
(window as unknown as { __i18nMiss: () => string[] }).__i18nMiss = i18nMisses;

const statics: { node: Text | Element; attr: string | null; en: string }[] = [];
/** Static page chrome (index.html): remember the English once, re-translate on every language change. */
export function trStatic(root: Element): void {
  if (!statics.length) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const v = n.nodeValue ?? '';
      if (/[A-Za-z]{2}/.test(v)) statics.push({ node: n as Text, attr: null, en: v });
    }
    root.querySelectorAll('[aria-label],[title],[alt]').forEach((el) => {
      for (const a of ATTRS) {
        const v = el.getAttribute(a);
        if (v && /[A-Za-z]{2}/.test(v)) statics.push({ node: el, attr: a, en: v });
      }
    });
  }
  for (const s of statics) {
    if (s.attr) (s.node as Element).setAttribute(s.attr, tr(s.en));
    else s.node.nodeValue = tr(s.en);
  }
}
