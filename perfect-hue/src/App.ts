import * as THREE from 'three';
import { SceneManager, type Quality } from './rendering/SceneManager';
import { GameController, type Mode } from './core/GameController';
import { InputManager } from './core/InputManager';
import { AudioManager } from './services/AudioManager';
import { SaveManager, type Settings, type Creation } from './services/SaveManager';
import { CrazyGamesService } from './services/CrazyGamesService';
import type { Palette } from './services/Cosmetics';
import { compTotal, UNIT } from './core/Liquid';
import { mixCached } from './colors/PigmentMixer';
import { rgbToHex } from './colors/ColorMath';
import { PIGMENTS, PIGMENT_COUNT } from './colors/Pigments';
import { formatAccuracy } from './colors/ColorAccuracy';
import type { ArtworkDef } from './art/ArtworkTypes';
import { ARTWORKS, artworkById, mixingLevel, recipeUnits } from './art/ArtworkDB';
import { loadArtwork, prefetchArtwork, type ArtworkAssets } from './art/ArtworkAssets';
import { exportPng } from './art/ArtworkRenderer';
import {
  artStatus, averageAccuracy, completedCount, isComplete, nextArtwork, restoredGroups, restoredPercent, unlockedPigments,
  type ArtProgress,
} from './art/Progression';
import { RestoreScreen, type ChipState } from './ui/RestoreScreen';
import { MainMenu } from './ui/MainMenu';
import { MuseumScreen, infoCard } from './ui/MuseumScreen';
import { StudioScreen } from './ui/StudioScreen';
import { Toasts } from './ui/Toasts';
import { Modal } from './ui/Modal';
import { openSettings } from './ui/Settings';
import { h } from './ui/dom';

type Screen = 'menu' | 'museum' | 'studio' | 'restore';

const ATELIER: { light: Palette; dark: Palette } = {
  light: { wall: '#F1EBE0', wallLow: '#E4DACA', surface: '#FBF8F2', surface2: '#EEE6D9', ink: '#2B2520', inkSoft: '#6F665B', line: '#DCD1C0', accent: '#46563F', accentInk: '#FBF8F2', shadow: '#5A4A38' },
  dark: { wall: '#24211E', wallLow: '#1A1816', surface: '#2E2A26', surface2: '#38332E', ink: '#F0EAE0', inkSoft: '#B2A99C', line: '#45403A', accent: '#B9C7AE', accentInk: '#1F241C', shadow: '#000000' },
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
  private loadToken = 0;
  private saveJarTimer: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.save = new SaveManager(this.cg);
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

    // Every UI button press unlocks audio (autoplay policy) and clicks softly.
    this.ui.addEventListener('click', (e) => {
      this.audio.unlock();
      if ((e.target as HTMLElement).closest('button')) this.audio.uiClick();
    });
    window.addEventListener('pointerdown', () => this.audio.unlock(), { passive: true });
    window.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => {
      this.audio.setMute('hidden', document.hidden);
      this.scene.paused = document.hidden || this.adPlaying;
      if (document.hidden) {
        this.flushJar();
        this.save.save(true);
      } else this.restore.renderer.invalidate();
    });
    const relayout = () => requestAnimationFrame(() => this.layout());
    window.addEventListener('resize', relayout);
    window.addEventListener('orientationchange', () => setTimeout(relayout, 250));
    window.addEventListener('pagehide', () => {
      this.flushJar();
      this.save.save(true);
    });
    this.darkQuery.addEventListener?.('change', () => this.save.data.settings.appearance === 'auto' && this.applyLook());
    this.cg.onMuteChange = (m) => this.audio.setMute('platform', m);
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
        this.scene.paused = document.hidden;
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
  private go(screen: Screen): void {
    this.scene.setPropsVisible(true);
    if (this.screen === 'restore' && screen !== 'restore') {
      this.flushJar();
      this.cg.gameplayStop();
      this.ctrl.stop();
      this.restore.clearTags();
      this.restore.coachText(null);
    }
    this.screen = screen;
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
    const W = window.innerWidth, H = window.innerHeight;
    if (W / H > 1.15) {
      const e = this.menu.easel.getBoundingClientRect();
      const top = e.height > 0 ? Math.min(H * 0.8, e.bottom + 10) : H * 0.62;
      this.scene.setInsets({ top, bottom: H * 0.03, left: Math.max(r.right + W * 0.04, e.left), right: Math.max(W * 0.04, W - e.right) });
    }
    else {
      // Portrait: the jars only appear when there is real room under the menu.
      const room = H - r.bottom;
      this.scene.setPropsVisible(room > 130);
      if (room > 130) this.scene.setInsets({ top: r.bottom + 12, bottom: 8, left: 24, right: 24 });
      return;
    }
    this.scene.setPropsVisible(true);
  }

  private layout(): void {
    if (this.screen === 'restore') this.restore.layout();
    else if (this.screen === 'menu') this.fitMenuScene();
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
    const token = ++this.loadToken;
    this.mode = mode;
    this.art = a;
    this.creation = creation;
    this.tints = creation ? { ...creation.tints } : {};
    if (mode === 'restore') this.save.data.lastArt = a.id;
    this.toasts.show(`Opening ${a.title}…`, undefined, 1400);
    let assets: ArtworkAssets;
    try {
      assets = await loadArtwork(a);
    } catch {
      if (token === this.loadToken) this.toasts.show('This painting could not be loaded. Check your connection and try again.', undefined, 3600);
      return;
    }
    if (token !== this.loadToken) return;
    this.assets = assets;
    this.go('restore');
    this.restore.previewOn = this.save.data.settings.livePreview;
    this.restore.setArtwork(a, mode);
    const p = mode === 'restore' ? this.progressFor(a) : null;
    this.restore.renderer.setArtwork(a, assets, (g) => (mode === 'studio' ? true : p!.groups[g] !== undefined));
    if (mode === 'studio') for (const [g, hex] of Object.entries(this.tints)) this.restore.renderer.setTint(+g, hexToRgb3(hex));
    const start = mode === 'restore' ? (p!.groups[p!.current] === undefined || isComplete(a, p!) ? p!.current : this.easiestGroup(a, p!.groups)) : 0;
    this.group = null;
    this.selectGroup(Math.min(a.groups.length - 1, start), true);
    this.cg.gameplayStart();
    requestAnimationFrame(() => this.restore.layout());
    // The first painting teaches by doing.
    if (mode === 'restore' && a.order === 0 && !this.save.data.stats.tutorialSeen && restoredGroups(a, p!) === 0) this.setCoach(Object.keys(p!.jars).length ? 1 : 0);
    else this.setCoach(-1);
    if (mode === 'restore' && a.newPigment !== undefined && restoredGroups(a, p!) === 0) {
      const pg = PIGMENTS[a.newPigment];
      setTimeout(() => this.toasts.show(`New pigment: ${pg.name}. ${pg.note}`, rgbToHex(mixCached(recipeUnitsOf(a.newPigment!)).rgb), 4200), 900);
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
    if (!this.art || this.restore.inFinale) return;
    if (g === this.group && !force) return;
    this.flushJar();
    this.group = g;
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
    if (!this.art || this.group === null || this.ctrl.busy) return;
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
    this.save.save();
    // Jar confirmation: a soft sparkle, then the jar empties into the canvas.
    const jarIdx = this.ctrl.state.tubes.length - 1;
    this.scene.particles.sparkle(this.scene.worldTop(jarIdx), new THREE.Color(m.mix[0], m.mix[1], m.mix[2]), 26);
    this.scene.tubes[jarIdx]?.splash(0.5);
    this.audio.paint();
    if (this.coachStep === 3) this.setCoach(4);
    if (!first) this.toasts.show(improved ? `Improved to ${formatAccuracy(p.groups[g])}` : `Best stays ${formatAccuracy(p.groups[g])}`, a.groups[g].target, 1800);
    const anim = this.restore.renderer.restore(g);
    if (complete && first) {
      this.ctrl.active = false;
      this.restore.setMatch(m, a.pass, false, false);
      await anim;
      this.finishPainting();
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

  private async finishPainting(): Promise<void> {
    const a = this.art!;
    const p = this.progressFor(a);
    this.setCoach(-1);
    this.save.data.stats.tutorialSeen = true;
    this.save.save(true);
    this.cg.gameplayStop();
    this.cg.happytime();
    this.audio.levelComplete(3);
    this.paintingsSinceAd++;
    const next = nextArtwork(ARTWORKS, this.save.data.restoration, '');
    await this.restore.playFinale(a, averageAccuracy(a, p), !!next);
  }

  /** After a finished painting: a natural break where a midgame ad may play. */
  private async afterPainting(where: 'museum' | 'next'): Promise<void> {
    const now = Date.now();
    if (this.cg.active && this.paintingsSinceAd >= 1 && now - this.lastAdAt > 180000) {
      this.paintingsSinceAd = 0;
      this.lastAdAt = now;
      await this.cg.midgame();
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
    this.scene.setSupport('oak', dark ? '#6B5844' : '#CDB08A', dark ? '#4F4132' : '#AE8F68', 1);
    this.scene.setMixing(1, 1);
    this.scene.setShape('classic');
    this.audio.setMusicTheme('calm');
  }

  // ------------------------------------------------------------ test hooks
  installTestHooks(): void {
    const w = window as unknown as Record<string, unknown>;
    const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));
    /** Pour the recorded recipe (or a fraction of it) straight into the jar. */
    const pourRecipe = (fraction = 1) => {
      if (!this.art || this.group === null) return;
      const units = recipeUnits(this.art.groups[this.group].recipe);
      const pigs = this.pigmentsForMode();
      const jar = this.ctrl.state.tubes.length - 1;
      units.forEach((u, pg) => {
        const n = Math.round(u * fraction);
        for (let k = 0; k < n; k++) {
          const idx = pigs.indexOf(pg);
          if (idx < 0) continue;
          this.ctrl.state.pour(idx, jar);
          this.ctrl.state.tubes[idx].comp = this.ctrl.state.tubes[idx].comp.map((_v, i) => (i === pg ? 12 * UNIT : 0));
        }
      });
      this.ctrl.syncVisuals();
      this.onMixChanged();
    };
    w.__THREE_GAME_TEST_HOOKS__ = {
      seed: (_n: number) => true,
      setPausedForScreenshot: (p: boolean) => {
        this.scene.paused = p;
        this.restore.renderer.paused = p;
        if (!p) this.restore.renderer.invalidate();
        return true;
      },
      setState: async (name: string) => {
        this.scene.paused = false;
        this.restore.renderer.paused = false;
        document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open'));
        const open = async (id: string, mode: 'restore' | 'studio' = 'restore') => {
          await this.openArtwork(artworkById(id)!, mode);
          await settle(200);
        };
        const restoreSome = (id: string, n: number) => {
          const a = artworkById(id)!;
          const p = this.progressFor(a);
          for (let g = 0; g < n && g < a.groups.length; g++) p.groups[g] = 97 + (g % 3);
        };
        if (name === 'menu') this.go('menu');
        else if (name === 'museum') {
          for (const a of ARTWORKS.slice(0, 3)) restoreSome(a.id, 99);
          restoreSome(ARTWORKS[3].id, 2);
          this.go('museum');
        } else if (name === 'tutorial') {
          delete this.save.data.restoration[ARTWORKS[0].id];
          this.save.data.stats.tutorialSeen = false;
          await open(ARTWORKS[0].id);
        } else if (name === 'active-play' || name === 'restore') {
          const a = artworkById('starry-night')!;
          delete this.save.data.restoration[a.id];
          restoreSome(a.id, 3);
          this.progressFor(a).current = 3;
          await open(a.id);
          pourRecipe(0.6);
          await settle(200);
        } else if (name === 'portrait-work') {
          const a = artworkById('pearl-earring')!;
          delete this.save.data.restoration[a.id];
          restoreSome(a.id, 4);
          this.progressFor(a).current = 5;
          await open(a.id);
          pourRecipe(1);
          await settle(200);
        } else if (name === 'restoring') {
          const a = artworkById('the-kiss')!;
          delete this.save.data.restoration[a.id];
          restoreSome(a.id, 2);
          this.progressFor(a).current = 3;
          await open(a.id);
          pourRecipe(1);
          void this.restoreGroup();
          await settle(900);
        } else if (name === 'finale') {
          const a = artworkById('great-wave')!;
          delete this.save.data.restoration[a.id];
          restoreSome(a.id, a.groups.length - 1);
          this.progressFor(a).current = a.groups.length - 1;
          await open(a.id);
          pourRecipe(1);
          await this.restoreGroup();
          // Wait for the closing card (after the before/after sweep).
          for (let t = 0; t < 80 && !document.querySelector('.finale-card.on'); t++) await settle(100);
          await settle(400);
        } else if (name === 'studio') {
          for (const a of ARTWORKS.slice(0, 3)) restoreSome(a.id, 99);
          this.go('studio');
        } else if (name === 'studio-work') {
          restoreSome('starry-night', 99);
          await open('starry-night', 'studio');
          for (const [g, hex] of [[2, '#C8553D'], [4, '#E9C46A']] as const) {
            this.tints[g] = hex;
            this.restore.renderer.setTint(g, hexToRgb3(hex));
          }
          this.refreshWorkspace();
          await settle(200);
        } else throw new Error(`Unknown state ${name}`);
        await settle();
        return { state: name };
      },
      /** Difference between the painting on screen and the untouched original. */
      artDiff: () => this.restore.renderer.diffFromOriginal(),
      /** Read-only snapshot for e2e tests. */
      snapshot: () => ({
        screen: this.screen,
        art: this.art?.id ?? null,
        mode: this.mode,
        group: this.group,
        busy: this.ctrl.busy,
        selected: this.ctrl.selected,
        finale: this.restore.inFinale,
        tubes: this.screen === 'restore' ? this.ctrl.state.tubes.map((t, i) => ({ comp: t.comp.slice(), capacity: t.capacity, rect: this.scene.tubeScreenRect(i) })) : [],
        pigments: this.pigmentsForMode(),
        recipe: this.art && this.group !== null ? recipeUnits(this.art.groups[this.group].recipe) : null,
        progress: this.art ? this.save.data.restoration[this.art.id] ?? null : null,
        match: this.screen === 'restore' && this.art ? RestoreScreen.jarMatch(this.ctrl, this.mode === 'restore' ? this.art : null, this.group).accuracy : 0,
        pass: this.art?.pass ?? 0,
      }),
      app: this,
    };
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
