/** Thin wrapper over CrazyGames SDK v3. Every call is safe when the SDK is missing, blocked or slow. */

type AdType = 'midgame' | 'rewarded';
interface Sdk {
  init: () => Promise<void>;
  environment?: string;
  game: {
    gameplayStart: () => void; gameplayStop: () => void; loadingStart: () => void; loadingStop: () => void; happytime: () => void;
    reportGameCompletedPercentage?: (n: number) => void;
    settings?: { muteAudio?: boolean };
    addSettingsChangeListener?: (cb: (s: { muteAudio?: boolean }) => void) => void;
  };
  ad: { requestAd: (t: AdType, cb: { adStarted: () => void; adFinished: () => void; adError: (e: unknown) => void }) => void; hasAdblock?: () => Promise<boolean> };
  data?: { getItem: (k: string) => string | null; setItem: (k: string, v: string) => void };
  user?: { systemInfo?: { device?: { type?: string } } };
}
declare global { interface Window { CrazyGames?: { SDK?: Sdk }; __cgSdk?: 'ok' | 'fail' } }

const SAVE_KEY = 'bba-save';
/** Ads are switched on for the Full Launch build only: `VITE_ADS=1 npm run build`. */
export const ADS_BUILD = import.meta.env.VITE_ADS === '1' || (import.meta.env.DEV && location.search.includes('ads=1'));
const wait = (ms: number): Promise<'late'> => new Promise((r) => { setTimeout(() => r('late'), ms); });

export class Platform {
  private sdk: Sdk | null = null;
  private playing = false;
  private adblock = false;
  private adBusy = false;
  /** Set once an ad request says ads are off here; hides rewarded buttons that would do nothing. */
  private adsOff = false;
  onMute: (muted: boolean) => void = () => undefined;
  /** An ad that starts after the game stopped waiting for it still has to pause and silence play. */
  onLateAd: (showing: boolean) => void = () => undefined;

  async init(): Promise<void> {
    // The tag is async so a blocked or slow portal script can never hold up the game.
    for (let i = 0; i < 50 && !window.CrazyGames?.SDK && window.__cgSdk !== 'fail'; i += 1) await wait(50);
    const s = window.CrazyGames?.SDK;
    if (!s) return;
    try {
      const r = await Promise.race([s.init().then(() => 'ok' as const), wait(4000)]);
      if (r === 'late' || s.environment === 'disabled') return;
      this.sdk = s;
      s.game.loadingStart();
      this.onMute(Boolean(s.game.settings?.muteAudio));
      s.game.addSettingsChangeListener?.((v) => this.onMute(Boolean(v.muteAudio)));
      if (ADS_BUILD) this.adblock = Boolean(await Promise.race([s.ad.hasAdblock?.() ?? false, wait(1500).then(() => false)]));
    } catch { this.sdk = null; }
  }

  private safe(f: (s: Sdk) => void): void { try { if (this.sdk) f(this.sdk); } catch { /* the portal must never break play */ } }

  get muted(): boolean { return Boolean(this.sdk?.game.settings?.muteAudio); }
  get connected(): boolean { return this.sdk !== null; }
  /** Touch layout comes from the portal's device report, as its guidelines ask. */
  get mobile(): boolean {
    const t = this.sdk?.user?.systemInfo?.device?.type;
    if (t) return t !== 'desktop';
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  }

  loaded(): void { this.safe((s) => s.game.loadingStop()); }
  gameplay(on: boolean): void {
    if (on === this.playing) return;
    this.playing = on;
    this.safe((s) => (on ? s.game.gameplayStart() : s.game.gameplayStop()));
  }
  happy(): void { this.safe((s) => s.game.happytime()); }
  completion(pct: number): void { this.safe((s) => s.game.reportGameCompletedPercentage?.(pct)); }

  load(): string | null {
    try { const v = this.sdk?.data?.getItem(SAVE_KEY); if (v) return v; } catch { /* fall through */ }
    try { return localStorage.getItem(SAVE_KEY); } catch { return null; }
  }
  save(v: string): void {
    try {
      if (this.sdk?.data) { this.sdk.data.setItem(SAVE_KEY, v); return; }
    } catch { /* fall through */ }
    try { localStorage.setItem(SAVE_KEY, v); } catch { /* private mode */ }
  }

  get rewardedReady(): boolean { return ADS_BUILD && this.sdk !== null && !this.adblock && !this.adsOff && !this.adBusy; }

  /** Resolves true only when the ad really finished. */
  ad(type: AdType, onStart: () => void, onEnd: () => void): Promise<boolean> {
    if (!ADS_BUILD || !this.sdk || this.adBusy) return Promise.resolve(false);
    this.adBusy = true;
    return new Promise((resolve) => {
      let started = false;
      let done = false;
      let late = false;
      const end = (ok: boolean): void => {
        if (done) return;
        done = true;
        this.adBusy = false;
        if (started) onEnd();
        resolve(ok);
      };
      // Never leave the player stuck if the ad service does not answer.
      const guard = setTimeout(() => { if (!started) end(false); }, 6000);
      this.safe((s) => s.ad.requestAd(type, {
        adStarted: () => { if (done) { late = true; this.onLateAd(true); return; } started = true; clearTimeout(guard); onStart(); },
        adFinished: () => { clearTimeout(guard); if (late) this.onLateAd(false); end(true); },
        adError: (e) => {
          clearTimeout(guard);
          if (late) this.onLateAd(false);
          const code = typeof e === 'object' && e ? String((e as { code?: string }).code ?? '') : String(e);
          if (code === 'adsDisabled' || code === 'adblock') this.adsOff = true;
          end(false);
        },
      }));
    });
  }
}
