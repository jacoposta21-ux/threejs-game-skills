/** Thin CrazyGames SDK v3 wrapper. Every call is safe when the SDK is absent. */
type AdCallbacks = { adStarted: () => void; adError: (e: { code?: string }) => void; adFinished: () => void };
type Settings = { muteAudio?: boolean };
interface CrazySDK {
  init(): Promise<void>;
  environment: string;
  game: {
    gameplayStart(): void; gameplayStop(): void; loadingStart(): void; loadingStop(): void; happytime(): void;
    reportGameCompletedPercentage?(n: number): void;
    settings?: Settings;
    addSettingsChangeListener?(l: (s: Settings) => void): void;
  };
  ad: { requestAd(type: 'midgame' | 'rewarded', cb: AdCallbacks): void; hasAdblock(): Promise<boolean> };
  data: { getItem(k: string): string | null; setItem(k: string, v: string): void };
  user?: { systemInfo?: { locale?: string; device?: { type?: string } } };
}
declare global { interface Window { CrazyGames?: { SDK: CrazySDK } } }

const URL_V3 = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
/** Basic Launch disallows ads: only `npm run build:full` turns ad surfaces on. */
const ADS = import.meta.env.VITE_ADS === '1';

let sdk: CrazySDK | null = null;
let playing = false;
let adblock = false;
let adsOff = !ADS;

function shouldLoad(): boolean {
  const q = new URLSearchParams(location.search);
  if (q.has('noSdk')) return false;
  if (q.has('useLocalSdk') || location.hostname.includes('crazygames')) return true;
  let framed = true;
  try { framed = window.self !== window.top; } catch { /* cross-origin parent */ }
  // srcdoc/blob previews are framed too, but can never be the portal.
  return framed && location.protocol === 'https:' && import.meta.env.VITE_STANDALONE !== '1';
}

function guard(fn: (s: CrazySDK) => void): void {
  if (!sdk) return;
  try { fn(sdk); } catch (e) { console.warn('[sdk]', e); }
}

export async function initSdk(onMute: (muted: boolean) => void): Promise<void> {
  if (!shouldLoad()) return;
  const boot = async (): Promise<void> => {
    await new Promise<void>((res, rej) => {
      const el = document.createElement('script');
      el.src = URL_V3; el.onload = () => res(); el.onerror = () => rej(new Error('sdk script failed'));
      document.head.appendChild(el);
    });
    const s = window.CrazyGames?.SDK;
    if (!s) return;
    await s.init();
    if (s.environment === 'disabled') return;
    sdk = s;
    guard((k) => {
      k.game.loadingStart();
      onMute(!!k.game.settings?.muteAudio);
      k.game.addSettingsChangeListener?.((n) => onMute(!!n.muteAudio));
    });
    if (ADS) s.ad.hasAdblock().then((b) => { adblock = b; }).catch(() => { /* treated as no adblock */ });
  };
  await Promise.race([boot().catch((e) => console.warn('[sdk]', e)), new Promise<void>((r) => setTimeout(r, 7500))]);
}

export const loadingDone = (): void => guard((s) => s.game.loadingStop());
export function gameplay(on: boolean): void {
  if (on === playing) return;
  playing = on;
  guard((s) => (on ? s.game.gameplayStart() : s.game.gameplayStop()));
}
export const happy = (): void => guard((s) => s.game.happytime());
export const reportProgress = (pct: number): void => guard((s) => s.game.reportGameCompletedPercentage?.(Math.round(pct)));

export const rewardedAvailable = (): boolean => !!sdk && !adsOff && !adblock;

let busy = false;
/** Resolves true only when the ad really finished. `onAudio(false)` fires when it actually starts. */
export function showAd(type: 'midgame' | 'rewarded', onAudio: (on: boolean) => void): Promise<boolean> {
  if (!sdk || adsOff || busy) return Promise.resolve(false);
  busy = true;
  const s = sdk;
  return new Promise((resolve) => {
    let started = false, ended = false;
    const end = (ok: boolean): void => {
      if (ended) return;
      ended = true; busy = false;
      if (started) onAudio(true);
      resolve(ok);
    };
    try {
      s.ad.requestAd(type, {
        adStarted: () => { started = true; onAudio(false); },
        adFinished: () => end(true),
        adError: (e) => { if (e?.code?.startsWith('adsDisabled')) adsOff = true; if (e?.code === 'adblock') adblock = true; end(false); },
      });
    } catch { end(false); }
  });
}

export function loadRaw(k: string): string | null {
  try { const v = sdk?.data.getItem(k); if (v) return v; } catch { /* data module off */ }
  try { return localStorage.getItem(k); } catch { return null; }
}
export function saveRaw(k: string, v: string): void {
  try { sdk?.data.setItem(k, v); } catch { /* data module off */ }
  try { localStorage.setItem(k, v); } catch { /* storage blocked */ }
}
export const locale = (): string => sdk?.user?.systemInfo?.locale || navigator.language || 'en';
export function isTouch(): boolean {
  const t = sdk?.user?.systemInfo?.device?.type;
  if (t) return t !== 'desktop';
  return matchMedia('(pointer: coarse)').matches;
}
