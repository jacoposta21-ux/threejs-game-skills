import * as THREE from 'three';
import { viewport, watchViewport } from './ui/viewport';
import { SceneManager, type Quality } from './rendering/SceneManager';
import { GameController, type Mode } from './core/GameController';
import { InputManager } from './core/InputManager';
import { AudioManager } from './services/AudioManager';
import { SaveManager, type Settings, type Creation } from './services/SaveManager';
import { CrazyGamesService } from './services/CrazyGamesService';
import type { Palette } from './services/Cosmetics';
import { compTotal, UNIT } from './core/Liquid';
import { mixCached } from './colors/PigmentMixer';
import { rgbToHex, rgbToLab } from './colors/ColorMath';
import { PIGMENTS, PIGMENT_COUNT } from './colors/Pigments';
import { formatAccuracy } from './colors/ColorAccuracy';
import { JAR_CAPACITY, type ArtworkDef } from './art/ArtworkTypes';
import { ARTWORKS, mixingLevel, recipeUnits } from './art/ArtworkDB';
import { mixHint } from './colors/MixHint';
import { loadArtwork, pinArtwork, prefetchArtwork, type ArtworkAssets } from './art/ArtworkAssets';
import { exportPng } from './art/ArtworkRenderer';
import {
  artStatus, averageAccuracy, completedCount, isComplete, isMastered, nextArtwork, restoredGroups, restoredPercent, unlockedPigments,
  type ArtProgress,
  paintingStars,
} from './art/Progression';
import { RestoreScreen, type ChipState } from './ui/RestoreScreen';
import { MainMenu } from './ui/MainMenu';
import { MuseumScreen, infoCard } from './ui/MuseumScreen';
import { StudioScreen } from './ui/StudioScreen';
import { Toasts } from './ui/Toasts';
import { Modal } from './ui/Modal';
import { openSettings } from './ui/Settings';
import { h } from './ui/dom';
import { PaintStudio } from './paint/PaintStudio';
import { PIGMENT_UNLOCK_ORDER } from './colors/Pigments';

type Screen = 'menu' | 'museum' | 'studio' | 'restore' | 'paint';

const ATELIER: { light: Palette; dark: Palette } = {
  // Sage plaster wall, warm wood (wallLow feeds the glass's dark grazing edges), cream cards, emerald action.
  light: { wall: '#5E6D58', wallLow: '#6E4A2E', surface: '#F7EFDF', surface2: '#EBDFC6', ink: '#33261B', inkSoft: '#6B5947', line: '#DCCBAB', accent: '#2F7A4B', accentInk: '#FFFBF0', shadow: '#2C2116' },
  dark: { wall: '#262E28', wallLow: '#3A281A', surface: '#2E2720', surface2: '#3A3128', ink: '#F3EADA', inkSoft: '#C4B59E', line: '#55483A', accent: '#4FA36E', accentInk: '#10201A', shadow: '#000000' },
};

/** Tutorial steps on the first painting (short, inside the gameplay). */
const COACH = [
  { text: 'Choose a colour to restore: tap a swatch below the painting, or tap the painting itself.', anchor: 'palette' as const },
  { text: 'Pour a pigment: drag a tube onto the mixing jar, or tap the tube and then the jar. Hold to keep pouring.', anchor: 'lab' as const },
  { text: 'Compare YOUR MIX with the TARGET COLOR. Add another pigment to shift it, or Undo a pour to correct it.', anchor: 'score' as const },
  { text: 'Close enough! Press Restore to let the canvas absorb the colour.', anchor: 'apply' as const },
  { text: 'Every colour you restore brings back the original brushwork. Restore them all to finish the painting.', anchor: 'palette' as const },
];

/** Application shell: owns services, screens and the flow between them. */
export class App {
  readonly cg = new CrazyGamesService();
  readonly save: SaveManager;
  readonly audio = new AudioManager();
  readonly scene: SceneManager;
  readonly ctrl: GameController;
  private input: InputManager;
  private ui = document.getElementById('ui')!;
  private menu: MainMenu;
  private museum: MuseumScreen;
  private studio: StudioScreen;
  /** Vertical slice of the new gameplay: squeeze, mix with a knife, paint with a brush. */
  readonly paint: PaintStudio;
  readonly restore: RestoreScreen;
  private toasts: Toasts;
  private screen: Screen = 'menu';
  private darkQuery = matchMedia('(prefers-color-scheme: dark)');
  private adPlaying = false;
  private paintingsSinceAd = 0;
  private lastAdAt = 0;

  // Current workspace
  art: ArtworkDef | null = null;
  private assets: ArtworkAssets | null = null;
  group: number | null = null;
  private mode: 'restore' | 'studio' = 'restore';
  private tints: Record<string, string> = {};
  private creation: Creation | null = null;
  private coachStep = -1;
  /**
   * Restoration session id. Every async step (asset loading, restoration and
   * finale animations, ads) captures it and checks `alive(id)` before touching
   * the UI or state, so an old painting can never change a newer session.
   */
  private session = 0;
  private restoring = false;
  private navBusy = false;
  /** Hint step shown for the selected colour (0 = none yet). */
  private hintLevel = 0;
  private hintJar = '';
  private saveJarTimer: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.save = new SaveManager(this.cg, typeof localStorage !== 'undefined' ? localStorage : null, {
      groups: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.groups.length])),
      jarCapacity: JAR_CAPACITY,
      pigments: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.pigments])),
      pass: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.pass])),
    });
    this.scene = new SceneManager(canvas);
    this.ctrl = new GameController(this.scene, this.audio, {
      onStateChanged: () => this.onMixChanged(),
      onTargetMatched: () => this.audio.discovery(),
      onPoured: () => {
        this.save.data.stats.pours++;
        if (this.coachStep === 1) this.setCoach(2);
      },
      onInvalid: (reason) => this.toasts.show(reason, undefined, 1600),
      onSelection: () => undefined,
      onBack: () => this.go('museum'),
      onFirstPour: () => undefined,
    });
    this.scene.pour.onDrip = () => this.audio.drip();
    this.input = new InputManager(canvas, this.scene);
    this.input.target = this.ctrl;

    this.restore = new RestoreScreen(this.ui, this.scene, this.ctrl, {
      back: () => this.leaveWorkspace(),
      info: () => this.showInfo(),
      select: (g) => this.selectGroup(g),
      undo: () => this.ctrl.undoMove(),
      reset: () => this.ctrl.clearJar(),
      apply: () => (this.mode === 'studio' ? this.applyTint() : this.restoreGroup()),
      hint: () => this.showHint(),
      reserve: () => this.useReserve(),
      togglePreview: (on) => {
        this.save.data.settings.livePreview = on;
        this.save.save();
        this.updatePreview();
      },
      revertGroup: () => this.revertTint(),
      saveCreation: () => this.saveCreation(),
      exportPng: () => this.exportCreation(),
      museum: () => this.afterPainting('museum'),
      next: () => this.afterPainting('next'),
    });
    this.menu = new MainMenu(this.ui, {
      play: () => this.continueRestoration(),
      museum: () => this.go('museum'),
      studio: () => this.go('studio'),
      paint: () => void this.openPaint(ARTWORKS.find((a) => a.id === 'starry-night') ?? ARTWORKS[0]),
      settings: () => this.openSettings(),
    });
    this.museum = new MuseumScreen(this.ui, {
      back: () => this.go('menu'),
      restore: (a) => this.openArtwork(a, 'restore'),
      studio: (a) => this.openArtwork(a, 'studio'),
    });
    this.studio = new StudioScreen(this.ui, {
      back: () => this.go('menu'),
      open: (a, c) => this.openArtwork(a, 'studio', c),
      remove: (c) => {
        this.save.data.creations = this.save.data.creations.filter((x) => x !== c);
        this.save.save();
        this.studio.open(this.save.data.restoration, this.save.data.creations);
      },
    });
    this.toasts = new Toasts(this.ui);
    this.paint = new PaintStudio(this.ui, {
      audio: this.audio,
      toast: (t, c, ms) => this.toasts.show(t, c, ms),
      back: () => this.go('menu'),
      saveToMuseum: (a, tints, sim) => this.savePainted(a, tints, sim),
      next: (a) => {
        const next = ARTWORKS.find((x) => x.order === a.order + 1);
        if (next) void this.openPaint(next);
        else this.go('museum');
      },
    });

    // Every UI button press unlocks audio (autoplay policy) and clicks softly.
    this.ui.addEventListener('click', (e) => {
      this.audio.unlock();
      if ((e.target as HTMLElement).closest('button')) this.audio.uiClick();
    });
    window.addEventListener('pointerdown', () => this.audio.unlock(), { passive: true });
    // iOS only accepts touchend/click as the gesture that may resume an interrupted AudioContext.
    window.addEventListener('touchend', () => this.audio.unlock(), { passive: true });
    window.addEventListener('click', () => this.audio.unlock(), { passive: true });
    window.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => {
      this.audio.setMute('hidden', document.hidden);
      this.scene.paused = document.hidden || this.adPlaying || this.screen === 'paint';
      if (document.hidden) {
        this.flushJar();
        this.save.save(true);
      } else this.restore.renderer.invalidate();
    });
    const relayout = () => requestAnimationFrame(() => this.layout());
    window.addEventListener('resize', relayout);
    window.addEventListener('orientationchange', () => setTimeout(relayout, 250));
    // Browser / CrazyGames bars change the visible height: follow the real viewport.
    watchViewport(() => {
      this.scene.resize();
      relayout();
    });
    window.addEventListener('pagehide', () => {
      this.flushJar();
      this.save.save(true);
    });
    this.darkQuery.addEventListener?.('change', () => this.save.data.settings.appearance === 'auto' && this.applyLook());
    this.cg.onMuteChange = (m) => this.audio.setMute('platform', m);
    // A popup over the workspace (painting info, save version…) is a break in play.
    Modal.onCountChange = () => this.syncGameplay();
    this.cg.adHooks = {
      onStart: () => {
        this.adPlaying = true;
        this.audio.setMute('ad', true);
        this.scene.paused = true;
        this.input.enabled = false;
      },
      onEnd: () => {
        this.adPlaying = false;
        this.audio.setMute('ad', false);
        this.scene.paused = document.hidden || this.screen === 'paint';
        this.input.enabled = true;
      },
    };

    const tick = () => {
      requestAnimationFrame(tick);
      if (this.screen === 'restore' && !document.hidden) this.restore.updateTags();
    };
    tick();

    this.applySettings();
    this.applyLook();
    this.go('menu');
    const q = new URLSearchParams(location.search).get('paint');
    if (q !== null) void this.openPaint(ARTWORKS.find((a) => a.id === q) ?? ARTWORKS.find((a) => a.id === 'starry-night') ?? ARTWORKS[0]);
  }

  /** Called once the page is ready: initialise the SDK in the background. */
  async initPlatform(): Promise<void> {
    await this.cg.init();
    if (this.cg.active) {
      this.save.reloadFromCloud();
      this.applySettings();
      this.applyLook();
      if (this.screen === 'menu') this.refreshMenu();
    }
  }

  // ------------------------------------------------------------ navigation
  /** Report gameplay to the platform only while the player is actually restoring. */
  private syncGameplay(): void {
    this.cg.setGameplay(this.screen === 'restore' && !this.restore.inFinale && Modal.openCount === 0);
  }

  private alive(id: number): boolean {
    return id === this.session;
  }

  private go(screen: Screen): void {
    this.scene.setPropsVisible(true);
    if (this.screen === 'restore' && screen !== 'restore') {
      this.session++; // cancels everything still pending for the painting
      this.restoring = false;
      this.flushJar();
      this.cg.setGameplay(false);
      this.ctrl.stop();
      this.restore.renderer.completeAll();
      this.restore.leave();
      this.restore.clearTags();
      this.restore.coachText(null);
      pinArtwork(null);
    }
    this.screen = screen;
    this.paint.show(screen === 'paint');
    this.scene.paused = screen === 'paint' || document.hidden || this.adPlaying;
    this.menu.show(screen === 'menu');
    this.restore.show(screen === 'restore');
    if (screen === 'museum') this.museum.open(this.save.data.restoration, this.art?.id);
    else this.museum.close();
    if (screen === 'studio') this.studio.open(this.save.data.restoration, this.save.data.creations);
    else this.studio.close();
    if (screen === 'menu') {
      this.refreshMenu();
      this.showMenuScene();
    }
    document.body.dataset.screen = screen;
    this.save.save();
  }

  private refreshMenu(): void {
    const all = this.save.data.restoration;
    const next = nextArtwork(ARTWORKS, all, this.save.data.lastArt);
    const done = completedCount(ARTWORKS, all);
    this.menu.update({
      next,
      nextStatus: next ? artStatus(next, ARTWORKS, all) : 'available',
      nextPercent: next ? restoredPercent(next, all[next.id]) : 0,
      nextProgress: next ? all[next.id] : undefined,
      restored: done,
      total: ARTWORKS.length,
      studioOpen: done > 0,
    });
    if (next) prefetchArtwork(next);
  }

  /** A still life of pigment jars on the shelf beside the menu. */
  private showMenuScene(): void {
    const pigs = [0, 2, 3, 4, 1];
    const lvl = mixingLevel(null, null, pigs);
    this.ctrl.start(lvl, 'menu');
    const jar = this.ctrl.state.tubes.length - 1;
    for (const p of [4, 4, 2, 0, 0]) this.ctrl.state.pour(pigs.indexOf(p), jar);
    this.ctrl.syncVisuals();
    this.ctrl.active = false;
    this.fitMenuScene();
  }

  private fitMenuScene(): void {
    const r = this.menu.col.getBoundingClientRect();
    const { w: W, h: H } = viewport();
    this.scene.anchorBottom = false;
    // The kit easel's crossbar (at 67.6% of its height) meets the frame's bottom edge.
    const stand = this.menu.easel.querySelector<HTMLElement>('.me-stand');
    if (stand) stand.style.setProperty('--me-legs', `${Math.round(stand.offsetWidth * 0.72 * (485 / 352) * (1 - 328 / 485) - 6)}px`);
    if (W / H > 1.15) {
      // A few pigment jars stand on the work table in front of the menu.
      const e = this.menu.easel.getBoundingClientRect();
      const top = Math.max(r.bottom + 8, H * 0.7);
      const room = H - top;
      this.scene.setPropsVisible(room > 90);
      if (room > 90) this.scene.setInsets({ top, bottom: H * 0.02, left: W * 0.05, right: e.width > 0 ? Math.max(W * 0.05, W - e.left + 16) : W * 0.4 });
      return;
    }
    else {
      // Portrait: the jars only appear when there is real room under the menu and the easel.
      const eb = this.menu.easel.getBoundingClientRect();
      const room = H - Math.max(r.bottom, eb.height > 0 ? eb.bottom + 40 : 0);
      this.scene.setPropsVisible(room > 170);
      if (room > 170) this.scene.setInsets({ top: H - room + 12, bottom: 8, left: 24, right: 24 });
      return;
    }
    this.scene.setPropsVisible(true);
  }

  private layout(): void {
    if (this.screen === 'restore') this.restore.layout();
    else if (this.screen === 'menu') this.fitMenuScene();
    else if (this.screen === 'paint') this.paint.layout();
  }

  private continueRestoration(): void {
    const next = nextArtwork(ARTWORKS, this.save.data.restoration, this.save.data.lastArt);
    if (next) this.openArtwork(next, 'restore');
    else this.go('museum');
  }

  // ------------------------------------------------------------ workspace
  private progressFor(a: ArtworkDef): ArtProgress {
    const all = this.save.data.restoration;
    let p = all[a.id];
    if (!p) {
      p = { groups: {}, jars: {}, current: this.easiestGroup(a, {}), started: new Date().toISOString() };
      all[a.id] = p;
    }
    return p;
  }

  /** The tutorial and new paintings start on the simplest recipe. */
  private easiestGroup(a: ArtworkDef, done: Record<string, number>): number {
    let best = 0, bestK = Infinity;
    a.groups.forEach((g, i) => {
      if (done[i] !== undefined) return;
      const parts = Object.keys(g.recipe).length;
      const k = parts * 10 - g.area * 20;
      if (k < bestK) {
        bestK = k;
        best = i;
      }
    });
    return best;
  }

  async openArtwork(a: ArtworkDef, mode: 'restore' | 'studio', creation: Creation | null = null): Promise<void> {
    const sid = ++this.session;
    const from = this.screen;
    const hideOpening = this.toasts.show(`Opening ${a.title}…`, undefined, 4000);
    let assets: ArtworkAssets;
    try {
      assets = await loadArtwork(a);
      hideOpening();
    } catch {
      hideOpening();
      if (this.alive(sid)) this.toasts.show('This painting could not be loaded. Check your connection and try again.', undefined, 3600);
      return;
    }
    // Superseded by another painting, or the player navigated elsewhere meanwhile.
    if (!this.alive(sid) || this.screen !== from) return;
    this.mode = mode;
    this.art = a;
    this.creation = creation;
    this.tints = creation ? { ...creation.tints } : {};
    if (mode === 'restore') this.save.data.lastArt = a.id;
    this.assets = assets;
    pinArtwork(a.id);
    if (this.screen === 'restore') {
      // Switching straight from one painting to another: close the old session cleanly.
      this.go('museum');
      this.session = sid;
    }
    this.go('restore');
    this.restore.previewOn = this.save.data.settings.livePreview;
    this.restore.setArtwork(a, mode);
    const p = mode === 'restore' ? this.progressFor(a) : null;
    this.restore.renderer.setArtwork(a, assets, (g) => (mode === 'studio' ? true : p!.groups[g] !== undefined));
    if (mode === 'studio') for (const [g, hex] of Object.entries(this.tints)) this.restore.renderer.setTint(+g, hexToRgb3(hex));
    const start = mode === 'restore' ? (p!.groups[p!.current] === undefined || isComplete(a, p!) ? p!.current : this.easiestGroup(a, p!.groups)) : 0;
    this.group = null;
    this.selectGroup(Math.min(a.groups.length - 1, start), true);
    this.syncGameplay();
    requestAnimationFrame(() => this.alive(sid) && this.restore.layout());
    // The first painting teaches by doing.
    if (mode === 'restore' && a.order === 0 && !this.save.data.stats.tutorialSeen && restoredGroups(a, p!) === 0) this.setCoach(Object.keys(p!.jars).length ? 1 : 0);
    else this.setCoach(-1);
    if (mode === 'restore' && a.newPigment !== undefined && restoredGroups(a, p!) === 0) {
      const pg = PIGMENTS[a.newPigment];
      setTimeout(() => this.alive(sid) && this.toasts.show(`New pigment: ${pg.name}. ${pg.note}`, rgbToHex(mixCached(recipeUnitsOf(a.newPigment!)).rgb), 4200), 900);
    }
    const next = ARTWORKS[a.order + 1];
    if (next) setTimeout(() => prefetchArtwork(next), 4000);
  }

  private pigmentsForMode(): number[] {
    if (!this.art) return [];
    if (this.mode === 'restore') return this.art.pigments;
    return unlockedPigments(ARTWORKS, this.save.data.restoration);
  }

  /** Switch the colour being worked on; each colour keeps its own unfinished mix. */
  selectGroup(g: number, force = false): void {
    // Not while the closing restoration plays: the lab stays inactive and the finale always follows.
    if (!this.art || this.restore.inFinale || this.restoring) return;
    if (g === this.group && !force) return;
    this.flushJar();
    this.group = g;
    this.hintLevel = 0;
    this.restore.setHint(null, 0);
    const p = this.mode === 'restore' ? this.progressFor(this.art) : null;
    if (p) p.current = g;
    const jar = p?.jars[g];
    this.restore.setSelected(g);
    this.ctrl.start(mixingLevel(this.mode === 'restore' ? this.art : null, this.mode === 'restore' ? g : null, this.pigmentsForMode(), jar), this.mode as Mode);
    if (this.coachStep === 0) this.setCoach(1);
    this.refreshWorkspace();
    requestAnimationFrame(() => this.restore.layout());
    this.audio.select();
  }

  private chipData(): { states: ChipState[]; scores: (number | undefined)[]; colors?: string[] } {
    const a = this.art!;
    if (this.mode === 'studio') {
      return { states: a.groups.map((_g, i) => (this.tints[i] ? 'done' : 'todo')), scores: [], colors: a.groups.map((g, i) => this.tints[i] ?? g.original) };
    }
    const p = this.progressFor(a);
    return {
      states: a.groups.map((_g, i) => (p.groups[i] !== undefined ? 'done' : p.jars[i] ? 'working' : 'todo')),
      scores: a.groups.map((_g, i) => p.groups[i]),
    };
  }

  private refreshWorkspace(): void {
    if (!this.art) return;
    const c = this.chipData();
    this.restore.setChips(c.states, c.scores, c.colors);
    if (this.mode === 'restore') {
      const p = this.progressFor(this.art);
      this.restore.setPercent(restoredPercent(this.art, p), restoredGroups(this.art, p), this.art.groups.length);
    } else this.restore.setPercent(100, this.art.groups.length, this.art.groups.length);
    this.onMixChanged();
  }

  private onMixChanged(): void {
    if (this.screen !== 'restore' || !this.art || this.group === null || this.ctrl.mode === 'menu') return;
    const m = RestoreScreen.jarMatch(this.ctrl, this.mode === 'restore' ? this.art : null, this.mode === 'restore' ? this.group : null);
    const busy = this.ctrl.busy;
    const canApply = !busy && m.mix !== null && (this.mode === 'studio' || m.accuracy >= this.art.pass - 1e-9);
    this.restore.setMatch(m, this.art.pass, canApply, this.ctrl.canUndo());
    this.refreshReserve();
    // A hint describes the jar it was given for: hide it once the mix changes.
    if (this.hintLevel > 0 && this.jarKey() !== this.hintJar) this.restore.setHint(null, this.hintLevel);
    this.updatePreview();
    // Remember the unfinished mix (saved lazily).
    if (this.mode === 'restore') {
      const p = this.progressFor(this.art);
      const jar = this.ctrl.state.tubes[this.ctrl.state.tubes.length - 1].comp;
      const units = jar.map((v) => Math.round(v / UNIT));
      const had = !!p.jars[this.group];
      if (units.some((u) => u > 0)) p.jars[this.group] = units;
      else delete p.jars[this.group];
      if (had !== !!p.jars[this.group]) {
        const c = this.chipData();
        this.restore.setChips(c.states, c.scores);
      }
      if (this.saveJarTimer === null) this.saveJarTimer = window.setTimeout(() => this.flushJar(), 1500);
      if (this.coachStep === 2 && canApply) this.setCoach(3);
    }
  }

  private jarUnits(): number[] {
    const jar = this.ctrl.state.tubes[this.ctrl.state.tubes.length - 1].comp;
    return jar.map((v) => Math.round(v / UNIT));
  }
  private jarKey(): string {
    return this.jarUnits().join(',');
  }

  /**
   * Paint Reserve (optional): keep a copy of the current mix, then later pour it
   * into an empty jar as the base of another colour. Nothing requires it.
   */
  private refreshReserve(): void {
    if (!this.art || this.mode !== 'restore') return this.restore.setReserve('hidden', null);
    const res = this.progressFor(this.art).reserve;
    const jar = this.jarUnits();
    const empty = jar.every((u) => u === 0);
    const color = res ? rgbToHex(mixCached(res).rgb) : null;
    const n = res ? res.reduce((a, b) => a + b, 0) : 0;
    if (empty) this.restore.setReserve(res ? 'use' : 'hidden', color, n);
    else this.restore.setReserve(res && res.join() === jar.join() ? 'hidden' : res ? 'replace' : 'keep', color, n);
  }

  private useReserve(): void {
    if (!this.art || this.group === null || this.mode !== 'restore' || this.ctrl.busy || this.restore.inFinale) return;
    const p = this.progressFor(this.art);
    const jar = this.jarUnits();
    if (jar.some((u) => u > 0)) {
      p.reserve = jar;
      this.toasts.show('Mix kept. Pour it into an empty jar as the base of another colour.', rgbToHex(mixCached(jar).rgb), 2600);
    } else if (p.reserve) {
      const units = p.reserve.slice();
      p.jars[this.group] = units;
      this.ctrl.start(mixingLevel(this.art, this.group, this.pigmentsForMode(), units), this.mode as Mode);
      this.audio.select();
    }
    this.save.save();
    this.onMixChanged();
  }

  /** Free hint from the real jar: direction → useful pigment → exact recipe. */
  private showHint(): void {
    if (!this.art || this.group === null || this.mode !== 'restore' || this.restore.inFinale) return;
    const g = this.art.groups[this.group];
    this.hintLevel = Math.min(3, this.hintLevel + 1) as 1 | 2 | 3;
    const hint = mixHint(this.hintLevel as 1 | 2 | 3, this.jarUnits(), recipeUnits(g.recipe), rgbToLab(hexToRgb3(g.target)), this.pigmentsForMode(), JAR_CAPACITY);
    this.hintJar = this.jarKey();
    this.restore.setHint(hint.text, this.hintLevel);
    if (hint.pigment !== undefined) {
      const idx = this.pigmentsForMode().indexOf(hint.pigment);
      if (idx >= 0) this.restore.flashTag(idx);
    }
    this.save.data.stats.hintsUsed++;
    this.save.save();
    this.audio.select();
  }

  private flushJar(): void {
    if (this.saveJarTimer !== null) clearTimeout(this.saveJarTimer);
    this.saveJarTimer = null;
    this.save.save();
  }

  private updatePreview(): void {
    if (!this.art || this.group === null) return;
    const on = this.mode === 'restore' && this.save.data.settings.livePreview && !this.restore.inFinale;
    const jar = this.ctrl.state.tubes[this.ctrl.state.tubes.length - 1].comp;
    const has = compTotal(jar) > 0;
    this.restore.renderer.setPreview(on && has ? this.group : null, on && has ? mixCached(jar).rgb : null);
  }

  /** Restore: the matched mix is absorbed by the canvas and the original colours return. */
  private async restoreGroup(): Promise<void> {
    if (!this.art || this.group === null || this.ctrl.busy || this.restoring || this.restore.inFinale) return;
    const sid = this.session;
    const a = this.art;
    const g = this.group;
    const m = RestoreScreen.jarMatch(this.ctrl, a, g);
    if (!m.mix || m.accuracy < a.pass - 1e-9) return;
    const p = this.progressFor(a);
    const first = p.groups[g] === undefined;
    const improved = !first && m.accuracy > (p.groups[g] ?? 0) + 1e-9;
    p.groups[g] = Math.max(p.groups[g] ?? 0, m.accuracy);
    delete p.jars[g];
    if (first) this.save.data.stats.colorsRestored++;
    const complete = isComplete(a, p);
    if (complete && !p.completed) p.completed = new Date().toISOString();
    if (complete && first) {
      // Recorded now, so leaving during the closing animation loses nothing.
      this.save.data.stats.paintingsCompleted++;
      this.save.data.stats.tutorialSeen = true;
    }
    this.save.save(complete && first);
    // Jar confirmation: a soft sparkle, then the jar empties into the canvas.
    const jarIdx = this.ctrl.state.tubes.length - 1;
    this.scene.particles.sparkle(this.scene.worldTop(jarIdx), new THREE.Color(m.mix[0], m.mix[1], m.mix[2]), 26);
    this.scene.tubes[jarIdx]?.splash(0.5);
    this.audio.paint();
    if (this.coachStep === 3) this.setCoach(4);
    if (!first) this.toasts.show(improved ? `Improved to ${formatAccuracy(p.groups[g])}` : `Best stays ${formatAccuracy(p.groups[g])}`, a.groups[g].target, 1800);
    const anim = this.restore.renderer.restore(g);
    this.restore.celebrate(m.accuracy);
    if (complete && first) {
      this.restoring = true;
      this.ctrl.active = false;
      this.restore.setMatch(m, a.pass, false, false);
      await anim;
      if (!this.alive(sid)) return;
      this.restoring = false;
      await this.finishPainting(sid);
      return;
    }
    // Next colour: the next unrestored group (players may still pick any other).
    const next = this.nextOpenGroup(g);
    this.selectGroup(next ?? g, true);
  }

  private nextOpenGroup(from: number): number | null {
    if (!this.art) return null;
    const p = this.progressFor(this.art);
    const n = this.art.groups.length;
    for (let k = 1; k <= n; k++) {
      const i = (from + k) % n;
      if (p.groups[i] === undefined) return i;
    }
    return null;
  }

  private async finishPainting(sid: number): Promise<void> {
    const a = this.art!;
    const p = this.progressFor(a);
    this.setCoach(-1);
    this.cg.setGameplay(false);
    this.cg.happytime();
    this.audio.levelComplete(3);
    this.paintingsSinceAd++;
    const next = nextArtwork(ARTWORKS, this.save.data.restoration, '');
    await this.restore.playFinale(a, averageAccuracy(a, p), !!next, () => this.alive(sid), isMastered(a, p), paintingStars(a, p));
  }

  /** After a finished painting: a natural break where a midgame ad may play. */
  private async afterPainting(where: 'museum' | 'next'): Promise<void> {
    if (this.navBusy) return; // double taps on the finale buttons
    this.navBusy = true;
    try {
      const now = Date.now();
      if (this.cg.active && this.paintingsSinceAd >= 1 && now - this.lastAdAt > 180000) {
        this.paintingsSinceAd = 0;
        this.lastAdAt = now;
        // Always resolves (errors, no fill, adblock, timeouts): the player continues right after.
        // Until then the UI ignores input, as the platform asks during an ad request.
        document.body.classList.add('ad-wait');
        try {
          await this.cg.midgame();
        } finally {
          document.body.classList.remove('ad-wait');
        }
      }
    } finally {
      this.navBusy = false;
    }
    if (where === 'museum') this.go('museum');
    else this.continueRestoration();
  }

  private leaveWorkspace(): void {
    this.go(this.mode === 'studio' ? 'studio' : 'museum');
  }

  private showInfo(): void {
    if (!this.art) return;
    const m = new Modal(this.ui, this.art.title, 'art-detail');
    m.card.append(h('div', { class: 'detail-sub' }, `${this.art.artist} · ${this.art.year}`), h('div', { class: 'scrollable' }, infoCard(this.art)));
    m.onClose = () => setTimeout(() => m.destroy(), 300);
    m.open();
  }

  private setCoach(step: number): void {
    this.coachStep = step;
    const c = COACH[step];
    this.restore.coachText(c ? c.text : null, c ? c.anchor : null);
    if (step === 4) setTimeout(() => this.coachStep === 4 && this.setCoach(-1), 6000);
  }

  // ------------------------------------------------------------ Creative Studio
  private applyTint(): void {
    if (!this.art || this.group === null) return;
    const jar = this.ctrl.state.tubes[this.ctrl.state.tubes.length - 1].comp;
    if (compTotal(jar) <= 0) return;
    const rgb = mixCached(jar).rgb;
    this.tints[this.group] = rgbToHex(rgb);
    this.restore.renderer.setTint(this.group, rgb);
    this.restore.renderer.setSelected(null);
    setTimeout(() => this.group !== null && this.restore.renderer.setSelected(this.group), 900);
    this.audio.paint();
    this.refreshWorkspace();
  }

  private revertTint(): void {
    if (!this.art || this.group === null || !this.tints[this.group]) return;
    delete this.tints[this.group];
    this.restore.renderer.setTint(this.group, null);
    this.refreshWorkspace();
  }

  private saveCreation(): void {
    if (!this.art) return;
    if (!Object.keys(this.tints).length) {
      this.toasts.show('Apply at least one colour first.');
      return;
    }
    const m = new Modal(this.ui, 'Save version');
    const input = h('input', { class: 'text-input', type: 'text', maxlength: '40', value: this.creation?.name ?? `${this.art.title} — my version`, 'aria-label': 'Version name' }) as HTMLInputElement;
    const ok = () => {
      const name = input.value.trim() || 'Untitled';
      if (this.creation) {
        this.creation.name = name;
        this.creation.tints = { ...this.tints };
        this.creation.date = new Date().toISOString();
      } else {
        this.creation = { id: `c-${Date.now().toString(36)}`, art: this.art!.id, name, tints: { ...this.tints }, date: new Date().toISOString() };
        this.save.data.creations.push(this.creation);
      }
      this.save.save();
      m.close();
      this.toasts.show(`Saved “${name}”`);
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && ok());
    m.card.append(input, h('div', { class: 'modal-actions' }, h('button', { class: 'btn', onClick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onClick: ok }, 'Save')));
    m.onClose = () => setTimeout(() => m.destroy(), 300);
    m.open();
    requestAnimationFrame(() => input.select());
  }

  private async exportCreation(): Promise<void> {
    if (!this.art || !this.assets) return;
    try {
      const blob = await exportPng(this.art, this.assets, this.tints);
      const url = URL.createObjectURL(blob);
      const link = h('a', { href: url, download: `${this.art.id}-${this.creation?.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'my-version'}.png` }) as HTMLAnchorElement;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      this.toasts.show('PNG exported');
    } catch {
      this.toasts.show('Export is not available in this browser.');
    }
  }

  // ------------------------------------------------------------ keyboard
  private onKey(e: KeyboardEvent): void {
    this.audio.unlock();
    if (this.screen !== 'restore' || !this.art || (e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (document.querySelector('.modal.open')) return;
    const n = this.art.groups.length;
    if (e.key === ']' || e.key === '.') this.selectGroup(((this.group ?? -1) + 1) % n);
    else if (e.key === '[' || e.key === ',') this.selectGroup(((this.group ?? 0) - 1 + n) % n);
    else if ((e.key === 'Enter' && !(e.target as HTMLElement)?.closest('button')) || e.key === 'Enter' && e.shiftKey) this.mode === 'studio' ? this.applyTint() : this.restoreGroup();
  }

  // ------------------------------------------------------------ settings & look
  private openSettings(): void {
    openSettings(this.ui, {
      get: () => this.save.data.settings,
      change: (patch) => {
        Object.assign(this.save.data.settings, patch);
        this.applySettings();
        if ('appearance' in patch) this.applyLook();
        this.save.save();
      },
      resetProgress: () => {
        this.save.reset();
        this.applySettings();
        this.applyLook();
        this.go('menu');
        this.toasts.show('Progress reset');
      },
    });
  }

  private applySettings(): void {
    const s: Settings = this.save.data.settings;
    this.audio.setVolumes(s.sfx, s.music);
    document.body.classList.toggle('hc', s.highContrast);
    document.body.classList.toggle('rm', s.reducedMotion);
    this.scene.setReducedMotion(s.reducedMotion);
    this.restore.renderer.reducedMotion = s.reducedMotion;
    this.restore.hintsOn = s.colorHints;
    this.restore.showNumbers = s.showNumbers;
    this.restore.previewOn = s.livePreview;
    this.ctrl.holdEnabled = s.holdToPour;
    let q: Quality = 'high';
    if (s.quality === 'auto') {
      const mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
      q = mobile ? 'medium' : 'high';
    } else q = s.quality;
    this.scene.setQuality(q);
    this.paint.quality = q;
    this.restore.renderer.maxPixelRatio = q === 'low' ? 1 : q === 'medium' ? 1.5 : 2;
    if (this.screen === 'restore') {
      this.restore.layout();
      this.onMixChanged();
    }
  }

  private get isDark(): boolean {
    const a = this.save.data.settings.appearance;
    return a === 'dark' || (a === 'auto' && this.darkQuery.matches);
  }

  private applyLook(): void {
    const dark = this.isDark;
    const pal = dark ? ATELIER.dark : ATELIER.light;
    this.scene.setTheme(pal, dark);
    document.body.classList.toggle('dark', dark);
    const root = document.documentElement.style;
    const vars: [string, string][] = [['--wall', pal.wall], ['--wall-low', pal.wallLow], ['--surface', pal.surface], ['--surface-2', pal.surface2], ['--ink', pal.ink], ['--ink-soft', pal.inkSoft], ['--line', pal.line], ['--accent', pal.accent], ['--accent-ink', pal.accentInk]];
    for (const [k, v] of vars) root.setProperty(k, v);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', pal.wall);
    this.scene.setGlass(0.08, 0, false);
    this.scene.setSupport('oak', dark ? '#5E3F27' : '#A9713F', dark ? '#432C1B' : '#7C4F2C', 1);
    this.scene.setMixing(1, 1);
    this.scene.setShape('jar');
    this.audio.setMusicTheme('calm');
  }


  // ------------------------------------------------------------ paint studio (vertical slice)
  /** Pigments in the new studio: the work's own palette plus every pigment unlocked so far. */
  private paintPigments(a: ArtworkDef): number[] {
    const set = new Set([...a.pigments, ...unlockedPigments(ARTWORKS, this.save.data.restoration)]);
    return PIGMENT_UNLOCK_ORDER.filter((p) => set.has(p)).slice(0, 8);
  }

  async openPaint(a: ArtworkDef): Promise<void> {
    this.go('paint');
    this.art = a;
    this.cg.setGameplay(true);
    await this.paint.open(a, this.paintPigments(a));
    requestAnimationFrame(() => this.paint.layout());
  }

  /**
   * A finished painting counts as completed whatever its colours: it unlocks the
   * next work exactly like a faithful restoration, and joins the museum as a version.
   */
  private savePainted(a: ArtworkDef, tints: Record<string, string>, sim: Record<string, number>): void {
    const p = this.progressFor(a);
    const first = !p.completed;
    a.groups.forEach((_g, i) => {
      const v = sim[String(i)];
      if (v !== undefined) p.groups[String(i)] = Math.max(0, Math.min(100, v));
    });
    p.jars = {};
    if (first) {
      p.completed = new Date().toISOString();
      this.save.data.stats.paintingsCompleted++;
    }
    this.save.data.creations.push({ id: `c-${Date.now().toString(36)}`, art: a.id, name: `${a.title} — my version`, tints: { ...tints }, date: new Date().toISOString() });
    this.save.data.lastArt = a.id;
    this.save.save(true);
    this.toasts.show('Saved to your museum');
  }

}

function hexToRgb3(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}

function recipeUnitsOf(p: number): number[] {
  const u = new Array(PIGMENT_COUNT).fill(0);
  u[p] = 1;
  return u;

}
