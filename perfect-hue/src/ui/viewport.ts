/**
 * The real visible viewport. On phones the browser's own bars (and the CrazyGames
 * frame) change the visible height without always firing a window resize, and
 * `100vh` reports the largest possible height. visualViewport is the truth; it is
 * mirrored into --app-w / --app-h so fixed layers size to exactly what is visible.
 */
export function viewport(): { w: number; h: number } {
  const vv = window.visualViewport;
  // Ignore pinch-zoom (scale > 1): the layout must not shrink while zoomed in.
  if (vv && Math.abs(vv.scale - 1) < 0.01 && vv.width > 0 && vv.height > 0) return { w: Math.round(vv.width), h: Math.round(vv.height) };
  return { w: window.innerWidth, h: window.innerHeight };
}

export function watchViewport(onChange: () => void): void {
  const root = document.documentElement.style;
  let lw = 0, lh = 0;
  const apply = () => {
    const { w, h } = viewport();
    if (w === lw && h === lh) return;
    lw = w;
    lh = h;
    root.setProperty('--app-w', `${w}px`);
    root.setProperty('--app-h', `${h}px`);
    onChange();
  };
  apply();
  window.visualViewport?.addEventListener('resize', apply);
  window.addEventListener('resize', apply);
  window.addEventListener('orientationchange', () => setTimeout(apply, 250));
}
