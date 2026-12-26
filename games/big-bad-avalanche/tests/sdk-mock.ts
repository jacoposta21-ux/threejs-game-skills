import type { Page } from '@playwright/test';

export interface MockOptions { mute?: boolean; adblock?: boolean; adError?: string; data?: Record<string, string>; device?: string }

/** Stand-in for the portal script: records every call in window.__calls. */
export async function mockSdk(page: Page, o: MockOptions = {}): Promise<void> {
  await page.route('**/sdk.crazygames.com/**', (r) => r.fulfill({
    contentType: 'text/javascript',
    body: `(() => {
      const o = ${JSON.stringify(o)};
      const calls = (window.__calls = []);
      const log = (n) => (...a) => { calls.push([n, ...a.filter((x) => typeof x !== 'object' && typeof x !== 'function')].join(':')); };
      const store = JSON.parse(sessionStorage.getItem('mock-data') || 'null') || o.data || {};
      const settings = { muteAudio: !!o.mute };
      const listeners = [];
      window.__setMute = (v) => { settings.muteAudio = v; listeners.forEach((f) => f(settings)); };
      window.CrazyGames = { SDK: {
        environment: 'crazygames',
        init: async () => { calls.push('init'); },
        game: { gameplayStart: log('gameplayStart'), gameplayStop: log('gameplayStop'), loadingStart: log('loadingStart'), loadingStop: log('loadingStop'), happytime: log('happytime'), reportGameCompletedPercentage: log('completed'), settings, addSettingsChangeListener: (f) => listeners.push(f) },
        ad: {
          hasAdblock: async () => !!o.adblock,
          requestAd: (t, cb) => { calls.push('ad:' + t); setTimeout(() => { if (o.adError) { cb.adError({ code: o.adError }); return; } calls.push('adStarted'); cb.adStarted(); setTimeout(() => { calls.push('adFinished'); cb.adFinished(); }, 250); }, 60); },
        },
        data: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); sessionStorage.setItem('mock-data', JSON.stringify(store)); calls.push('save'); } },
        user: { systemInfo: { device: { type: o.device || 'desktop' } } },
      } };
    })();`,
  }));
}
declare global { interface Window { __calls: string[]; __setMute: (v: boolean) => void } }
