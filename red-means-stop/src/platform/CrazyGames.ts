/**
 * CrazyGames SDK v3 wrapper with a standalone fallback.
 *
 * The SDK script is only injected when the game runs on a CrazyGames domain (or when explicitly
 * requested with ?crazysdk=1 for local QA in the SDK's own 'local' environment). Elsewhere the game
 * runs standalone: no SDK calls, no ads, no simulated responses.
 *
 * Docs verified 2026-12-17: https://docs.crazygames.com/sdk/intro, /sdk/game, /sdk/video-ads, /sdk/data,
 * /requirements/ads. Notes applied: init() must resolve before any other call; on non-CrazyGames
 * domains the environment becomes 'disabled' and calls throw, so we guard every call; mute audio and
 * pause only once an ad actually starts; resume on finish or error; gameplayStart/Stop around play.
 */

export type SdkEnvironment = 'uninitialized' | 'local' | 'crazygames' | 'disabled' | 'standalone';

interface CGAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error: unknown) => void;
}

interface CGSDK {
  init(): Promise<void>;
  environment: string;
  game: {
    loadingStart(): void;
    loadingStop(): void;
    gameplayStart(): void;
    gameplayStop(): void;
    happytime(): void;
    settings?: { muteAudio?: boolean; disableChat?: boolean };
    addSettingsChangeListener?(fn: (s: { muteAudio?: boolean }) => void): void;
  };
  ad: {
    requestAd(type: 'midgame' | 'rewarded', cb: CGAdCallbacks): void;
    hasAdblock(): Promise<boolean>;
  };
  user?: {
    systemInfo?: { locale?: string; countryCode?: string; device?: { type?: 'desktop' | 'tablet' | 'mobile' } };
  };
  data?: {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
    removeItem(key: string): void;
  };
}

declare global {
  interface Window { CrazyGames?: { SDK: CGSDK } }
}

const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';

export class Platform {
  env: SdkEnvironment = 'standalone';
  private sdk: CGSDK | null = null;
  private inGameplay = false;
  private lastAdAt = 0;
  private playSecondsSinceAd = 0;
  adPlaying = false;
  onMuteChange: ((muted: boolean) => void) | null = null;
  onAdPause: ((paused: boolean) => void) | null = null;

  get available() { return !!this.sdk && (this.env === 'crazygames' || this.env === 'local'); }

  async init(): Promise<void> {
    const host = location.hostname;
    const wanted = /crazygames\./i.test(host) || new URLSearchParams(location.search).get('crazysdk') === '1';
    if (!wanted) { this.env = 'standalone'; return; }
    try {
      await this.loadScript(6000);
      const sdk = window.CrazyGames?.SDK;
      if (!sdk) throw new Error('SDK global missing');
      await Promise.race([sdk.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('SDK init timeout')), 8000))]);
      const env = sdk.environment as SdkEnvironment;
      if (env === 'crazygames' || env === 'local') {
        this.sdk = sdk;
        this.env = env;
        sdk.game.addSettingsChangeListener?.((s) => {
          if (typeof s.muteAudio === 'boolean') this.onMuteChange?.(s.muteAudio);
        });
      } else this.env = 'disabled';
    } catch (e) {
      console.warn('[platform] CrazyGames SDK unavailable, running standalone', e);
      this.sdk = null;
      this.env = 'standalone';
    }
  }

  private loadScript(timeout: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (window.CrazyGames?.SDK) { resolve(); return; }
      const s = document.createElement('script');
      s.src = SDK_URL;
      s.async = true;
      const t = setTimeout(() => reject(new Error('SDK load timeout')), timeout);
      s.onload = () => { clearTimeout(t); resolve(); };
      s.onerror = () => { clearTimeout(t); reject(new Error('SDK load error')); };
      document.head.appendChild(s);
    });
  }

  /** Player locale from the SDK (e.g. "pt-BR"); null when standalone. */
  get locale(): string | null {
    if (!this.available) return null;
    try { return this.sdk!.user?.systemInfo?.locale ?? null; } catch { return null; }
  }

  get initialMute(): boolean { return !!this.sdk?.game.settings?.muteAudio; }

  private call(fn: () => void) {
    if (!this.available) return;
    try { fn(); } catch (e) { console.warn('[platform] SDK call failed', e); }
  }

  loadingStart() { this.call(() => this.sdk!.game.loadingStart()); }
  loadingStop() { this.call(() => this.sdk!.game.loadingStop()); }

  gameplayStart() {
    if (this.inGameplay) return;
    this.inGameplay = true;
    this.call(() => this.sdk!.game.gameplayStart());
  }

  gameplayStop() {
    if (!this.inGameplay) return;
    this.inGameplay = false;
    this.call(() => this.sdk!.game.gameplayStop());
  }

  happytime() { this.call(() => this.sdk!.game.happytime()); }

  /** Count active-play seconds so midgame ads only follow a meaningful amount of gameplay. */
  tickPlay(dt: number) { this.playSecondsSinceAd += dt; }

  /**
   * Midgame ad at a natural break (between levels). Resolves when the game may continue.
   * Never called during the tutorial or active play. Skipped silently when unavailable.
   */
  midgame(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.available || this.playSecondsSinceAd < 90 || performance.now() - this.lastAdAt < 120000) { resolve(); return; }
      let started = false;
      const done = () => {
        if (started) { this.adPlaying = false; this.onAdPause?.(false); }
        this.lastAdAt = performance.now();
        this.playSecondsSinceAd = 0;
        resolve();
      };
      try {
        this.sdk!.ad.requestAd('midgame', {
          adStarted: () => { started = true; this.adPlaying = true; this.onAdPause?.(true); },
          adFinished: done,
          adError: () => done(),
        });
      } catch { done(); }
    });
  }

  /** Rewarded ad: resolves true only when the ad finished. Never rewards on error. */
  rewarded(): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.available) { resolve(false); return; }
      let started = false;
      try {
        this.sdk!.ad.requestAd('rewarded', {
          adStarted: () => { started = true; this.adPlaying = true; this.onAdPause?.(true); },
          adFinished: () => { if (started) { this.adPlaying = false; this.onAdPause?.(false); } resolve(true); },
          adError: () => { if (started) { this.adPlaying = false; this.onAdPause?.(false); } resolve(false); },
        });
      } catch { resolve(false); }
    });
  }

  get canShowRewarded() { return this.available; }

  /** CrazyGames data module (cloud save for logged-in players), when available. */
  get dataBackend() {
    const d = this.sdk?.data;
    if (!this.available || !d) return null;
    return {
      getItem: (k: string) => d.getItem(k),
      setItem: (k: string, v: string) => d.setItem(k, v),
      removeItem: (k: string) => d.removeItem(k),
    };
  }
}
