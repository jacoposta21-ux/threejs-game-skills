/**
 * CrazyGames HTML5 SDK v3 wrapper, checked against docs.crazygames.com (sdk/intro,
 * sdk/game, sdk/video-ads, sdk/data, requirements/ads) in December 2026.
 *
 *   await SDK.init()                   SDK unusable until it resolves
 *   SDK.environment                    'local' | 'crazygames' | 'disabled' | 'uninitialized'
 *                                      ('disabled' = any other domain: every call throws)
 *   SDK.game.loadingStart/Stop()
 *   SDK.game.gameplayStart/Stop()      start on play/resume, stop on every break
 *   SDK.game.happytime()               sparingly
 *   SDK.game.settings.muteAudio        + addSettingsChangeListener(fn)
 *   SDK.ad.requestAd('midgame'|'rewarded', { adStarted, adFinished, adError })
 *   SDK.ad.hasAdblock(): Promise<boolean>
 *   SDK.data.getItem/setItem/removeItem/clear   sync, strings, 1 MB, may throw dataModuleDisabled
 *
 * Guarantees this wrapper adds on top of the SDK:
 *  - No call reaches the SDK before init() resolved, or ever in 'disabled'.
 *  - Gameplay events: the game states what it wants (`setGameplay`), the wrapper
 *    remembers what the platform was actually told and only sends real changes,
 *    including the pending state once the SDK becomes ready. No duplicates.
 *  - Ads: every request settles exactly once, whatever the SDK does (throws
 *    synchronously, rejects, errors, never calls back, calls back twice); only
 *    one request at a time; a timeout releases the game if no ad starts; audio
 *    and input hooks always come back in pairs.
 */

export interface CGSettings {
  muteAudio?: boolean;
  disableChat?: boolean;
}
export interface CGAdCallbacks {
  adStarted: () => void;
  adFinished: () => void;
  adError: (e: { code?: string; message?: string } | unknown) => void;
}
export interface CGSdk {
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
    requestAd(type: 'midgame' | 'rewarded', cb: CGAdCallbacks): unknown;
    hasAdblock?(): Promise<boolean>;
  };
  data?: {
    getItem(k: string): string | null;
    setItem(k: string, v: string): void;
    removeItem(k: string): void;
  };
}

const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';

export type AdHooks = { onStart: () => void; onEnd: () => void };
export type AdResult = { shown: boolean; granted: boolean; error?: string };
export type SdkState = 'idle' | 'loading' | 'ready' | 'unavailable';

export interface CGOptions {
  /** If no ad starts within this time the request is released (ms). */
  adStartTimeout?: number;
  /** Hard cap for a started ad that never reports back (ms). */
  adMaxDuration?: number;
  initTimeout?: number;
  /** Longest wait for SDK.ad.hasAdblock() during init (ms). */
  adblockTimeout?: number;
}

export class CrazyGamesService {
  private sdk: CGSdk | null = null;
  state: SdkState = 'idle';
  environment = 'standalone';
  adsAvailable = false;
  dataAvailable = false;
  onMuteChange: ((muted: boolean) => void) | null = null;
  adHooks: AdHooks = { onStart: () => {}, onEnd: () => {} };
  /** Resolves once init has finished, successfully or not. Never rejects. */
  readonly ready: Promise<void>;
  private markReady!: () => void;
  private wantLoading = false;
  private sentLoading = false;
  private wantGameplay = false;
  private sentGameplay = false;
  private adBusy = false;
  private opts: Required<CGOptions>;
  /** Events actually delivered to the platform (for tests and diagnostics). */
  readonly sent: string[] = [];

  constructor(opts: CGOptions = {}) {
    this.opts = { adStartTimeout: 8000, adMaxDuration: 90000, initTimeout: 9000, adblockTimeout: 2000, ...opts };
    this.ready = new Promise((r) => (this.markReady = r));
  }

  /**
   * Decide whether this page runs on CrazyGames. The SDK is only fetched on
   * CrazyGames domains (or with ?useLocalSdk), because on any other domain its
   * init() deliberately waits 7 s before reporting 'disabled'.
   */
  static shouldLoad(loc: Pick<Location, 'hostname' | 'search'> = location, referrer = document.referrer): boolean {
    const p = new URLSearchParams(loc.search);
    if (p.has('nosdk')) return false;
    if (p.has('useLocalSdk')) return true;
    return /(^|\.)crazygames\./i.test(loc.hostname) || /^https?:\/\/([a-z0-9-]+\.)*crazygames\./i.test(referrer);
  }

  /** Loads and initialises the SDK. Always resolves; the game runs standalone on failure. */
  async init(): Promise<void> {
    if (this.state !== 'idle') return this.ready;
    if (!CrazyGamesService.shouldLoad()) {
      this.finishInit(null);
      return this.ready;
    }
    this.state = 'loading';
    try {
      await this.loadScript();
      const sdk = (window as unknown as { CrazyGames?: { SDK?: CGSdk } }).CrazyGames?.SDK ?? null;
      await this.attach(sdk);
    } catch (e) {
      console.info('[Perfect Hue] CrazyGames SDK unavailable, running standalone.', e);
      this.finishInit(null);
    }
    return this.ready;
  }

  /** Initialise with a given SDK object (used by init() and by tests with a simulated SDK). */
  async attach(sdk: CGSdk | null): Promise<void> {
    if (!sdk) return this.finishInit(null);
    this.state = 'loading';
    try {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        Promise.resolve().then(() => sdk.init()),
        new Promise((_, rej) => (timer = setTimeout(() => rej(new Error('sdk init timeout')), this.opts.initTimeout))),
      ]).finally(() => clearTimeout(timer));
    } catch (e) {
      console.info('[Perfect Hue] CrazyGames SDK init failed, running standalone.', e);
      return this.finishInit(null);
    }
    this.environment = sdk.environment;
    if (sdk.environment !== 'crazygames' && sdk.environment !== 'local') return this.finishInit(null);
    this.sdk = sdk;
    this.adsAvailable = true;
    try {
      // hasAdblock() is asynchronous and could never settle: give it a bounded wait
      // so a silent SDK can never hold up the start of the game.
      if (sdk.ad.hasAdblock) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const blocked = await Promise.race([
          Promise.resolve().then(() => sdk.ad.hasAdblock!()),
          new Promise<'timeout'>((r) => (timer = setTimeout(() => r('timeout'), this.opts.adblockTimeout))),
        ]).finally(() => clearTimeout(timer));
        if (blocked === true) this.adsAvailable = false;
      }
    } catch {
      /* unknown: try ads anyway, every failure path settles */
    }
    try {
      this.dataAvailable = !!sdk.data;
      if (sdk.data) sdk.data.getItem('__probe__');
    } catch {
      this.dataAvailable = false; // dataModuleDisabled
    }
    try {
      if (sdk.game.settings?.muteAudio) this.onMuteChange?.(true);
      sdk.game.addSettingsChangeListener?.((ns) => this.onMuteChange?.(!!ns?.muteAudio));
    } catch {
      /* ignore */
    }
    this.finishInit(sdk);
  }

  private finishInit(sdk: CGSdk | null): void {
    this.sdk = sdk;
    if (!sdk) {
      this.adsAvailable = false;
      this.dataAvailable = false;
    }
    this.state = sdk ? 'ready' : 'unavailable';
    this.sync();
    this.markReady();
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
    return this.state === 'ready' && !!this.sdk;
  }

  private call(name: string, fn: (sdk: CGSdk) => void): boolean {
    if (!this.active) return false;
    try {
      fn(this.sdk!);
      this.sent.push(name);
      return true;
    } catch (e) {
      console.warn('[Perfect Hue] SDK call failed', name, e);
      return false;
    }
  }

  /** Bring the platform in line with what the game wants (only real changes are sent). */
  private sync(): void {
    if (!this.active) return;
    if (this.wantLoading !== this.sentLoading) {
      const ok = this.wantLoading ? this.call('loadingStart', (s) => s.game.loadingStart()) : this.call('loadingStop', (s) => s.game.loadingStop());
      if (ok) this.sentLoading = this.wantLoading;
    }
    // Gameplay never starts while loading is still reported.
    if (this.sentLoading || this.adBusy) return;
    if (this.wantGameplay !== this.sentGameplay) {
      const ok = this.wantGameplay ? this.call('gameplayStart', (s) => s.game.gameplayStart()) : this.call('gameplayStop', (s) => s.game.gameplayStop());
      if (ok) this.sentGameplay = this.wantGameplay;
    }
  }

  loadingStart(): void {
    this.wantLoading = true;
    this.sync();
  }
  loadingStop(): void {
    this.wantLoading = false;
    this.sync();
  }
  /** The player is (or is no longer) actively restoring. Safe to call repeatedly. */
  setGameplay(on: boolean): void {
    this.wantGameplay = on;
    this.sync();
  }
  gameplayStart(): void {
    this.setGameplay(true);
  }
  gameplayStop(): void {
    this.setGameplay(false);
  }
  get inGameplay(): boolean {
    return this.wantGameplay;
  }
  get gameplayReported(): boolean {
    return this.sentGameplay;
  }
  happytime(): void {
    this.call('happytime', (s) => s.game.happytime());
  }

  /** Midgame ad at a natural break. Always resolves, usually within a few seconds. */
  async midgame(): Promise<AdResult> {
    return this.requestAd('midgame');
  }

  /** Rewarded ad: granted only on adFinished. Always resolves. */
  async rewarded(): Promise<AdResult> {
    return this.requestAd('rewarded');
  }

  get adInProgress(): boolean {
    return this.adBusy;
  }

  private requestAd(type: 'midgame' | 'rewarded'): Promise<AdResult> {
    if (!this.active || !this.adsAvailable) return Promise.resolve({ shown: false, granted: false, error: this.active ? 'adblock' : 'unavailable' });
    if (this.adBusy) return Promise.resolve({ shown: false, granted: false, error: 'busy' });
    this.adBusy = true;
    // Per the SDK rules the game is in a break during an ad.
    if (this.sentGameplay && this.call('gameplayStop', (s) => s.game.gameplayStop())) this.sentGameplay = false;
    return new Promise<AdResult>((resolve) => {
      let settled = false;
      let started = false;
      let hooked = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const arm = (ms: number) => {
        clearTimeout(timer);
        timer = setTimeout(() => settle(false, 'timeout'), ms);
      };
      const settle = (finished: boolean, error?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (hooked) {
          hooked = false;
          try {
            this.adHooks.onEnd();
          } catch (e) {
            console.warn(e);
          }
        }
        this.adBusy = false;
        this.sync(); // resumes gameplay if the game still wants it
        resolve({ shown: started, granted: type === 'rewarded' && finished && started, error });
      };
      const cbs: CGAdCallbacks = {
        adStarted: () => {
          if (settled || started) return;
          started = true;
          hooked = true;
          try {
            this.adHooks.onStart();
          } catch (e) {
            console.warn(e);
          }
          arm(this.opts.adMaxDuration);
        },
        adFinished: () => settle(true),
        adError: (e) => settle(false, (e as { code?: string })?.code ?? 'other'),
      };
      arm(this.opts.adStartTimeout);
      try {
        const ret = this.sdk!.ad.requestAd(type, cbs);
        if (ret && typeof (ret as Promise<unknown>).then === 'function') (ret as Promise<unknown>).then(undefined, (e) => settle(false, (e as { code?: string })?.code ?? 'other'));
      } catch (e) {
        settle(false, (e as { code?: string })?.code ?? 'exception');
      }
    });
  }

  dataGet(key: string): string | null {
    if (!this.active || !this.dataAvailable) return null;
    try {
      return this.sdk!.data!.getItem(key);
    } catch {
      return null;
    }
  }
  dataSet(key: string, value: string): boolean {
    if (!this.active || !this.dataAvailable) return false;
    try {
      this.sdk!.data!.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}
