/**
 * CrazyGames HTML5 SDK v3 wrapper (verified against docs.crazygames.com/sdk:
 * intro, game, video-ads, data). Every call is optional: when the SDK is missing,
 * blocked, or the environment is `disabled`, the game runs standalone.
 *
 *   SDK.init()                         async, must be awaited
 *   SDK.environment                    'local' | 'crazygames' | 'disabled' | 'uninitialized'
 *   SDK.game.loadingStart/Stop()
 *   SDK.game.gameplayStart/Stop()
 *   SDK.game.happytime()
 *   SDK.game.settings.muteAudio        + addSettingsChangeListener(fn)
 *   SDK.ad.requestAd('midgame'|'rewarded', { adStarted, adFinished, adError })
 *   SDK.ad.hasAdblock()
 *   SDK.data.getItem/setItem/removeItem/clear   (localStorage-like, 1 MB)
 */

interface CGSettings {
  muteAudio?: boolean;
  disableChat?: boolean;
}
interface CGSdk {
  init(): Promise<void>;
  environment: string;
  game: {
    loadingStart(): void;
    loadingStop(): void;
    gameplayStart(): void;
    gameplayStop(): void;
    happytime(): void;
    settings?: CGSettings;
    addSettingsChangeListener?(fn: (s: CGSettings) => void): void;
  };
  ad: {
    requestAd(type: 'midgame' | 'rewarded', cb: { adStarted: () => void; adFinished: () => void; adError: (e: { code: string; message: string }) => void }): void;
    hasAdblock(): Promise<boolean>;
  };
  data?: {
    getItem(k: string): string | null;
    setItem(k: string, v: string): void;
    removeItem(k: string): void;
  };
}

const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';

export type AdHooks = { onStart: () => void; onEnd: () => void };

export class CrazyGamesService {
  private sdk: CGSdk | null = null;
  environment: string = 'standalone';
  private inGameplay = false;
  private adBusy = false;
  adsAvailable = false;
  onMuteChange: ((muted: boolean) => void) | null = null;
  adHooks: AdHooks = { onStart: () => {}, onEnd: () => {} };

  /** Loads and initialises the SDK without blocking the game. Resolves when ready or given up. */
  async init(): Promise<void> {
    const params = new URLSearchParams(location.search);
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
    if (params.has('nosdk') || (local && !params.has('useLocalSdk'))) return; // standalone dev
    try {
      await this.loadScript();
      const w = window as unknown as { CrazyGames?: { SDK?: CGSdk } };
      const sdk = w.CrazyGames?.SDK;
      if (!sdk) return;
      await Promise.race([sdk.init(), new Promise((_, rej) => setTimeout(() => rej(new Error('sdk init timeout')), 9000))]);
      this.environment = sdk.environment;
      if (sdk.environment === 'disabled') return;
      this.sdk = sdk;
      this.adsAvailable = true;
      try {
        if (await sdk.ad.hasAdblock()) this.adsAvailable = false;
      } catch {
        /* ignore */
      }
      const s = sdk.game.settings;
      if (s?.muteAudio) this.onMuteChange?.(true);
      sdk.game.addSettingsChangeListener?.((ns) => this.onMuteChange?.(!!ns.muteAudio));
    } catch (e) {
      console.info('[Perfect Hue] CrazyGames SDK unavailable, running standalone.', e);
      this.sdk = null;
    }
  }

  private loadScript(): Promise<void> {
    return new Promise((resolve, reject) => {
      if ((window as unknown as { CrazyGames?: unknown }).CrazyGames) return resolve();
      const s = document.createElement('script');
      s.src = SDK_URL;
      s.async = true;
      const timer = setTimeout(() => reject(new Error('sdk load timeout')), 8000);
      s.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      s.onerror = () => {
        clearTimeout(timer);
        reject(new Error('sdk load failed'));
      };
      document.head.appendChild(s);
    });
  }

  get active(): boolean {
    return !!this.sdk;
  }

  private safe(fn: (sdk: CGSdk) => void): void {
    if (!this.sdk) return;
    try {
      fn(this.sdk);
    } catch (e) {
      console.warn('[Perfect Hue] SDK call failed', e);
    }
  }

  loadingStart(): void {
    this.safe((s) => s.game.loadingStart());
  }
  loadingStop(): void {
    this.safe((s) => s.game.loadingStop());
  }
  gameplayStart(): void {
    if (this.inGameplay) return;
    this.inGameplay = true;
    this.safe((s) => s.game.gameplayStart());
  }
  gameplayStop(): void {
    if (!this.inGameplay) return;
    this.inGameplay = false;
    this.safe((s) => s.game.gameplayStop());
  }
  happytime(): void {
    this.safe((s) => s.game.happytime());
  }

  /** Midgame ad at a natural break (between levels). Always resolves; never blocks progress on errors. */
  midgame(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.sdk || this.adBusy) return resolve();
      this.adBusy = true;
      let started = false;
      const done = () => {
        this.adBusy = false;
        if (started) this.adHooks.onEnd();
        resolve();
      };
      this.safe((s) =>
        s.ad.requestAd('midgame', {
          adStarted: () => {
            started = true;
            this.adHooks.onStart();
          },
          adFinished: done,
          adError: done,
        }),
      );
      if (!this.sdk) done();
    });
  }

  /** Rewarded ad. Resolves true only from adFinished (never grants on error). */
  rewarded(): Promise<boolean> {
    return new Promise((resolve) => {
      if (!this.sdk || this.adBusy || !this.adsAvailable) return resolve(false);
      this.adBusy = true;
      let started = false;
      const end = (granted: boolean) => {
        this.adBusy = false;
        if (started) this.adHooks.onEnd();
        resolve(granted);
      };
      this.safe((s) =>
        s.ad.requestAd('rewarded', {
          adStarted: () => {
            started = true;
            this.adHooks.onStart();
          },
          adFinished: () => end(true),
          adError: () => end(false),
        }),
      );
    });
  }

  dataGet(key: string): string | null {
    if (!this.sdk?.data) return null;
    try {
      return this.sdk.data.getItem(key);
    } catch {
      return null;
    }
  }
  dataSet(key: string, value: string): boolean {
    if (!this.sdk?.data) return false;
    try {
      this.sdk.data.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}
