import { describe, it, expect, vi, afterEach } from 'vitest';
import { CrazyGamesService, type CGSdk, type CGAdCallbacks } from '../../src/services/CrazyGamesService';

type AdBehaviour = 'finish' | 'error' | 'throw' | 'silent' | 'double' | 'reject' | 'startOnly';

function mockSdk(behaviour: AdBehaviour = 'finish', env = 'crazygames') {
  const calls: string[] = [];
  const sdk: CGSdk = {
    environment: env,
    init: async () => {
      calls.push('init');
    },
    game: {
      loadingStart: () => calls.push('loadingStart'),
      loadingStop: () => calls.push('loadingStop'),
      gameplayStart: () => calls.push('gameplayStart'),
      gameplayStop: () => calls.push('gameplayStop'),
      happytime: () => calls.push('happytime'),
      settings: { muteAudio: false },
      addSettingsChangeListener: () => undefined,
    },
    ad: {
      hasAdblock: async () => false,
      requestAd: (type: string, cb: CGAdCallbacks) => {
        calls.push('requestAd:' + type);
        if (behaviour === 'throw') throw { code: 'other', message: 'boom' };
        if (behaviour === 'reject') return Promise.reject({ code: 'unfilled' });
        if (behaviour === 'silent') return undefined;
        setTimeout(() => {
          if (behaviour === 'error') return cb.adError({ code: 'unfilled', message: 'No ad available' });
          cb.adStarted();
          if (behaviour === 'startOnly') return;
          setTimeout(() => {
            cb.adFinished();
            if (behaviour === 'double') {
              cb.adFinished();
              cb.adError({ code: 'other' });
              cb.adStarted();
            }
          }, 20);
        }, 10);
        return undefined;
      },
    },
    data: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
  };
  return { sdk, calls };
}

async function ready(behaviour: AdBehaviour, opts = {}) {
  const m = mockSdk(behaviour);
  const cg = new CrazyGamesService({ adStartTimeout: 200, adMaxDuration: 400, ...opts });
  const hooks = { start: 0, end: 0 };
  cg.adHooks = { onStart: () => hooks.start++, onEnd: () => hooks.end++ };
  await cg.attach(m.sdk);
  return { cg, ...m, hooks };
}

afterEach(() => vi.useRealTimers());

describe('CrazyGames ads always release the game', () => {
  it('1. a completed ad mutes/unmutes once and resolves', async () => {
    const { cg, hooks } = await ready('finish');
    const r = await cg.midgame();
    expect(r.shown).toBe(true);
    expect(hooks).toEqual({ start: 1, end: 1 });
    expect(cg.adInProgress).toBe(false);
  });

  it('2. an ad error resolves at once without touching audio', async () => {
    const { cg, hooks } = await ready('error');
    const r = await cg.midgame();
    expect(r).toMatchObject({ shown: false, error: 'unfilled' });
    expect(hooks).toEqual({ start: 0, end: 0 });
    expect(cg.adInProgress).toBe(false);
  });

  it('3. a synchronous exception (and a rejected promise) resolves', async () => {
    const a = await ready('throw');
    expect((await a.cg.midgame()).shown).toBe(false);
    expect(a.cg.adInProgress).toBe(false);
    const b = await ready('reject');
    expect((await b.cg.rewarded()).granted).toBe(false);
    expect(b.cg.adInProgress).toBe(false);
  });

  it('4. an SDK that never calls back is released by the timeout', async () => {
    const { cg, hooks } = await ready('silent');
    const t0 = Date.now();
    const r = await cg.midgame();
    expect(r.error).toBe('timeout');
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(hooks).toEqual({ start: 0, end: 0 });
    // A started ad that never finishes is capped too, and audio comes back.
    const s = await ready('startOnly');
    const r2 = await s.cg.midgame();
    expect(r2).toMatchObject({ shown: true, error: 'timeout' });
    expect(s.hooks).toEqual({ start: 1, end: 1 });
  });

  it('5. callbacks fired twice are ignored after the first', async () => {
    const { cg, hooks } = await ready('double');
    const r = await cg.rewarded();
    expect(r.granted).toBe(true);
    await new Promise((res) => setTimeout(res, 60));
    expect(hooks).toEqual({ start: 1, end: 1 });
    expect(cg.adInProgress).toBe(false);
  });

  it('6. disabled ads, disabled environment or no SDK resolve immediately', async () => {
    const off = new CrazyGamesService();
    await off.attach(null);
    expect(await off.midgame()).toMatchObject({ shown: false, error: 'unavailable' });
    const dis = mockSdk('finish', 'disabled');
    const cg = new CrazyGamesService();
    await cg.attach(dis.sdk);
    expect(cg.active).toBe(false);
    expect((await cg.rewarded()).granted).toBe(false);
    expect(dis.calls).toEqual(['init']); // nothing called on a disabled SDK
    const blocked = mockSdk('finish');
    blocked.sdk.ad.hasAdblock = async () => true;
    const cg2 = new CrazyGamesService();
    await cg2.attach(blocked.sdk);
    expect(await cg2.midgame()).toMatchObject({ shown: false, error: 'adblock' });
  });

  it('never runs two ad requests at once', async () => {
    const { cg, calls } = await ready('finish');
    const [a, b] = await Promise.all([cg.midgame(), cg.midgame()]);
    expect(a.shown).toBe(true);
    expect(b).toMatchObject({ shown: false, error: 'busy' });
    expect(calls.filter((c) => c.startsWith('requestAd'))).toHaveLength(1);
  });

  it('a rewarded ad that errors never grants', async () => {
    const { cg } = await ready('error');
    expect((await cg.rewarded()).granted).toBe(false);
  });
});

describe('CrazyGames lifecycle events', () => {
  it('queues events until init, then sends only real changes, in order', async () => {
    const m = mockSdk();
    const cg = new CrazyGamesService();
    cg.loadingStart();
    cg.setGameplay(true); // requested before the SDK exists
    expect(m.calls).toEqual([]);
    await cg.attach(m.sdk);
    expect(m.calls).toEqual(['init', 'loadingStart']); // gameplay waits for loading to end
    cg.loadingStop();
    expect(m.calls.slice(2)).toEqual(['loadingStop', 'gameplayStart']);
    cg.setGameplay(true);
    cg.gameplayStart();
    cg.setGameplay(false);
    cg.setGameplay(false);
    cg.setGameplay(true);
    expect(m.calls.slice(4)).toEqual(['gameplayStop', 'gameplayStart']);
  });

  it('stops gameplay during an ad and resumes it only if still wanted', async () => {
    const { cg, calls } = await ready('finish');
    cg.setGameplay(true);
    const p = cg.midgame();
    expect(calls.at(-2)).toBe('gameplayStop');
    cg.setGameplay(false); // the player left the painting meanwhile
    await p;
    expect(calls.filter((c) => c === 'gameplayStart')).toHaveLength(1);
    expect(cg.gameplayReported).toBe(false);
  });

  it('a hanging or failing init leaves the game standalone', async () => {
    const m = mockSdk();
    m.sdk.init = () => new Promise(() => undefined);
    const cg = new CrazyGamesService({ initTimeout: 100 });
    await cg.attach(m.sdk);
    expect(cg.state).toBe('unavailable');
    const f = mockSdk();
    f.sdk.init = async () => {
      throw new Error('nope');
    };
    const cg2 = new CrazyGamesService();
    await cg2.attach(f.sdk);
    expect(cg2.active).toBe(false);
    await cg2.ready;
  });

  it('only loads the SDK on CrazyGames domains', () => {
    expect(CrazyGamesService.shouldLoad({ hostname: 'games.crazygames.com', search: '' }, '')).toBe(true);
    expect(CrazyGamesService.shouldLoad({ hostname: 'abc.game-files.crazygames.com', search: '' }, '')).toBe(true);
    expect(CrazyGamesService.shouldLoad({ hostname: 'example.com', search: '' }, 'https://www.crazygames.com/game/x')).toBe(true);
    expect(CrazyGamesService.shouldLoad({ hostname: 'example.com', search: '' }, '')).toBe(false);
    expect(CrazyGamesService.shouldLoad({ hostname: '127.0.0.1', search: '?useLocalSdk' }, '')).toBe(true);
    expect(CrazyGamesService.shouldLoad({ hostname: 'games.crazygames.com', search: '?nosdk' }, '')).toBe(false);
  });

  it('a hasAdblock() that never settles does not hold up init', async () => {
    const m = mockSdk();
    m.sdk.ad.hasAdblock = () => new Promise(() => undefined);
    const cg = new CrazyGamesService({ adblockTimeout: 150 });
    const t0 = Date.now();
    await cg.attach(m.sdk);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(cg.active).toBe(true);
    expect(cg.adsAvailable).toBe(true); // unknown: ads still tried, and every failure path settles
    const throws = mockSdk();
    throws.sdk.ad.hasAdblock = () => {
      throw new Error('x');
    };
    const cg2 = new CrazyGamesService();
    await cg2.attach(throws.sdk);
    expect(cg2.active).toBe(true);
  });
});
