// Publishing-platform abstraction (CrazyGames SDK-ready). No SDK is loaded during development:
// every call is a safe no-op unless window.CrazyGames.SDK has been injected by the host page.

interface CrazySDK {
  init?: () => Promise<void>;
  game?: { gameplayStart?: () => void; gameplayStop?: () => void; happytime?: () => void; loadingStart?: () => void; loadingStop?: () => void };
  ad?: { requestAd?: (type: 'rewarded' | 'midgame', cb: { adStarted?: () => void; adFinished?: () => void; adError?: (e: unknown) => void }) => void };
}

function sdk(): CrazySDK | null {
  const w = window as unknown as { CrazyGames?: { SDK?: CrazySDK } };
  return w.CrazyGames?.SDK ?? null;
}

export const Platform = {
  name: 'web' as 'web' | 'crazygames',
  async init(): Promise<void> {
    const s = sdk();
    if (s?.init) {
      try {
        await s.init();
        this.name = 'crazygames';
      } catch {
        this.name = 'web';
      }
    }
  },
  loadingStart(): void {
    sdk()?.game?.loadingStart?.();
  },
  loadingStop(): void {
    sdk()?.game?.loadingStop?.();
  },
  gameplayStart(): void {
    sdk()?.game?.gameplayStart?.();
  },
  gameplayStop(): void {
    sdk()?.game?.gameplayStop?.();
  },
  happytime(): void {
    sdk()?.game?.happytime?.();
  },
  /** Optional rewarded ad hook — resolves false when unavailable (always, in this build). */
  requestRewarded(): Promise<boolean> {
    const s = sdk();
    if (!s?.ad?.requestAd) return Promise.resolve(false);
    return new Promise((resolve) => {
      s.ad!.requestAd!('rewarded', { adFinished: () => resolve(true), adError: () => resolve(false) });
    });
  },
};
