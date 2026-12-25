/**
 * Cozy Atelier art kit (public/atelier/): backgrounds, props and UI pieces.
 *
 * Files are served from the public folder with document-relative URLs, so the
 * build works from any CrazyGames sub-path. CSS reaches them through custom
 * properties holding absolute URLs resolved here once (url() inside a custom
 * property would otherwise resolve against the stylesheet). A background image is
 * only fetched when an element on screen uses it, so screens load their own art.
 */
export const KIT_FILES = {
  bgLandscape: 'backgrounds/atelier-landscape.webp',
  bgPortrait: 'backgrounds/atelier-portrait.webp',
  easel: 'props/easel.webp',
  frame: 'props/frame.webp',
  plaque: 'props/wood-plaque.webp',
  brushPot: 'props/brush-pot.webp',
  plant: 'props/potted-plant.webp',
  panelWood: 'ui/panel-wood.webp',
  badgeRestored: 'ui/badge-restored.webp',
  badgeLocked: 'ui/badge-locked.webp',
  pillCream: 'ui/pill-cream.webp',
  pillGreen: 'ui/pill-green.webp',
  pillAmber: 'ui/pill-amber.webp',
  roundCream: 'ui/round-cream.webp',
  roundGreen: 'ui/round-green.webp',
  roundAmber: 'ui/round-amber.webp',
  iconDrop: 'ui/icon-drop.webp',
  iconUndo: 'ui/icon-undo.webp',
  paletteOak: 'props/palette-oak.webp',
  knife: 'props/knife.webp',
  brush: 'props/brush.webp',
  tableSet: 'props/table-set.webp',
  tube: 'props/tube.webp',
  cloth: 'props/cloth.webp',
  deskLandscape: 'table/desk-landscape.webp',
  deskPortrait: 'table/desk-portrait.webp',
  impasto: 'table/impasto.webp',
  linen: 'table/linen.webp',
  iconSettings: 'ui/icon-settings.webp',
} as const;

export type KitKey = keyof typeof KIT_FILES;

export function kitUrl(key: KitKey): string {
  return new URL(`${import.meta.env.BASE_URL}atelier/${KIT_FILES[key]}`, document.baseURI).href;
}

/** --kit-<key>: url(...) on :root, for the stylesheet. */
export function installKit(): void {
  const s = document.documentElement.style;
  for (const k of Object.keys(KIT_FILES) as KitKey[]) {
    s.setProperty(`--kit-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, `url("${kitUrl(k)}")`);
  }
}

/** An <img> of a kit piece (decorative unless alt is given). */
export function kitImg(key: KitKey, cls = '', alt = ''): HTMLImageElement {
  const i = document.createElement('img');
  i.src = kitUrl(key);
  i.alt = alt;
  if (!alt) i.setAttribute('aria-hidden', 'true');
  i.draggable = false;
  i.decoding = 'async';
  if (cls) i.className = cls;
  return i;
}

/** The picture frame hung in the museum (see art/Frames): oak is the kit's own. */
export function frameUrl(id: string): string {
  return id === 'oak' ? kitUrl('frame') : new URL(`${import.meta.env.BASE_URL}atelier/frames/${id}.webp`, document.baseURI).href;
}
