import { expect, type Page } from '@playwright/test';

export type Diag = {
  mode: string;
  coins: number;
  paint: number;
  tool: string;
  island: number;
  districts: Record<string, number>;
  tutorial: number;
  pos: { x: number; y: number; z: number };
  locked: boolean;
};

export async function diag(page: Page): Promise<Diag> {
  return page.evaluate(() => {
    const g = (window as any).__THREE_GAME_DIAGNOSTICS__;
    return { ...g.state, pos: g.player.position, locked: document.pointerLockElement !== null };
  });
}

export function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** Fresh game via the real title screen and a real click to capture the pointer. */
export async function startNew(page: Page): Promise<void> {
  await page.goto('/');
  await page.evaluate(async () => {
    localStorage.clear();
    await new Promise<void>((r) => {
      const req = indexedDB.deleteDatabase('ctw-db');
      req.onsuccess = req.onerror = req.onblocked = () => r();
    });
  });
  await page.goto('/');
  await page.waitForSelector('#btn-new:not(.hidden)', { timeout: 60_000 });
  await page.click('#btn-new');
  await page.mouse.click(640, 360);
  await expect.poll(async () => (await diag(page)).mode).toBe('playing');
  await expect.poll(async () => (await diag(page)).locked).toBe(true);
}

/**
 * Mouse-look. Headless Chromium reports bogus pointer-lock deltas for page.mouse.move (cursor
 * warps of ±400px), so look deltas are injected as real DOM mousemove events with movementX/Y
 * through the same listener the game uses.
 */
export async function look(page: Page, dx: number, dy: number, steps = 10): Promise<void> {
  await page.evaluate(([dx, dy, n]) => {
    for (let i = 0; i < n; i++) window.dispatchEvent(new MouseEvent('mousemove', { movementX: dx / n, movementY: dy / n }));
  }, [dx, dy, steps] as const);
}

export async function hold(page: Page, key: string, ms: number): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

export async function paintFor(page: Page, ms: number, sweep = 0): Promise<void> {
  await page.mouse.down();
  const steps = Math.max(1, Math.floor(ms / 200));
  for (let i = 0; i < steps; i++) {
    if (sweep) await look(page, Math.sin(i * 0.9) * sweep, Math.cos(i * 0.6) * sweep * 0.3, 3);
    await page.waitForTimeout(200);
  }
  await page.mouse.up();
}

/** Accelerated-test hooks (debug only; never evidence of normal balance). */
export async function hooks<T>(page: Page, fn: string, ...args: unknown[]): Promise<T> {
  return page.evaluate(([fn, args]) => (window as any).__THREE_GAME_TEST_HOOKS__[fn as string](...(args as unknown[])), [fn, args] as const) as Promise<T>;
}

export async function game<T>(page: Page, expr: string): Promise<T> {
  return page.evaluate(`(() => { const g = window.__THREE_GAME_TEST_HOOKS__.game; return (${expr}); })()`) as Promise<T>;
}
