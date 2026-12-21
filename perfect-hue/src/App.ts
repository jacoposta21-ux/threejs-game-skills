import * as THREE from 'three';
import { SceneManager, type Quality } from './rendering/SceneManager';
import { GameController, type Mode, type LevelResult } from './core/GameController';
import { InputManager } from './core/InputManager';
import { AudioManager } from './services/AudioManager';
import { SaveManager, type Settings } from './services/SaveManager';
import { CrazyGamesService } from './services/CrazyGamesService';
import { Progression } from './services/Progression';
import { themeById, GLASS_ITEMS, POUR_ITEMS, SHAPE_ITEMS, type CosmeticSlot } from './services/Cosmetics';
import { ColorCollection } from './colors/ColorCollection';
import { mixCached } from './colors/PigmentMixer';
import { rgbToHex } from './colors/ColorMath';
import { getCampaignLevel, chapterFor, CAMPAIGN_LENGTH } from './levels/Campaign';
import { endlessLevel, dailyLevel, todayKey } from './levels/ProceduralModes';
import type { LevelDef } from './levels/LevelTypes';
import { GameplayUI } from './ui/GameplayUI';
import { MainMenu } from './ui/MainMenu';
import { LevelSelect } from './ui/LevelSelect';
import { ModesScreen } from './ui/ModesScreen';
import { CollectionScreen } from './ui/CollectionScreen';
import { CustomizeScreen } from './ui/CustomizeScreen';
import { CreativeLab } from './ui/CreativeLab';
import { Toasts } from './ui/Toasts';
import { Modal } from './ui/Modal';
import { openSettings } from './ui/Settings';
import { showVictory } from './ui/VictoryScreen';
import { h, svg, ICONS } from './ui/dom';
import { fractions, compTotal, type Composition } from './core/Liquid';
import { nameColor, categorize } from './colors/ColorNaming';

type Screen = 'menu' | 'levels' | 'game' | 'modes' | 'collection' | 'customize';

/** Application shell: owns services, screens and the flow between them. */
export class App {
  readonly cg = new CrazyGamesService();
  readonly save: SaveManager;
  readonly audio = new AudioManager();
  readonly scene: SceneManager;
  readonly ctrl: GameController;
  readonly progress: Progression;
  readonly collection: ColorCollection;
  private input: InputManager;
  private ui = document.getElementById('ui')!;
  private hud: GameplayUI;
  private menu: MainMenu;
  private levels: LevelSelect;
  private modes: ModesScreen;
  private coll: CollectionScreen;
  private custom: CustomizeScreen;
  private lab: CreativeLab;
  private toasts: Toasts;
  private screen: Screen = 'menu';
  private campaignIndex = 1;
  private levelsSinceAd = 0;
  private pendingDiscoveries = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.save = new SaveManager(this.cg);
    this.progress = new Progression(this.save);
    this.collection = new ColorCollection(this.save.data.collection);
    this.scene = new SceneManager(canvas);
    this.ctrl = new GameController(this.scene, this.audio, {
      onStateChanged: () => {
        this.hud.refresh();
        if (this.ctrl.mode === 'lab') this.lab.refresh();
      },
      onTargetMatched: (i) => this.hud.pulseTarget(i),
      onLevelComplete: (r) => this.levelComplete(r),
      onPoured: (comp, dest) => this.onPoured(comp, dest),
      onHint: (text, kind) => {
        this.hud.showTip(text, kind === 'move' ? 3500 : 5000);
      },
      onInvalid: (reason) => this.hud.showTip(reason, 1600),
      onSelection: (i) => {
        if (i !== null && this.ctrl.mode === 'lab') this.lab.setFocus(i);
      },
      onBack: () => this.toMenu(),
      onExtraRequested: () => this.requestExtra(),
      onFirstPour: () => {
        if (this.ctrl.level.tip) setTimeout(() => this.hud.hideTip(), 1800);
      },
    });
    this.input = new InputManager(canvas, this.scene);
    this.input.target = this.ctrl;

    this.hud = new GameplayUI(this.ui, this.ctrl, this.scene, {
      menu: () => this.toMenu(),
      restart: () => {
        this.audio.uiClick();
        this.ctrl.restart();
        this.afterLevelBuilt();
      },
      settings: () => this.openSettings(),
      undo: () => this.ctrl.undoMove(),
      hint: () => this.requestHint(),
      extra: () => this.requestExtra(),
    });
    this.hud.settings = this.save.data.settings;
    this.lab = new CreativeLab(this.ui, this.ctrl, { save: (i, name) => this.labSave(i, name), palette: () => this.labPalette() });
    this.hud.bottomExtra = this.lab.root;
    this.menu = new MainMenu(this.ui, {
      play: () => this.playCampaign(Math.min(CAMPAIGN_LENGTH, this.save.data.campaign.unlocked)),
      levels: () => this.go('levels'),
      endless: () => this.go('modes', 'endless'),
      daily: () => this.go('modes', 'daily'),
      lab: () => this.startLab(),
      collection: () => this.go('collection'),
      customize: () => this.go('customize'),
      settings: () => this.openSettings(),
    });
    this.levels = new LevelSelect(this.ui, (i) => this.playCampaign(i), () => this.go('menu'));
    this.modes = new ModesScreen(this.ui, { playDaily: () => this.playDaily(), playEndless: (fresh) => this.playEndless(fresh), back: () => this.go('menu') });
    this.coll = new CollectionScreen(this.ui, () => this.go('menu'), () => this.save.save());
    this.custom = new CustomizeScreen(this.ui, () => this.go('menu'), (slot, id) => this.selectCosmetic(slot, id));
    this.toasts = new Toasts(this.ui);

    // Every UI button press unlocks audio (autoplay policy) and clicks softly.
    this.ui.addEventListener('click', (e) => {
      this.audio.unlock();
      if ((e.target as HTMLElement).closest('button')) this.audio.uiClick();
    });
    window.addEventListener('pointerdown', () => this.audio.unlock(), { once: false, passive: true });
    window.addEventListener('keydown', () => this.audio.unlock());
    document.addEventListener('visibilitychange', () => {
      this.audio.setMute('hidden', document.hidden);
      if (document.hidden) this.save.save(true);
    });
    window.addEventListener('resize', () => requestAnimationFrame(() => (this.screen === 'game' ? this.hud.applyInsets() : this.screen === 'menu' && this.fitMenuScene())));
    window.addEventListener('pagehide', () => this.save.save(true));
    this.cg.onMuteChange = (m) => this.audio.setMute('platform', m);
    this.cg.adHooks = {
      onStart: () => {
        this.audio.setMute('ad', true);
        this.scene.paused = true;
        this.input.enabled = false;
      },
      onEnd: () => {
        this.audio.setMute('ad', false);
        this.scene.paused = false;
        this.input.enabled = true;
      },
    };

    const tick = () => {
      requestAnimationFrame(tick);
      if (this.screen === 'game') this.hud.updatePositions();
    };
    tick();

    this.applySettings();
    this.applyCosmetics();
    this.go('menu');
    this.showMenuScene();
  }

  /** Called once the page is ready: initialise the SDK in the background. */
  async initPlatform(): Promise<void> {
    await this.cg.init();
    if (this.cg.active) {
      this.save.reloadFromCloud();
      this.collection.all.splice(0, this.collection.all.length, ...this.save.data.collection);
      this.save.data.collection = this.collection.all;
      this.applySettings();
      this.applyCosmetics();
      this.refreshMenu();
    }
  }

  // ------------------------------------------------------------ navigation
  private go(screen: Screen, arg?: string): void {
    if (screen !== 'game') {
      this.cg.gameplayStop();
      if (this.screen === 'game') this.ctrl.stop();
    }
    this.screen = screen;
    this.menu.show(screen === 'menu');
    this.hud.show(screen === 'game');
    this.lab.show(screen === 'game' && this.ctrl.mode === 'lab');
    this.levels.close();
    this.modes.close();
    this.coll.close();
    this.custom.close();
    if (screen === 'menu') {
      this.refreshMenu();
      this.showMenuScene();
    } else if (screen === 'levels') this.levels.open(this.save.data.campaign.unlocked, this.save.data.campaign.levels);
    else if (screen === 'modes') arg === 'daily' ? this.modes.openDaily(this.save.data) : this.modes.openEndless(this.save.data);
    else if (screen === 'collection') this.coll.open(this.collection.all);
    else if (screen === 'customize') this.custom.open(this.progress.stars, { ...this.save.data.cosmetics.selected });
    document.body.dataset.screen = screen;
  }

  private toMenu(): void {
    this.save.save();
    this.go('menu');
  }

  private refreshMenu(): void {
    this.menu.update(this.save.data.campaign.unlocked, this.progress.stars, this.collection.all.length, !!this.save.data.daily.results[todayKey()]);
  }

  /** Decorative tubes behind the main menu so the first screen already shows the product. */
  private showMenuScene(): void {
    const demo = getCampaignLevel(Math.min(CAMPAIGN_LENGTH, Math.max(12, this.save.data.campaign.unlocked)));
    this.ctrl.start(demo, 'campaign');
    // Pour part of the recorded solution so the shelf shows mixed colours.
    const steps = Math.min(demo.solution.length, Math.ceil(demo.solution.length * 0.6));
    for (let k = 0; k < steps; k++) this.ctrl.state.pour(demo.solution[k].from, demo.solution[k].to);
    this.ctrl.syncVisuals();
    this.ctrl.active = false;
    this.fitMenuScene();
  }

  /** Put the decorative shelf in the space the menu leaves free. */
  private fitMenuScene(): void {
    const r = this.menu.root.querySelector('.menu-main')!.getBoundingClientRect();
    const W = window.innerWidth, H = window.innerHeight;
    const landscape = W / H > 1.2;
    if (landscape) this.scene.setInsets({ top: H * 0.18, bottom: H * 0.12, left: r.right + W * 0.04, right: W * 0.05 });
    else this.scene.setInsets({ top: Math.min(H * 0.8, r.bottom + 12), bottom: 12, left: 16, right: 16 });
  }

  // ------------------------------------------------------------ starting levels
  private startLevel(level: LevelDef, mode: Mode, title: string, chapter: string): void {
    this.go('game');
    this.ctrl.start(level, mode);
    this.lab.show(mode === 'lab');
    document.body.dataset.mode = mode;
    this.hud.setup(title, chapter, mode === 'lab');
    this.afterLevelBuilt();
    if (level.tip) this.hud.showTip(level.tip, 7000);
    else this.hud.hideTip();
    this.cg.gameplayStart();
  }

  private afterLevelBuilt(): void {
    this.updateAssistButtons();
    requestAnimationFrame(() => this.hud.applyInsets());
  }

  playCampaign(i: number): void {
    this.campaignIndex = Math.max(1, Math.min(CAMPAIGN_LENGTH, i));
    const lvl = getCampaignLevel(this.campaignIndex);
    const ch = chapterFor(this.campaignIndex);
    this.startLevel(lvl, 'campaign', `Level ${this.campaignIndex}`, `${ch.id}. ${ch.name}`);
  }

  private playDaily(): void {
    const key = todayKey();
    this.startLevel(dailyLevel(key), 'daily', 'Daily Challenge', key);
  }

  private playEndless(fresh: boolean): void {
    if (fresh) this.progress.newEndlessRun();
    const e = this.save.data.endless;
    const lvl = endlessLevel(e.runSeed, e.step, this.save.data.campaign.unlocked);
    this.startLevel(lvl, 'endless', `Endless #${e.step + 1}`, `Run streak ${e.streak}`);
  }

  private startLab(): void {
    this.startLevel(GameController.labLevel(), 'lab', 'Creative Lab', 'Mix freely · no goals');
    this.lab.setFocus(5);
    this.toasts.show('Pigments never run out here. Mix freely!', undefined, 3200);
  }

  // ------------------------------------------------------------ gameplay events
  private onPoured(comp: Composition, dest: number): void {
    this.save.data.stats.pours++;
    if (this.ctrl.mode === 'lab') this.lab.setFocus(dest);
    const source = this.ctrl.mode;
    const entry = this.collection.discover(comp, source);
    if (entry) {
      this.pendingDiscoveries++;
      // Announce after the pour lands so it doesn't distract mid-stream.
      setTimeout(() => {
        this.toasts.show(`New colour: ${entry.name}`, entry.hex);
        this.audio.discovery();
      }, 500);
      this.save.save();
    }
  }

  private levelComplete(r: LevelResult): void {
    const mode = this.ctrl.mode;
    const starsBefore = this.progress.stars;
    let best = r.stars;
    let hasNext = true;
    let nextLabel = 'Next level';
    let hintEarned = false;
    if (mode === 'campaign') {
      const rec = this.progress.recordCampaign(this.campaignIndex, r.stars, r.accuracy);
      hintEarned = rec.first;
      best = this.save.data.campaign.levels[this.campaignIndex].stars;
      hasNext = this.campaignIndex < CAMPAIGN_LENGTH;
    } else if (mode === 'daily') {
      this.progress.recordDaily(r.stars, r.accuracy, r.moves);
      best = this.save.data.daily.results[todayKey()].stars;
      hasNext = false;
    } else if (mode === 'endless') {
      this.progress.recordEndless();
      nextLabel = 'Next puzzle';
    }
    const unlocks = this.progress.newlyUnlocked(starsBefore, this.progress.stars);
    this.cg.gameplayStop();
    if (r.stars === 3) this.cg.happytime();
    this.levelsSinceAd++;
    // Celebrate: matched tubes already glow; confetti from the target row.
    const kind = this.save.data.cosmetics.selected.particles;
    const colors = this.ctrl.level.targets.map((t) => new THREE.Color(t.hex));
    colors.push(new THREE.Color('#ffd36e'), new THREE.Color('#ffffff'));
    const center = new THREE.Vector3();
    this.ctrl.state.tubes.forEach((t, i) => t.role === 'target' && center.add(this.scene.worldTop(i)));
    center.divideScalar(Math.max(1, this.ctrl.level.targets.length));
    this.scene.particles.burst(kind, center, colors, 130);
    this.audio.levelComplete(r.stars);
    const info = {
      title: this.ctrl.level.title,
      stars: r.stars,
      accuracy: r.accuracy,
      moves: r.moves,
      bestStars: best,
      targets: this.ctrl.targets().map((s) => ({ hex: this.ctrl.level.targets[s.index].hex, mixHex: rgbToHex(mixCached(this.ctrl.state.tubes[s.tube].comp).rgb) })),
      nextLabel,
      hasNext,
      newUnlock: unlocks.length ? unlocks.slice(0, 2).join(', ') + (unlocks.length > 2 ? '…' : '') : undefined,
      hintEarned,
    };
    setTimeout(() => {
      showVictory(this.ui, info, {
        next: () => this.next(),
        replay: () => {
          this.ctrl.restart();
          this.afterLevelBuilt();
          this.cg.gameplayStart();
        },
        menu: () => this.toMenu(),
      }, (i) => this.audio.star(i));
    }, this.save.data.settings.reducedMotion ? 150 : 650);
  }

  /** Continue to the next puzzle; a midgame ad may play at this natural break (never mid-pour). */
  private async next(): Promise<void> {
    if (this.cg.active && this.levelsSinceAd >= 2 && this.campaignIndex > 3) {
      this.levelsSinceAd = 0;
      await this.cg.midgame();
    }
    if (this.ctrl.mode === 'campaign') this.playCampaign(this.campaignIndex + 1);
    else if (this.ctrl.mode === 'endless') this.playEndless(false);
    else this.go('menu');
  }

  // ------------------------------------------------------------ assists
  private updateAssistButtons(): void {
    this.hud.setHints(this.save.data.hints, this.cg.adsAvailable);
    const canExtra = this.ctrl.extraTubes < 1 && this.ctrl.mode !== 'lab';
    this.hud.setExtra(canExtra, canExtra ? (this.save.data.hints > 0 ? '1💡' : this.cg.adsAvailable ? 'AD' : '1💡') : '✓', this.save.data.hints <= 0 && this.cg.adsAvailable);
  }

  private async requestHint(): Promise<void> {
    if (this.ctrl.busy || this.ctrl.complete) return;
    if (this.save.data.hints <= 0) {
      this.offerReward('Out of hints', 'Finish levels to earn more hints, or watch a short ad for 3 hints now.', () => {
        this.progress.addHints(3);
        this.save.save();
        this.updateAssistButtons();
      });
      return;
    }
    if (this.ctrl.hint()) {
      // Only charge when a concrete pour was suggested.
      if (this.ctrl.hintMove) this.progress.useHint();
      this.updateAssistButtons();
    }
  }

  private requestExtra(): void {
    if (this.ctrl.extraTubes >= 1 || this.ctrl.mode === 'lab' || this.ctrl.complete) return;
    if (this.save.data.hints > 0) {
      if (this.ctrl.addExtraTube()) {
        this.progress.useHint();
        this.hud.showTip('Extra mixing tube added (used 1 hint).', 2500);
        this.updateAssistButtons();
        requestAnimationFrame(() => this.hud.applyInsets());
      }
      return;
    }
    this.offerReward('Extra mixing tube', 'Use a hint token (earned by finishing levels) or watch a short ad.', () => {
      this.ctrl.addExtraTube();
      this.updateAssistButtons();
      requestAnimationFrame(() => this.hud.applyInsets());
    });
  }

  /** Rewarded-ad offer with a non-ad alternative message. Never shown mid-pour. */
  private offerReward(title: string, text: string, grant: () => void): void {
    const m = new Modal(this.ui, title);
    const can = this.cg.adsAvailable;
    m.card.append(
      h('p', { style: 'margin:0;text-align:center;color:var(--ink-soft);font-weight:700' }, can ? text : 'Finish levels to earn more hints. Each new level cleared gives +1.'),
      h('div', { class: 'modal-actions' },
        h('button', { class: 'btn', onClick: () => m.close() }, 'Not now'),
        can ? h('button', { class: 'btn gold', onClick: async () => {
          m.close();
          this.cg.gameplayStop();
          const ok = await this.cg.rewarded();
          if (this.screen === 'game') this.cg.gameplayStart();
          if (ok) {
            grant();
            this.toasts.show('Reward received!');
          } else this.toasts.show('No ad available right now.');
        } }, svg(ICONS.ad), 'Watch ad') : null,
      ),
    );
    m.onClose = () => setTimeout(() => m.destroy(), 300);
    m.open();
  }

  // ------------------------------------------------------------ lab
  private labSave(i: number, name: string): void {
    const comp = this.ctrl.state.tubes[i].comp;
    if (compTotal(comp) <= 0) return;
    const mix = mixCached(comp);
    const f = fractions(comp);
    const now = new Date();
    this.collection.all.push({
      id: `lab-${now.getTime().toString(36)}`,
      hex: rgbToHex(mix.rgb),
      name: nameColor(mix.lab),
      customName: name || undefined,
      category: categorize(mix.lab, f.filter((x) => x > 0.001).length, false),
      recipe: f.map((x) => Math.round(x * 1000) / 1000),
      date: now.toISOString(),
      lab: [mix.lab[0], mix.lab[1], mix.lab[2]],
      favorite: true,
      source: 'lab',
    });
    this.save.save();
    this.toasts.show(`Saved ${name || nameColor(mix.lab)}`, rgbToHex(mix.rgb));
    this.audio.discovery();
  }

  private labPalette(): void {
    const m = new Modal(this.ui, 'My palette');
    const saved = this.collection.all.filter((e) => e.source === 'lab');
    const grid = h('div', { class: 'bottle-grid scrollable', style: 'max-height:55vh' });
    if (!saved.length) grid.append(h('div', { class: 'empty-note', style: 'grid-column:1/-1' }, 'Save colours from your beakers to build a palette.'));
    for (const e of saved) grid.append(h('div', { class: 'bottle panel' }, h('div', { class: 'vial', style: `--c:${e.hex}` }), h('span', { class: 'bname' }, e.customName ?? e.name), h('span', { style: 'opacity:.7' }, e.hex)));
    m.card.append(grid);
    m.onClose = () => setTimeout(() => m.destroy(), 300);
    m.open();
  }

  // ------------------------------------------------------------ settings & cosmetics
  private openSettings(): void {
    const wasGame = this.screen === 'game';
    if (wasGame) this.cg.gameplayStop();
    openSettings(this.ui, {
      get: () => this.save.data.settings,
      change: (patch) => {
        Object.assign(this.save.data.settings, patch);
        this.applySettings();
        this.save.save();
        if (this.screen === 'game') this.hud.refresh();
      },
      resetProgress: () => {
        this.save.reset();
        this.collection.all.length = 0;
        this.save.data.collection = this.collection.all;
        this.applySettings();
        this.applyCosmetics();
        this.go('menu');
        this.toasts.show('Progress reset');
      },
    }, () => {
      if (wasGame && this.screen === 'game') this.cg.gameplayStart();
    });
  }

  private applySettings(): void {
    const s: Settings = this.save.data.settings;
    this.hud.settings = s;
    this.audio.setVolumes(s.sfx, s.music);
    document.body.classList.toggle('hc', s.highContrast);
    document.body.classList.toggle('rm', s.reducedMotion);
    this.scene.setReducedMotion(s.reducedMotion);
    this.ctrl.holdEnabled = s.holdToPour;
    let q: Quality = 'high';
    if (s.quality === 'auto') {
      const mobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
      q = mobile ? 'medium' : 'high';
    } else q = s.quality;
    this.scene.setQuality(q);
  }

  private applyCosmetics(): void {
    const sel = this.save.data.cosmetics.selected;
    // Fall back to free items if a selection is no longer unlocked (e.g. after a reset).
    for (const slot of Object.keys(sel) as CosmeticSlot[]) if (!this.progress.isUnlocked(slot, sel[slot])) sel[slot] = slot === 'theme' ? 'midnight' : slot === 'shape' ? 'classic' : slot === 'glass' ? 'clear' : slot === 'pour' ? 'smooth' : slot === 'particles' ? 'confetti' : 'theme';
    const theme = themeById(sel.theme);
    this.scene.setTheme(theme);
    document.body.classList.toggle('light', theme.light);
    document.documentElement.style.setProperty('--accent', theme.accent);
    const glass = GLASS_ITEMS.find((g) => g.id === sel.glass) ?? GLASS_ITEMS[0];
    this.scene.setGlass(glass.frost, glass.iridescence, glass.tintMix > 0);
    this.scene.setPourSparkle(POUR_ITEMS.find((p) => p.id === sel.pour)?.sparkle ?? 0);
    this.scene.setShape(SHAPE_ITEMS.find((s) => s.id === sel.shape)?.shape ?? 'classic');
    this.audio.setMusicTheme(sel.ambient === 'theme' ? theme.music : sel.ambient);
  }

  private selectCosmetic(slot: CosmeticSlot, id: string): void {
    if (!this.progress.isUnlocked(slot, id)) return;
    this.save.data.cosmetics.selected[slot] = id;
    this.save.save();
    this.applyCosmetics();
    if (slot === 'shape' || slot === 'theme' || slot === 'glass') this.showMenuScene();
  }

  // ------------------------------------------------------------ test hooks
  installTestHooks(): void {
    const w = window as unknown as Record<string, unknown>;
    let paused = false;
    w.__THREE_GAME_TEST_HOOKS__ = {
      seed: (_n: number) => true,
      setPausedForScreenshot: (p: boolean) => {
        paused = p;
        this.scene.paused = p;
        return true;
      },
      setState: async (name: string) => {
        this.scene.paused = false;
        document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open'));
        const settle = () => new Promise((r) => setTimeout(r, 60));
        const pourAll = async (n: number) => {
          const lvl = this.ctrl.level;
          for (let k = 0; k < n && k < lvl.solution.length; k++) {
            const m = lvl.solution[k];
            this.ctrl.state.pour(m.from, m.to);
            this.ctrl.moves++;
          }
          this.ctrl.syncVisuals();
          this.hud.refresh();
          await settle();
        };
        if (name === 'menu') {
          this.go('menu');
        } else if (name === 'active-play') {
          this.playCampaign(14);
          await pourAll(Math.ceil(getCampaignLevel(14).solution.length / 2));
        } else if (name === 'multi-target') {
          this.playCampaign(88);
          await pourAll(Math.ceil(getCampaignLevel(88).solution.length * 0.6));
        } else if (name === 'mastery') {
          this.playCampaign(262);
          await pourAll(Math.ceil(getCampaignLevel(262).solution.length * 0.5));
        } else if (name === 'pouring') {
          this.playCampaign(14);
          const lvl = getCampaignLevel(14);
          await pourAll(2);
          const m = lvl.solution[2];
          this.ctrl.tubeDown(m.from);
          this.ctrl.tubeDown(m.to);
          await new Promise((r) => setTimeout(r, 420));
        } else if (name === 'victory') {
          this.playCampaign(5);
          const lvl = getCampaignLevel(5);
          for (const m of lvl.solution.slice(0, -1)) this.ctrl.state.pour(m.from, m.to);
          this.ctrl.syncVisuals();
          const last = lvl.solution[lvl.solution.length - 1];
          this.ctrl.tubeDown(last.from);
          this.ctrl.tubeDown(last.to);
          this.ctrl.release();
          await new Promise((r) => setTimeout(r, 2300));
        } else if (name === 'daily') this.go('modes', 'daily');
        else if (name === 'endless') this.go('modes', 'endless');
        else if (name === 'levels') this.go('levels');
        else if (name === 'collection') this.go('collection');
        else if (name === 'customize') this.go('customize');
        else if (name === 'lab') {
          this.startLab();
          for (const [a, b] of [[1, 5], [1, 5], [2, 5], [0, 6], [3, 6], [3, 6], [2, 7], [4, 7], [3, 7]]) this.ctrl.state.pour(a, b);
          this.ctrl.syncVisuals();
          this.hud.refresh();
          this.lab.setFocus(6);
        } else throw new Error(`Unknown state ${name}`);
        await settle();
        void paused;
        return { state: name };
      },
      /** Read-only snapshot for e2e tests: rules state plus tube hit boxes in CSS px. */
      snapshot: () => ({
        screen: this.screen,
        mode: this.ctrl.mode,
        level: this.ctrl.level?.id ?? null,
        moves: this.ctrl.moves,
        complete: this.ctrl.complete,
        busy: this.ctrl.busy,
        selected: this.ctrl.selected,
        tubes: this.screen === 'game' ? this.ctrl.state.tubes.map((t, i) => ({ comp: t.comp.slice(), capacity: t.capacity, rect: this.scene.tubeScreenRect(i) })) : [],
        solution: this.ctrl.level?.solution ?? [],
        unlocked: this.save.data.campaign.unlocked,
      }),
      app: this,
    };
  }
}
