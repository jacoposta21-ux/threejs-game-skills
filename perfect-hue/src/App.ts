import { watchViewport } from './ui/viewport';
import { AudioManager } from './services/AudioManager';
import { SaveManager, MAX_CREATIONS, type Settings, type Creation } from './services/SaveManager';
import { CrazyGamesService } from './services/CrazyGamesService';
import { mixCached } from './colors/PigmentMixer';
import { rgbToHex } from './colors/ColorMath';
import { PIGMENTS } from './colors/Pigments';
import { JAR_CAPACITY, type ArtworkDef } from './art/ArtworkTypes';
import { ARTWORKS, artworkById } from './art/ArtworkDB';
import { loadArtwork, pinArtwork, prefetchArtwork, type ArtworkAssets } from './art/ArtworkAssets';
import { download, renderVersion, toPng } from './art/TintRenderer';
import { fullTints, zoneCount } from './art/Zones';
import {
  artStatus, canvasFull, canvasTints, completedCount, isComplete, nextArtwork, recordCanvas, restoredGroups, restoredPercent, tubesFor,
  unlockedCount, unlockedPigments,
  MAX_TUBES, MAX_TUBES_SMALL, type ArtProgress,
} from './art/Progression';
import { dailyFor, dailyMood, dayKey, type Daily } from './art/Daily';
import { frameLeft, frameOpen, nextFrame, openFrames, type FrameGoal } from './art/Frames';
import { moodIdea, moodsOf } from './art/Moods';
import { MainMenu } from './ui/MainMenu';
import { openFramesPanel } from './ui/FramesPanel';
import { frameUrl } from './ui/kit';
import { MuseumScreen, artThumb, infoCard, sameColours } from './ui/MuseumScreen';
import { VersionsScreen } from './ui/VersionsScreen';
import { Toasts } from './ui/Toasts';
import { Modal, confirmDialog } from './ui/Modal';
import { openSettings } from './ui/Settings';
import { h, ICONS } from './ui/dom';
import type { FinishInfo, PaintStudio } from './paint/PaintStudio';

type Screen = 'menu' | 'museum' | 'versions' | 'paint';

interface Look { wall: string; wallLow: string; surface: string; surface2: string; ink: string; inkSoft: string; line: string; accent: string; accentInk: string }
const ATELIER: { light: Look; dark: Look } = {
  // Sage plaster wall, warm wood, cream cards, emerald action.
  light: { wall: '#5E6D58', wallLow: '#6E4A2E', surface: '#F7EFDF', surface2: '#EBDFC6', ink: '#33261B', inkSoft: '#6B5947', line: '#DCCBAB', accent: '#2F7A4B', accentInk: '#FFFBF0' },
  dark: { wall: '#262E28', wallLow: '#3A281A', surface: '#2E2720', surface2: '#3A3128', ink: '#F3EADA', inkSoft: '#C4B59E', line: '#55483A', accent: '#4FA36E', accentInk: '#10201A' },
};
/** Canvas colours stored by the first trial of the paint studio, before they joined the save. */
const TRIAL_KEY = 'perfect-hue.paint-slice';

/** Application shell: owns services, screens and the flow between them. */
export class App {
  readonly cg = new CrazyGamesService();
  readonly save: SaveManager;
  readonly audio = new AudioManager();
  private ui = document.getElementById('ui')!;
  private menu: MainMenu;
  private museum: MuseumScreen;
  private versions: VersionsScreen;
  /** The painting table. Loaded (with the 3D engine) the first time a painting opens. */
  paint: PaintStudio | null = null;
  private paintLoading: Promise<PaintStudio> | null = null;
  private toasts: Toasts;
  screen: Screen = 'menu';
  private from: Screen = 'menu';
  private darkQuery = matchMedia('(prefers-color-scheme: dark)');
  private paintingsSinceAd = 0;
  private lastAdAt = 0;
  art: ArtworkDef | null = null;
  /** Every async open captures it: an older painting can never appear over a newer choice. */
  private session = 0;
  private navBusy = false;
  private newFrame = false;
  /** False until the loading screen goes: play is not reported before that. */
  private booted = false;
  /** Works finished for the first time in this visit (what they unlock is told once). */
  private justFinished = new Set<string>();

  constructor(private canvas: HTMLCanvasElement) {
    this.save = new SaveManager(this.cg, typeof localStorage !== 'undefined' ? localStorage : null, {
      groups: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.groups.length])),
      zones: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.groups.map((_g, i) => zoneCount(a, i))])),
      jarCapacity: JAR_CAPACITY,
      pigments: Object.fromEntries(ARTWORKS.map((a) => [a.id, a.pigments])),
    });
    this.menu = new MainMenu(this.ui, {
      play: () => this.continuePainting(),
      museum: () => this.go('museum'),
      versions: () => this.go('versions'),
      settings: () => this.openSettings(),
      daily: () => void this.openArtwork(artworkById(this.today().art)!),
    });
    this.museum = new MuseumScreen(this.ui, {
      back: () => this.go('menu'),
      paint: (a, c) => (c ? this.clearEasel(a, () => void this.openArtwork(a, c)) : void this.openArtwork(a)),
      fresh: (a) => this.clearEasel(a, () => this.freshCanvas(a)),
      exportPng: (a, tints, name) => void this.exportVersion(a, tints, name),
      rename: (c, name) => {
        c.name = name;
        this.save.save();
      },
      remove: (c) => this.removeVersion(c),
      frames: () => {
        this.newFrame = false;
        openFramesPanel(this.ui, this.goals(), this.save.data.frame, this.moodsFound(), (id) => {
          this.save.data.frame = id;
          this.applyFrame();
          this.save.save(true);
        });
      },
    });
    this.versions = new VersionsScreen(this.ui, {
      back: () => this.go('menu'),
      open: (a) => {
        this.go('museum');
        this.museum.focus(a);
      },
      play: () => this.continuePainting(),
    });
    this.toasts = new Toasts(this.ui);

    // Every UI button press unlocks audio (autoplay policy) and clicks softly.
    this.ui.addEventListener('click', (e) => {
      this.audio.unlock();
      if ((e.target as HTMLElement).closest('button')) this.audio.uiClick();
    });
    window.addEventListener('pointerdown', () => this.audio.unlock(), { passive: true });
    // iOS only accepts touchend/click as the gesture that may resume an interrupted AudioContext.
    window.addEventListener('touchend', () => this.audio.unlock(), { passive: true });
    window.addEventListener('click', () => this.audio.unlock(), { passive: true });
    window.addEventListener('keydown', () => this.audio.unlock());
    document.addEventListener('visibilitychange', () => {
      this.audio.setMute('hidden', document.hidden);
      if (!document.hidden) return;
      // The gesture under way ends (and is recorded) before the save is written.
      this.paint?.interrupt();
      this.save.save(true);
    });
    const relayout = () => requestAnimationFrame(() => this.screen === 'paint' && this.paint?.layout());
    window.addEventListener('resize', relayout);
    window.addEventListener('orientationchange', () => setTimeout(relayout, 250));
    // Browser / CrazyGames bars change the visible height: follow the real viewport.
    watchViewport(relayout);
    window.addEventListener('pagehide', () => {
      this.paint?.interrupt();
      this.save.save(true);
    });
    this.darkQuery.addEventListener?.('change', () => this.save.data.settings.appearance === 'auto' && this.applyLook());
    this.cg.onMuteChange = (m) => this.audio.setMute('platform', m);
    // A popup over the workspace (painting info, finale…) is a break in play.
    // After the click is handled: a button that closes a popup and leaves the table is one change, not two.
    Modal.onCountChange = () => queueMicrotask(() => this.syncGameplay());
    this.cg.adHooks = {
      onStart: () => {
        this.audio.setMute('ad', true);
        this.paint?.show(false);
      },
      onEnd: () => {
        this.audio.setMute('ad', false);
        this.paint?.show(this.screen === 'paint');
      },
    };
    this.applySettings();
    this.applyLook();
    this.go('menu');
  }

  /** Called once the page is ready: initialise the SDK in the background. */
  async initPlatform(): Promise<void> {
    const q = new URLSearchParams(location.search);
    // A first visit starts at the table: everything it needs comes while the platform answers.
    const fresh = () => !q.has('menu') && !q.has('paint') && !this.save.data.creations.length
      && Object.values(this.save.data.restoration).every((p) => !Object.keys(p.groups).length && !Object.keys(p.tints ?? {}).length);
    if (fresh()) {
      void this.loadPaint().catch(() => undefined);
      void loadArtwork(ARTWORKS[0]).catch(() => undefined);
    }
    await this.cg.init();
    if (this.cg.active) {
      this.save.reloadFromCloud();
      this.applySettings();
      this.applyLook();
    }
    this.importTrial();
    if (this.screen === 'menu') this.refreshMenu();
    const id = q.get('paint');
    if (id !== null) void this.openArtwork(artworkById(id) ?? ARTWORKS[0]);
    else if (fresh()) await this.openArtwork(ARTWORKS[0]);
    // The painting table is fetched while the player looks at the menu.
    else setTimeout(() => void this.loadPaint().catch(() => undefined), 1200);
  }

  /** The loading screen is gone: play may be reported. */
  ready(): void {
    this.booted = true;
    this.syncGameplay();
  }

  /** Canvases from the first trial of the paint studio join the save (and so the cloud). */
  private importTrial(): void {
    try {
      const raw = localStorage.getItem(TRIAL_KEY);
      if (!raw) return;
      for (const [id, tints] of Object.entries(JSON.parse(raw) as Record<string, Record<string, string>>)) {
        const a = artworkById(id);
        if (!a || !tints || typeof tints !== 'object' || this.save.data.restoration[id]?.tints) continue;
        const ok = Object.fromEntries(Object.entries(tints).filter(([g, c]) => /^\d+$/.test(g) && +g < a.groups.length && /^#[0-9a-f]{6}$/i.test(c)));
        if (Object.keys(ok).length) recordCanvas(a, this.progressFor(a), ok);
      }
      this.save.save(true);
      localStorage.removeItem(TRIAL_KEY);
    } catch {
      /* unreadable or blocked: nothing to import */
    }
  }

  // ------------------------------------------------------------ navigation
  /** Report gameplay to the platform only while the player is actually painting. */
  private syncGameplay(): void {
    this.cg.setGameplay(this.screen === 'paint' && Modal.openCount === 0 && !this.navBusy && this.booted);
  }

  go(screen: Screen): void {
    if (screen !== 'paint') this.session++; // cancels a painting still loading
    if (this.screen === 'paint' && screen !== 'paint') {
      this.paint?.show(false);
      this.paint?.close();
      pinArtwork(null);
    }
    this.screen = screen;
    if (screen === 'paint') this.paint?.show(true);
    this.menu.show(screen === 'menu');
    this.museum.newFrame(this.newFrame);
    if (screen === 'museum') this.museum.open(this.save.data.restoration, this.save.data.creations, this.art?.id);
    else this.museum.close();
    if (screen === 'versions') this.versions.open(this.save.data.restoration, this.save.data.creations);
    else this.versions.close();
    if (screen === 'menu') this.refreshMenu();
    document.body.dataset.screen = screen;
    this.syncGameplay();
    this.save.save();
  }

  private refreshMenu(): void {
    const all = this.save.data.restoration;
    const next = nextArtwork(ARTWORKS, all, this.save.data.lastArt);
    const today = this.today(), dayArt = artworkById(today.art)!;
    this.menu.update({
      daily: { art: dayArt, tints: canvasTints(dayArt, all[dayArt.id]), status: artStatus(dayArt, ARTWORKS, all), done: isComplete(dayArt, all[dayArt.id]) },
      next,
      nextStatus: next ? artStatus(next, ARTWORKS, all) : 'available',
      nextPercent: next ? restoredPercent(next, all[next.id]) : 0,
      nextTints: next ? canvasTints(next, all[next.id]) : {},
      painted: completedCount(ARTWORKS, all),
      total: ARTWORKS.length,
      versions: this.save.data.creations.length,
    });
    if (next) prefetchArtwork(next);
  }

  private continuePainting(): void {
    const next = nextArtwork(ARTWORKS, this.save.data.restoration, this.save.data.lastArt);
    if (next) void this.openArtwork(next);
    else this.go('museum');
  }

  // ------------------------------------------------------------ painting
  progressFor(a: ArtworkDef): ArtProgress {
    return (this.save.data.restoration[a.id] ??= { groups: {}, jars: {}, current: 0, started: new Date().toISOString() });
  }

  private loadPaint(): Promise<PaintStudio> {
    this.paintLoading ??= import('./paint/PaintStudio').then(async ({ PaintStudio, loadPictures }) => {
      await loadPictures();
      this.paint = new PaintStudio(this.ui, this.canvas, {
        audio: this.audio,
        toast: (t, c, ms) => void this.toasts.show(t, c, ms),
        back: () => this.go(this.from === 'museum' ? 'museum' : 'menu'),
        info: (a) => this.showInfo(a),
        settings: () => this.openSettings(),
        changed: (a, tints) => this.canvasChanged(a, tints),
        versionName: (a) => this.versionOf(a)?.name ?? null,
        save: (a, tints, asNew) => this.saveVersion(a, tints, asNew),
        next: () => void this.afterPainting('next'),
        museum: () => void this.afterPainting('museum'),
        marks: (on) => {
          this.save.data.settings.marks = on;
          this.save.save();
        },
        guided: () => {
          this.save.data.stats.tutorialSeen = true;
          this.save.save();
        },
        finished: (a, tints) => this.finished(a, tints),
      });
      this.toasts.root.parentElement?.append(this.toasts.root); // toasts stay on top
      this.applySettings();
      return this.paint;
    });
    this.paintLoading.catch(() => (this.paintLoading = null));
    return this.paintLoading;
  }

  /**
   * Put a painting on the easel: with the player's work in progress, or with one
   * of its saved versions.
   */
  async openArtwork(a: ArtworkDef, version?: Creation): Promise<void> {
    const sid = ++this.session;
    const hide = this.booted ? this.toasts.show(`Opening ${a.title}…`, undefined, 6000) : () => undefined;
    let assets: ArtworkAssets, paint: PaintStudio;
    try {
      [assets, paint] = await Promise.all([loadArtwork(a), this.loadPaint()]);
    } catch {
      hide();
      if (sid === this.session) this.toasts.show('This painting could not be loaded. Check your connection and try again.', undefined, 3600);
      return;
    }
    hide();
    // Superseded by another painting, or the player went elsewhere meanwhile.
    if (sid !== this.session) return;
    if (this.screen !== 'paint') this.from = this.screen;
    const p = this.progressFor(a);
    if (version) {
      // Regions a version does not list keep the original colour.
      recordCanvas(a, p, fullTints(a, version.tints));
      p.version = version.id;
    }
    this.art = a;
    this.save.data.lastArt = a.id;
    pinArtwork(a.id);
    const tints = canvasTints(a, p);
    const first = restoredGroups(a, p) === 0;
    this.go('paint');
    paint.open(a, assets, {
      pigments: tubesFor(a, ARTWORKS, this.save.data.restoration, Math.min(innerWidth, innerHeight) < 480 ? MAX_TUBES_SMALL : MAX_TUBES),
      tints,
      mixes: [...Object.values(p.jars), ...(p.reserve ? [p.reserve] : [])],
      tutorial: !this.save.data.stats.tutorialSeen && Object.keys(tints).length === 0,
      idea: completedCount(ARTWORKS, this.save.data.restoration) > 0 && !canvasFull(a, tints) ? this.ideaFor(a) : undefined,
    });
    if (a.newPigment !== undefined && first) {
      const pg = PIGMENTS[a.newPigment];
      setTimeout(() => sid === this.session && this.toasts.show(`New pigment: ${pg.name}. ${pg.note}`, rgbToHex(mixCached(PIGMENTS.map((x) => (x.id === pg.id ? 1 : 0))).rgb), 4200), 900);
    }
    const next = ARTWORKS[a.order + 1];
    if (next) setTimeout(() => prefetchArtwork(next), 4000);
  }

  /**
   * Another canvas is about to take the easel. A finished one is kept as a version
   * first; an unfinished one is only replaced if the player says so.
   */
  private clearEasel(a: ArtworkDef, then: () => void): void {
    const tints = this.save.data.restoration[a.id]?.tints;
    if (!tints || !Object.keys(tints).length) return then();
    if (canvasFull(a, tints)) {
      if (this.save.data.creations.some((c) => c.art === a.id && sameColours(a, c.tints, tints))) return then();
      if (this.saveVersion(a, tints, true)) then();
      return;
    }
    confirmDialog(this.ui, 'Replace the canvas on your easel?', 'It is not finished yet, and its colours will be cleared. Saved versions are not affected.', 'Replace', then);
  }

  /** Start a painting again on a bare canvas. Versions already saved are not touched. */
  private freshCanvas(a: ArtworkDef): void {
    const p = this.progressFor(a);
    p.tints = {};
    delete p.version;
    void this.openArtwork(a);
  }

  /** The canvas changed: any colour counts, and the last region completes the work. */
  private canvasChanged(a: ArtworkDef, tints: Record<string, string>): void {
    const p = this.progressFor(a);
    const before = restoredGroups(a, p);
    const first = recordCanvas(a, p, tints);
    this.save.data.stats.colorsRestored += Math.max(0, restoredGroups(a, p) - before);
    if (first) {
      this.save.data.stats.paintingsCompleted++;
      this.save.data.stats.tutorialSeen = true;
      this.justFinished.add(a.id);
      this.paintingsSinceAd++;
      this.cg.happytime();
    }
    this.save.save(first);
  }

  // ------------------------------------------------------------ days, moods, frames
  /** Today's painting. The record is renewed when the day changes. */
  private today(): Daily {
    const d = this.save.data;
    const now = dailyFor(d.daily, dayKey(), ARTWORKS, d.restoration, this.art && this.screen === 'paint' ? [this.art.id] : []);
    if (now !== d.daily) {
      d.daily = now;
      this.save.save();
    }
    return now;
  }

  private moodsFound(): string[] {
    return [...new Set(this.save.data.moods.map((m) => m.split(':')[1]))];
  }

  private goals(): FrameGoal {
    return { days: this.save.data.days.length, paintings: completedCount(ARTWORKS, this.save.data.restoration), moods: this.moodsFound().length };
  }

  /** An optional idea for a work: the day's own for the painting of the day, else a mood not found yet. */
  private ideaFor(a: ArtworkDef): string {
    const t = this.today();
    if (t.art === a.id) {
      const m = dailyMood(t.day);
      return `Idea of the day, if you like: ${m.name}, ${m.idea}`;
    }
    const m = moodIdea(a.order, this.moodsFound());
    return `An idea, if you like: ${m.name}, ${m.idea}`;
  }

  /** A finished canvas: record the day and its moods, and say what comes next. */
  private finished(a: ArtworkDef, tints: Record<string, string>): FinishInfo {
    const d = this.save.data, day = dayKey(), today = this.today();
    // The first painting of the whole game counts as finished now, so compare with the moment before it.
    const before = this.goals(), found = this.moodsFound();
    const first = this.justFinished.delete(a.id);
    if (first) before.paintings--;
    if (!d.days.includes(day)) d.days.push(day);
    const moods = moodsOf(a, tints);
    for (const m of moods) if (!d.moods.includes(`${a.id}:${m.id}`)) d.moods.push(`${a.id}:${m.id}`);
    this.save.save(true);
    const now = this.goals();
    const lines: FinishInfo['lines'] = [];
    for (const f of openFrames(now)) if (!frameOpen(f, before)) {
      this.newFrame = true;
      lines.push({ icon: ICONS.frame, text: `New frame for your museum: ${f.name}`, good: true });
    }
    const paints = unlockedPigments(ARTWORKS, d.restoration);
    if (first && paints.length > unlockedCount(now.paintings)) lines.push({ icon: ICONS.palette, text: `New paint in your box: ${PIGMENTS[paints[paints.length - 1]].name}`, good: true });
    if (today.art === a.id) lines.push({ icon: ICONS.check, text: "Today's painting: done", good: true });
    const goal = nextFrame(now);
    if (goal) lines.push({ icon: ICONS.frame, text: `${frameLeft(goal, now)} for the ${goal.name} frame` });
    const tomorrow = artworkById(today.next);
    if (tomorrow) lines.push({ icon: ICONS.calendar, text: `Tomorrow: ${tomorrow.title}, ${tomorrow.artist}` });
    const next = this.upNext();
    return {
      moods: moods.map((m) => ({ name: m.name, color: m.color, fresh: !found.includes(m.id) })),
      // The two or three most telling lines; tomorrow's painting always closes.
      lines: lines.length > 3 ? [...lines.slice(0, 2), lines[lines.length - 1]] : lines,
      next: next ? { title: next.title, thumb: artThumb(next, artStatus(next, ARTWORKS, d.restoration), canvasTints(next, d.restoration[next.id])) } : null,
    };
  }

  // ------------------------------------------------------------ versions
  private versionOf(a: ArtworkDef): Creation | null {
    const id = this.save.data.restoration[a.id]?.version;
    return this.save.data.creations.find((c) => c.id === id && c.art === a.id) ?? null;
  }

  private saveVersion(a: ArtworkDef, tints: Record<string, string>, asNew: boolean): boolean {
    const p = this.progressFor(a);
    const cur = asNew ? null : this.versionOf(a);
    const date = new Date().toISOString();
    if (cur) {
      cur.tints = { ...tints };
      cur.date = date;
    } else {
      const all = this.save.data.creations;
      if (all.length >= MAX_CREATIONS) {
        this.toasts.show(`Your museum holds ${MAX_CREATIONS} versions. Remove one to make room.`, undefined, 3600);
        return false;
      }
      const names = new Set(all.filter((c) => c.art === a.id).map((c) => c.name));
      let name = 'My version';
      for (let n = 2; names.has(name); n++) name = `My version ${n}`;
      const c: Creation = { id: `c-${Date.now().toString(36)}`, art: a.id, name, tints: { ...tints }, date };
      all.push(c);
      p.version = c.id;
    }
    this.save.save(true);
    this.toasts.show('Saved to your museum');
    return true;
  }

  private removeVersion(c: Creation): void {
    this.save.data.creations = this.save.data.creations.filter((x) => x !== c);
    const p = this.save.data.restoration[c.art];
    if (p?.version === c.id) delete p.version;
    this.save.save(true);
    this.museum.setData(this.save.data.restoration, this.save.data.creations);
  }

  private async exportVersion(a: ArtworkDef, tints: Record<string, string>, name: string): Promise<void> {
    try {
      const assets = await loadArtwork(a);
      const slug = name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'my-version';
      download(await toPng(renderVersion(a, assets, tints)), `${a.id}-${slug}.png`);
      this.toasts.show('PNG exported');
    } catch {
      this.toasts.show('Export did not work. Check your connection and try again.');
    }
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
        this.cg.setGameplay(false);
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
    else this.nextPainting();
  }

  /** The next unfinished work the player may open, looking on from the current one first. */
  private upNext(): ArtworkDef | null {
    const all = this.save.data.restoration;
    const open = (a: ArtworkDef) => ['available', 'in-progress'].includes(artStatus(a, ARTWORKS, all));
    const from = this.art?.order ?? -1;
    return ARTWORKS.find((a) => a.order > from && open(a)) ?? ARTWORKS.find(open) ?? null;
  }

  private nextPainting(): void {
    const next = this.upNext();
    if (next) void this.openArtwork(next);
    else {
      this.go('museum');
      this.toasts.show('Every painting in the museum is finished. Make new versions of any of them!', undefined, 4200);
    }
  }

  private showInfo(a: ArtworkDef): void {
    const m = new Modal(this.ui, a.title, 'art-detail');
    m.card.append(h('div', { class: 'detail-sub' }, `${a.artist} · ${a.year}`), h('div', { class: 'scrollable' }, infoCard(a)));
    m.onClose = () => setTimeout(() => m.destroy(), 300);
    m.open();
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
      replay: this.screen === 'paint' && this.paint ? () => this.paint!.replay() : undefined,
      resetProgress: () => {
        this.save.reset();
        this.applySettings();
        this.applyLook();
        this.art = null;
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
    if (!this.paint) return;
    const mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
    this.paint.quality = s.quality === 'auto' ? (mobile ? 'medium' : 'high') : s.quality;
    this.paint.adaptive = s.quality === 'auto';
    this.paint.reducedMotion = s.reducedMotion;
    this.paint.showSimilarity = s.showNumbers;
    this.paint.hints = s.colorHints;
    this.paint.marks = s.marks;
    this.paint.settingsChanged();
  }

  /** Every framed picture hangs in the chosen frame. */
  private applyFrame(): void {
    document.documentElement.style.setProperty('--kit-frame', `url("${frameUrl(this.save.data.frame)}")`);
  }

  private applyLook(): void {
    this.applyFrame();
    const a = this.save.data.settings.appearance;
    const dark = a === 'dark' || (a === 'auto' && this.darkQuery.matches);
    const pal = dark ? ATELIER.dark : ATELIER.light;
    document.body.classList.toggle('dark', dark);
    const root = document.documentElement.style;
    const vars: [string, string][] = [['--wall', pal.wall], ['--wall-low', pal.wallLow], ['--surface', pal.surface], ['--surface-2', pal.surface2], ['--ink', pal.ink], ['--ink-soft', pal.inkSoft], ['--line', pal.line], ['--accent', pal.accent], ['--accent-ink', pal.accentInk]];
    for (const [k, v] of vars) root.setProperty(k, v);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', pal.wall);
    this.audio.setMusicTheme('calm');
  }
}
