/**
 * Platform layer. The game talks to `platform` only; the platform talks to
 * the host. Two implementations:
 *
 *  - CrazyGamesPlatform: the official CrazyGames HTML5 SDK v3. index.html
 *    loads the SDK script in <head>, before the game code (as the SDK docs
 *    require); `await SDK.init()` runs during the loading screen. The SDK is
 *    then used only when `SDK.environment` is 'crazygames', or 'local' when
 *    the URL has `?crazygames=1` / `?useLocalSdk=true` (demo ads on
 *    localhost). In the 'disabled' environment (any other host) every SDK
 *    call would throw, so the local platform is used instead.
 *  - LocalPlatform: everything is a no-op; there are NO ads anywhere in the
 *    game outside the host SDK, and nothing pretends to be one.
 *
 * Every SDK call is feature-checked and wrapped: a missing, blocked or failing
 * SDK can never break the game. Verified against SDK 3.8.0 in its local
 * environment (init, environment, loading/gameplay events, settings listener,
 * data module, midgame and rewarded ads).
 */
const SDK_URL = 'https://sdk.crazygames.com/crazygames-sdk-v3.js';
const LOAD_TIMEOUT = 6000;

/** 'on' / 'off' from the URL (?crazygames=1|0, ?useLocalSdk=true), else null. */
function sdkFlag() {
  try {
    const q = new URLSearchParams(window.location.search);
    if (q.get('crazygames') === '0') return 'off';
    if (q.get('crazygames') === '1' || q.get('useLocalSdk') === 'true') return 'on';
  } catch { /* no URL */ }
  return null;
}

function loadScript(src, timeout) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    const timer = setTimeout(() => reject(new Error('timeout')), timeout);
    s.src = src;
    s.async = true;
    s.onload = () => { clearTimeout(timer); resolve(); };
    s.onerror = () => { clearTimeout(timer); reject(new Error('load failed')); };
    document.head.appendChild(s);
  });
}

/** Shared bookkeeping: the game state the host is told about, and a call log for diagnostics. */
class BasePlatform {
  constructor(name) {
    this.name = name;
    this.environment = 'none';
    this.gameplay = false;
    this.loading = false;
    this.adPlaying = false;
    this.adPending = false; // an ad was requested and has not ended yet (set at the request, not at adStarted)
    this.adblock = false;
    this.adblockConfirmed = false; // an ad failed with an adblock code: detection results cannot clear it
    this.onAdblockChange = null;
    this.log = [];
    this.muted = false;
    this.onMuteChange = null;
    this.lastAdAt = -Infinity;
  }

  note(what) {
    this.log.push(what);
    if (this.log.length > 60) this.log.shift();
  }

  get supportsAds() {
    return false;
  }

  /** True from the moment an ad is requested until it has ended: no second request meanwhile. */
  get adBusy() {
    return this.adPending || this.adPlaying;
  }

  /** The ad blocker was detected (late detection result, or an ad that failed because of it). */
  setAdblock(on, why) {
    on = !!on;
    if (this.adblock === on) return;
    this.adblock = on;
    this.note(`adblock: ${on} (${why})`);
    try { this.onAdblockChange?.(on); } catch { /* UI refresh is best effort */ }
  }

  async init() {}

  loadingStart() { if (this.loading) return; this.loading = true; this.note('loadingStart'); this.call('loadingStart'); }

  loadingStop() { if (!this.loading) return; this.loading = false; this.note('loadingStop'); this.call('loadingStop'); }

  /** Idempotent: only state changes reach the host. */
  gameplayStart() { if (this.gameplay || this.adPlaying) return; this.gameplay = true; this.note('gameplayStart'); this.call('gameplayStart'); }

  gameplayStop() { if (!this.gameplay) return; this.gameplay = false; this.note('gameplayStop'); this.call('gameplayStop'); }

  happytime() { this.note('happytime'); this.call('happytime'); }

  call() {}

  /**
   * A video ad at a natural break. Resolves to 'shown', 'skipped' or
   * 'unavailable'. The game is paused and muted by the caller's callbacks.
   */
  async ad() {
    return 'unavailable';
  }

  storage() {
    return null;
  }

  stats() {
    return { name: this.name, environment: this.environment, gameplay: this.gameplay, loading: this.loading, adPlaying: this.adPlaying, adPending: this.adPending, adblock: this.adblock, muted: this.muted, supportsAds: this.supportsAds, log: this.log.slice(-20) };
  }
}

export class LocalPlatform extends BasePlatform {
  constructor() {
    super('local');
  }
}

export class CrazyGamesPlatform extends BasePlatform {
  constructor(sdk) {
    super('crazygames');
    this.sdk = sdk;
  }

  async init() {
    const sdk = this.sdk;
    try {
      if (typeof sdk.init === 'function') await sdk.init();
    } catch (e) {
      this.note(`init failed: ${e?.message || e}`);
    }
    this.environment = typeof sdk.environment === 'string' ? sdk.environment : 'unknown';
    // an ad blocker: no rewarded button (midgame requests would fail quietly anyway). The check may
    // answer after the loading screen: a late answer still counts and updates the menus.
    try {
      const blocked = Promise.resolve(sdk.ad?.hasAdblock?.());
      const early = await Promise.race([blocked.then((v) => ({ v })), new Promise((r) => setTimeout(() => r(null), 1500))]);
      if (early) this.adblock = !!early.v || this.adblockConfirmed;
      // a late "no ad blocker" never undoes one an ad error has already confirmed
      else blocked.then((v) => { if (v || !this.adblockConfirmed) this.setAdblock(v, 'late detection'); }, () => {});
    } catch {
      this.adblock = false;
    }
    // the host's mute setting
    try {
      const g = sdk.game;
      this.muted = !!g?.settings?.muteAudio;
      if (typeof g?.addSettingsChangeListener === 'function') {
        g.addSettingsChangeListener((settings) => {
          this.muted = !!settings?.muteAudio;
          this.note(`settings: muteAudio=${this.muted}`);
          this.onMuteChange?.(this.muted);
        });
      }
    } catch { /* settings are optional */ }
  }

  get supportsAds() {
    return this.environment !== 'disabled' && !this.adblock && typeof this.sdk?.ad?.requestAd === 'function';
  }

  call(method) {
    try {
      const fn = this.sdk?.game?.[method];
      if (typeof fn === 'function') fn.call(this.sdk.game);
    } catch (e) {
      this.note(`${method} failed: ${e?.message || e}`);
    }
  }

  /**
   * @param {'midgame'|'rewarded'} type
   * @param {{onStart?:Function, onEnd?:Function}} hooks pause/mute on start, resume on end
   */
  ad(type, hooks = {}) {
    // one request at a time, locked from the request itself (adStarted may come much later, or never)
    if (!this.supportsAds || this.adBusy) return Promise.resolve('unavailable');
    this.adPending = true;
    return new Promise((resolve) => {
      let settled = false;
      let started = false;
      let timer = 0;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.adPending = false;
        if (started) {
          this.adPlaying = false;
          hooks.onEnd?.();
        }
        this.note(`ad ${type}: ${result}`);
        resolve(result);
      };
      try {
        this.note(`ad ${type}: requested`);
        this.sdk.ad.requestAd(type, {
          // late or repeated callbacks (after the request has ended) are ignored
          adStarted: () => {
            if (settled || started) return;
            started = true;
            this.adPlaying = true;
            this.lastAdAt = performance.now();
            hooks.onStart?.();
          },
          adFinished: () => finish('shown'),
          // an error, even after the ad started, is never a reward
          adError: (err) => {
            if (settled) return;
            const code = String(err?.code ?? err ?? '');
            if (/adblock/i.test(code)) {
              this.adblockConfirmed = true;
              this.setAdblock(true, `adError ${code}`);
            }
            finish(`error${code ? `: ${code}` : ''}`);
          },
        });
      } catch (e) {
        finish(`skipped: ${e?.message || e}`);
      }
      // never hang the game on a lost callback
      if (!settled) timer = setTimeout(() => finish('skipped: timeout'), 90000);
    });
  }

  /** The SDK's data module (cloud-synced key/value), when present. */
  storage() {
    const d = this.sdk?.data;
    if (!d || typeof d.getItem !== 'function' || typeof d.setItem !== 'function') return null;
    return {
      getItem: (k) => d.getItem(k),
      setItem: (k, v) => d.setItem(k, v),
      removeItem: (k) => (typeof d.removeItem === 'function' ? d.removeItem(k) : d.setItem(k, '')),
    };
  }
}

/**
 * Pick and initialise the platform. Tests can inject an SDK double through
 * `window.__PLATFORM_SDK__` before the game boots (never shipped).
 */
export async function createPlatform() {
  const flag = sdkFlag();
  const injected = window.__PLATFORM_SDK__;
  if (injected) {
    const p = new CrazyGamesPlatform(injected);
    await p.init();
    return p;
  }
  let sdk = window.CrazyGames?.SDK || null;
  if (!sdk && flag === 'on') {
    // the <head> script was removed or blocked: try once more on request
    try {
      await loadScript(SDK_URL, LOAD_TIMEOUT);
      sdk = window.CrazyGames?.SDK || null;
    } catch {
      sdk = null;
    }
  }
  if (!sdk || flag === 'off') return new LocalPlatform();
  const platform = new CrazyGamesPlatform(sdk);
  await platform.init();
  const env = platform.environment;
  if (env === 'crazygames' || (env === 'local' && flag === 'on')) return platform;
  // 'disabled' (another host) or plain localhost: the local no-op platform
  const local = new LocalPlatform();
  local.environment = env;
  return local;
}
