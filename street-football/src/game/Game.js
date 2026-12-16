import * as THREE from 'three';
import { BALL, CAMERA, COURT, FORMATION, GAMEBREAKER, KICK, MATCH, QUALITY, ROSTERS, TEAMS } from '../config.js';
import { TeamAI } from '../ai/TeamAI.js';
import { MatchState } from './MatchState.js';
import { Indicators } from '../systems/Indicators.js';
import { PostFX } from '../systems/PostFX.js';
import { Replay } from '../systems/Replay.js';
import { PerfMonitor } from '../debug/PerfMonitor.js';
import { Events } from '../core/Events.js';
import { Input } from '../core/Input.js';
import { Loop } from '../core/Loop.js';
import { createRenderer, resizeRenderer } from '../core/Renderer.js';
import { createRng } from '../core/rng.js';
import { Ball } from '../entities/Ball.js';
import { Footballer } from '../entities/Footballer.js';
import { KeeperAI } from '../entities/KeeperAI.js';
import { LOB_HOLD, PlayerController } from '../entities/PlayerController.js';
import { AudioSystem } from '../systems/AudioSystem.js';
import { CameraRig } from '../systems/CameraRig.js';
import { Vfx } from '../systems/Vfx.js';
import { Hud } from '../ui/Hud.js';
import { Menus } from '../ui/Menus.js';
import { buildCourt } from '../world/Court.js';
import { Crowd } from '../world/Crowd.js';
import { buildEnvironment } from '../world/Environment.js';
import { buildNeighborhood } from '../world/Neighborhood.js';
import { buildFestoons } from '../world/Festoons.js';
import { applyVenueLighting } from '../world/Environment.js';
import { VENUE_STYLE, buildVenueBackdrop } from '../world/Venues.js';
import { BOOTS, CELEBRATIONS, DAILY_XP, FIRST_WIN_XP, applyAutoLevel, applyDaily, challengeWhere, dailyState, levelFor, matchXp, nextUnlock, timeToTomorrow, today } from './Meta.js';
import { Hints } from '../ui/Hints.js';
import { Commentary } from '../ui/Commentary.js';
import { MODES, Progress, TEAM_LIST, TOURNAMENT_ROUNDS, UNLOCKS, VENUES, teamById } from './Content.js';

function outfieldLook(teamId, r) {
  return { ...r, team: TEAMS[teamId], teamId };
}

function keeperLook(teamId, r) {
  return { ...r, team: { ...TEAMS[teamId], ...r.kit }, teamId };
}

const SETTINGS_KEY = 'settings';
const BEST_KEY = 'best';
const NEUTRAL_INTENTS = Object.freeze({
  moveX: 0, moveY: 0, sprint: false, shootHeld: false, shootPressed: false, shootReleased: false,
  passPressed: false, passReleased: false, skillPressed: false, skill2Pressed: false, specialPressed: false,
  switchPressed: false, tacklePressed: false, pausePressed: false, anyPressed: false,
});

export class Game {
  constructor({ canvas, physics, lib, platform, storage, qa = false }) {
    this.qa = qa;
    this.canvas = canvas;
    this.physics = physics;
    this.lib = lib;
    this.platform = platform;
    this.storage = storage;
    // Phones and tablets default to Low (mobile render budget); desktops to Medium.
    const handheld = matchMedia('(pointer: coarse)').matches || Math.min(window.innerWidth, window.innerHeight) < 500;
    this.settings = { quality: handheld ? 'low' : 'medium', difficulty: 'auto', shake: true, ...this.loadJson(SETTINGS_KEY) };
    if (!QUALITY[this.settings.quality]) this.settings.quality = 'medium';
    this.quality = QUALITY[this.settings.quality];

    this.renderer = createRenderer(canvas, this.quality);
    this.renderer.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 16 / 9, 0.1, 900);
    this.rng = createRng(20260611);
    this.events = new Events();
    this.frame = 0;
    this.time = 0;
    this.timeScale = 1;
    this.slowMo = 0;
    this.paused = false;
    this.pausedForScreenshot = false;
    this.reducedMotion = false;
    this.phase = 'menu';
    this.phaseTime = 0;
    this.score = { home: 0, away: 0 };
    this.timeLeft = MATCH.duration;
    this.style = 0;
    this.stats = this.freshStats();
    this.flight = this.freshFlight();
    this.stuckTime = 0;
    this.countdownStep = -1;

    // World.
    this.env = buildEnvironment(this.scene, this.renderer, this.quality);
    this.court = buildCourt(this.scene, physics, this.rng);
    this.hood = buildNeighborhood(this.scene, this.rng, this.settings.quality, { boardTexture: this.court.boardTexture });
    this.crowd = new Crowd(this.scene, lib, this.rng, this.quality.crowd);
    this.festoons = buildFestoons(this.scene, this.rng);
    this.backdrops = {};
    this.venueId = 'brazil';
    this.progress = new Progress(storage);
    // Menu choices (team, kit, court, mode) persist between sessions.
    this.choice = { team: 'can', kit: 'home', court: 'brazil', mode: 'quick', ...this.loadJson('choice') };
    // Session-wide counters for the first-time hints.
    this.hintCount = { tricks: 0, flair: 0, shots: 0, passes: 0, tackles: 0, switches: 0, moved: 0, idle: 0, withBall: 0, running: 0, sinceTrick: 0 };
    this.matchLog = this.freshLog();

    // Actors: two teams of three outfield players plus a keeper each.
    this.ball = new Ball(physics, this.scene, this.rng);
    this.match = new MatchState(this.ball);
    this.allPlayers = { home: [], away: [] };
    this.gb = { meter: 0, active: 0 };
    this.lastPass = null;
    this.footballers = [];
    for (const teamId of ['home', 'away']) {
      const team = this.match.teams[teamId];
      for (const r of ROSTERS[teamId]) {
        const f = new Footballer({ lib, physics, scene: this.scene, look: outfieldLook(teamId, r) });
        const c = new PlayerController(f, this.ball, this.events, this.rng, this.match);
        f.anim.onFootstep = (speed) => {
          if (c === this.human) this.audio.play('step', { volume: 0.12 + speed * 0.025, at: f.holder.position, cooldown: 0.12, variance: 0.15 });
        };
        f.ballRef = this.ball?.mesh.position ?? null;
        team.players.push(c);
        this.allPlayers[teamId].push(c);
        this.footballers.push(f);
      }
      // Home defends +X (attacks -X); away defends -X.
      const kf = new Footballer({ lib, physics, scene: this.scene, look: keeperLook(teamId, ROSTERS[`${teamId}Keeper`]) });
      team.keeper = new KeeperAI(kf, this.ball, this.events, this.rng, -team.attackSign, this.match);
      team.keeper.difficulty = this.aiLevel();
      team.ai = new TeamAI(this.match, teamId, this.rng);
      team.ai.difficulty = this.aiLevel();
      this.footballers.push(kf);
    }
    this.human = null;
    this.setHuman(this.match.teams.home.players[0]);
    this.replay = new Replay(this.footballers, this.ball, this.camera);

    // Systems.
    this.cameraRig = new CameraRig(this.camera);
    this.cameraRig.shakeEnabled = this.settings.shake;
    this.vfx = new Vfx(this.scene, this.rng);
    this.audio = new AudioSystem(this.rng, storage);
    this.audio.setCamera(this.camera);
    this.hud = new Hud();
    this.hud.setPlayer(this.human.p.look);
    this.indicators = new Indicators(this.scene);
    this.postfx = new PostFX(this.renderer, this.scene, this.camera);
    this.postfx.setEnabled(this.quality.post);
    this.input = new Input(canvas, document.getElementById('touch-controls'));
    this.menus = new Menus(
      {
        play: () => this.startMatch(),
        startMode: (id) => this.startMode(id),
        choose: (patch) => this.saveChoice(patch),
        content: () => ({ choice: this.choice, progress: this.progress, teams: TEAM_LIST, venues: VENUES, modes: MODES, unlocks: UNLOCKS }),
        freePlay: () => this.closeLobbyMenu(),
        setCosmetic: (kind, id) => this.setCosmetic(kind, id),
        meta: () => ({ level: levelFor(this.progress.data.xp).level, boots: this.progress.data.boots, celebration: this.progress.data.celebration, BOOTS, CELEBRATIONS }),
        resume: () => this.resume(),
        restart: () => this.restartFromMenu(),
        next: () => this.nextMatch(),
        quickPlay: () => this.quickPlay(),
        quit: () => this.quitToMenu(),
        setMuted: (m) => this.setMuted(m),
        setSetting: (k, v) => this.setSetting(k, v),
      },
      this.audio,
      this.settings,
    );
    this.hints = new Hints(this.progress);
    this.commentary = new Commentary(this.rng);
    this.aimMarker = this.buildAimMarker();
    this.wireFeedback();
    this.wireMeta();
    this.wireDom();

    physics.preStep.push((dt) => this.fixedUpdate(dt));
    physics.postStep.push((dt) => this.postFixed(dt));
    physics.onContact((a, b) => this.onContact(a, b));

    this.resetPositions();
    this.enterLobby({ openMenu: false });
    resizeRenderer(this.renderer, this.camera, this.quality.dpr);
    this.postfx.resize();
    this.cameraRig.snap(this.human.p, this.ball);
    // Test hooks and per-frame diagnostics only in dev or with ?qa (not in the shipped game).
    if (qa) this.installTestHooks();
    this.perf = new PerfMonitor(this.renderer);
    const params = new URLSearchParams(window.location.search);
    if (params.has('fps')) this.perf.toggle(true);
    this.loop = new Loop((dt) => this.timedUpdate(dt), () => this.render(), (err) => this.onLoopError(err));
    if (params.has('bench')) this.benchmarkPending = true;
  }

  // ---------------------------------------------------------------- setup

  loadJson(key) {
    try {
      return JSON.parse(this.storage.get(key) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }

  freshStats() {
    return { shots: 0, onTarget: 0, saves: 0, goals: 0, conceded: 0, tackles: 0, interceptions: 0, passes: 0, awayShots: 0, bestCombo: 0, tricks: 0, nutmegs: 0, failedTricks: 0, bicycleGoals: 0 };
  }

  freshFlight() {
    return { kickTime: -1, power: 0, post: false, bank: false, firstTime: false, nearMissed: false, type: null };
  }

  wireDom() {
    const muteBtn = document.getElementById('mute-btn');
    muteBtn.classList.toggle('muted', this.audio.settings.muted);
    muteBtn.addEventListener('click', () => this.setMuted(!this.audio.settings.muted));
    document.getElementById('pause-btn').addEventListener('click', () => (this.phase === 'lobby' ? this.openLobbyMenu() : this.pause()));
    document.getElementById('lobby-menu-btn').addEventListener('click', () => this.openLobbyMenu());
    document.getElementById('lobby-play-btn').addEventListener('click', () => this.quickPlay());
    window.addEventListener('keydown', (e) => {
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && this.phase === 'lobby' && !this.lobbyMenu && !e.repeat) {
        e.preventDefault();
        this.quickPlay();
      }
    });
    // Free play: the controls card folds away (button or C).
    const card = document.getElementById('controls-card');
    const toggleCard = () => {
      const closed = card.classList.toggle('closed');
      document.getElementById('controls-toggle').setAttribute('aria-expanded', String(!closed));
      this.canvas.focus?.({ preventScroll: true });
    };
    document.getElementById('controls-toggle').addEventListener('click', toggleCard);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyC' && this.phase === 'lobby' && !this.lobbyMenu && !e.repeat) toggleCard();
    });

    // First gesture unlocks audio (autoplay policy).
    const unlock = () => this.audio.unlock().catch(() => {});
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);

    const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.touchUi = touch;
    window.addEventListener('touchstart', () => {
      this.touchUi = true;
      this.syncTouchUi();
    }, { once: true, passive: true });

    // Focus loss pauses play.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });
    window.addEventListener('blur', () => this.pause());

    // WebGL context loss: stop, show overlay; three.js restores GPU state on restore.
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.contextLost = true;
      this.loop.stop();
      this.menus.showOnly('context-lost');
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.contextLost = false;
      this.menus.hideAll();
      if (this.phase === 'lobby') {
        if (this.lobbyMenu) this.menus.showMain(this.best());
      } else this.pause(true);
      this.loop.start();
    });

    this.platform.onMuteChange = (muted) => this.audio.setExternalMute(muted);
    this.platform.onAdPause = (active) => {
      this.adActive = active;
      this.audio.setExternalMute(active || this.platform.platformMuted);
    };
    this.audio.setExternalMute(this.platform.platformMuted);
  }

  syncTouchUi() {
    document.getElementById('app').classList.toggle('touch-ui', this.touchUi);
    if (this.touchUi) this.buildTouchLegend();
    const inPlay = ['countdown', 'playing', 'kickoff', 'goal'].includes(this.phase) || (this.phase === 'lobby' && !this.lobbyMenu);
    const show = this.touchUi && inPlay && !this.paused;
    document.getElementById('touch-controls').classList.toggle('hidden', !show);
    document.getElementById('stamina').classList.toggle('hidden', false);
  }

  /** HOW TO PLAY on touch screens: each button's icon and what it does, in attack and defence. */
  buildTouchLegend() {
    const legend = document.getElementById('touch-legend');
    if (!legend || legend.childElementCount) return;
    const what = {
      shoot: 'Shoot (hold to power up)', tackle: 'Tackle',
      pass: 'Pass (hold: lob)', switch: 'Switch player',
      skill: 'Skill move', slide: 'Slide tackle',
      skill2: 'Flair move', special: 'Gamebreaker',
    };
    const item = (svg, action, tint) => {
      const d = document.createElement('div');
      d.className = 'tl-item';
      d.style.setProperty('--tint', tint);
      const icon = svg.cloneNode(true);
      icon.removeAttribute('class');
      d.append(icon, Object.assign(document.createElement('span'), { textContent: what[action] }));
      return d;
    };
    const head = (text) => Object.assign(document.createElement('h4'), { textContent: text });
    // Same colours as the buttons (styles.css: attack and defence tints).
    const tints = {
      shoot: '232, 48, 72', pass: '52, 190, 110', skill: '240, 80, 160', skill2: '150, 100, 255',
      tackle: '70, 140, 255', switch: '40, 200, 200', slide: '255, 150, 40', special: '255, 210, 40',
    };
    const att = [];
    const def = [];
    for (const b of document.querySelectorAll('#touch-buttons [data-attack]')) {
      att.push(item(b.querySelector('.ico.att'), b.dataset.attack, tints[b.dataset.attack]));
      if (b.dataset.defend) def.push(item(b.querySelector('.ico.def'), b.dataset.defend, tints[b.dataset.defend]));
    }
    const gb = document.querySelector('#touch-buttons .tbtn.gb');
    att.push(item(gb.querySelector('.ico'), 'special', tints.special));
    legend.append(head('WITH THE BALL'), ...att, head('WITHOUT IT'), ...def);
    const note = document.createElement('p');
    note.textContent = 'Left side: drag anywhere to move · push to the edge to sprint. The four buttons stay in place; in defence they change job.';
    legend.append(note);
  }

  /** Touch buttons follow the play: attack set with the ball or a loose ball, defence set when they have it. */
  updateTouchContext() {
    if (!this.touchUi) return;
    const tc = this.touchControlsEl ??= document.getElementById('touch-controls');
    const o = this.match.owner;
    const held = this.ball.heldBy;
    const defend = this.phase !== 'lobby' && ((o && o.team !== 'home') || (held && held.team === 'away'));
    const ctx = defend ? 'defend' : 'attack';
    // The four slots never move: in defence each takes its defending action.
    this.touchSlots ??= [...tc.querySelectorAll('[data-attack]')];
    if (tc.dataset.ctx !== ctx) {
      tc.dataset.ctx = ctx;
      for (const b of this.touchSlots) {
        b.dataset.action = b.dataset[ctx];
        b.setAttribute('aria-label', b.querySelector(`.lbl.${ctx === 'attack' ? 'att' : 'def'}`).textContent || 'none');
        b.classList.toggle('idle', !b.dataset.action);
      }
    }
    const ready = this.phase === 'playing' && this.gb.meter >= 1 && this.gb.active <= 0;
    tc.classList.toggle('gb-ready', ready);
    // Names under the icons for the first few matches only.
    tc.classList.toggle('labels', (this.progress.data.matchesPlayed ?? 0) < 3);
    // Charge rings: shot power, and the pass turning into a lob.
    const h = this.human;
    const shot = !defend && h?.charge.active ? h.chargeLevel : 0;
    const lob = !defend && h?.passCharge ? Math.min(1, h.passCharge.t / LOB_HOLD) : 0;
    const [main, pass] = this.touchSlots;
    if (main.style.getPropertyValue('--charge') !== String(shot)) main.style.setProperty('--charge', shot.toFixed(3));
    if (pass.style.getPropertyValue('--charge') !== String(lob)) pass.style.setProperty('--charge', lob.toFixed(3));
    main.classList.toggle('full', shot > 0.85);
    pass.classList.toggle('full', lob >= 1);
  }

  setMuted(muted) {
    this.audio.setMuted(muted);
    document.getElementById('mute-btn').classList.toggle('muted', muted);
    this.menus.setMuteChecked(muted);
  }

  setSetting(key, value) {
    this.settings[key] = value;
    this.storage.set(SETTINGS_KEY, JSON.stringify(this.settings));
    if (key === 'difficulty') this.applyDifficulty(this.aiLevel());
    if (key === 'shake') this.cameraRig.shakeEnabled = value;
    if (key === 'quality') {
      this.quality = QUALITY[value];
      const sun = this.env.sun;
      sun.shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.castShadow = this.quality.shadows;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.dpr));
      resizeRenderer(this.renderer, this.camera, this.quality.dpr);
      this.postfx.setEnabled(this.quality.post);
      this.postfx.resize();
      this.menus.note('Resolution and shadows updated. Crowd size and antialiasing apply after reloading the game.');
    }
  }

  start() {
    this.loop.start();
  }

  best() {
    const b = this.loadJson(BEST_KEY);
    return b.goals != null ? b : null;
  }

  // ------------------------------------------------------------- aim marker

  /** A target on the goal mouth while a shot is being charged: where it will go and how high. */
  buildAimMarker() {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({ color: '#f6c915', transparent: true, opacity: 0.9, depthTest: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.27, 32), mat);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), mat);
    const ticks = [0, 1, 2, 3].map((i) => {
      const t = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.16), mat);
      const a = (i * Math.PI) / 2;
      t.position.set(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0);
      t.rotation.z = a + Math.PI / 2;
      return t;
    });
    group.add(ring, dot, ...ticks);
    group.renderOrder = 6;
    group.traverse((o) => { o.renderOrder = 6; });
    group.visible = false;
    this.scene.add(group);
    return { group, mat };
  }

  updateAimMarker(dt) {
    const m = this.aimMarker;
    const hk = this.human;
    const charging = hk && hk.charge.active && ['playing', 'lobby'].includes(this.phase) && !this.paused;
    if (!charging) {
      m.group.visible = false;
      return;
    }
    const goalLine = hk.attackSign * COURT.halfLength;
    const dist = Math.abs(goalLine - hk.p.position.x);
    if (dist > 22) {
      m.group.visible = false;
      return;
    }
    const z = THREE.MathUtils.clamp(hk.aimFor(), -COURT.goalHalfWidth + 0.15, COURT.goalHalfWidth - 0.15);
    // Height from power, as the strike computes it (without the random spread).
    const power = THREE.MathUtils.clamp(hk.charge.t / KICK.chargeTime, 0.18, 1);
    const y = THREE.MathUtils.clamp(0.18 + power * power * 1.55, 0.25, COURT.goalHeight - 0.15);
    const target = new THREE.Vector3(goalLine + hk.attackSign * 0.05, y, z);
    if (!m.group.visible) m.group.position.copy(target);
    m.group.position.lerp(target, 1 - Math.exp(-dt * 14));
    m.group.lookAt(this.camera.position);
    const pulse = 1 + Math.sin(this.time * 14) * 0.06;
    // Readable from the match camera: about the size of the ball's path plus margin.
    m.group.scale.setScalar(1.7 * pulse * (power > 0.85 ? 1.15 : 1));
    m.mat.color.set(power > 0.85 ? '#ff5a1f' : '#f6c915');
    m.group.visible = true;
  }

  // ------------------------------------------------------------- meta (levels, daily, hints)

  freshLog() {
    return { goals: 0, aerialGoals: 0, tricks: 0, flair: 0, nutmegs: 0, slideWins: 0, maxCombo: 0, style: 0, gbGoals: 0, wins: 0, cleanWins: 0, court: null, mode: null };
  }

  /** Event plumbing for the match log (daily challenge, XP) and the hint counters. */
  wireMeta() {
    const ev = this.events;
    const human = (p) => p && p === this.human?.p;
    ev.on('trick', ({ player, kind, outcome, byHuman }) => {
      if (outcome !== 'success' || !byHuman || player.team !== 'home') return;
      const flair = ['elastico', 'sombrero', 'dragback'].includes(kind);
      this.hintCount.tricks += 1;
      this.hintCount.sinceTrick = 0;
      if (flair) this.hintCount.flair += 1;
      if (this.phase !== 'playing') return;
      this.matchLog.tricks += 1;
      if (flair) this.matchLog.flair += 1;
      if (kind === 'nutmeg') this.matchLog.nutmegs += 1;
      this.matchLog.maxCombo = Math.max(this.matchLog.maxCombo, this.combo ?? 0);
      this.checkDailyLive();
    });
    ev.on('kick', ({ type, player }) => {
      if (!human(player)) return;
      if (type === 'shot') this.hintCount.shots += 1;
      else this.hintCount.passes += 1;
    });
    ev.on('tackleStart', ({ player }) => {
      if (human(player)) this.hintCount.tackles += 1;
    });
    ev.on('tackle', ({ tackler, success, slide, victim }) => {
      if (success && slide && victim && tackler.team === 'home' && this.phase === 'playing') {
        this.matchLog.slideWins += 1;
        this.checkDailyLive();
      }
    });
    ev.on('goal', ({ team, flight, lastTouchTeam }) => {
      if (team !== 'home' || lastTouchTeam !== 'home') return;
      this.matchLog.goals += 1;
      if (flight.aerial) this.matchLog.aerialGoals += 1;
      if (this.gb.active > 0) this.matchLog.gbGoals += 1;
      this.checkDailyLive();
    });
  }

  /** Mid-match: announce the daily challenge the moment it is reached (it is saved at full time). */
  checkDailyLive() {
    if (this.dailyAnnounced || this.autoplay) return;
    const { challenge: c, state } = dailyState(structuredClone(this.progress.data));
    if (state.done || (c.court && c.court !== this.venueId) || (c.mode && c.mode !== this.modeId)) return;
    if (['wins', 'cleanWins'].includes(c.metric)) return;
    const v = c.metric === 'style' ? this.style : this.matchLog[c.metric];
    const total = c.per === 'match' ? v : state.progress + v;
    if (total < c.target) return;
    this.dailyAnnounced = true;
    this.hud.toast(`DAILY CHALLENGE DONE! +${DAILY_XP} XP at full time`, 2.6);
    this.audio.play('combo', { group: 'ui', volume: 0.7, rate: 1.4, variance: 0 });
  }

  /** Level, XP and today's challenge on the main menu. */
  renderMeta() {
    const d = this.progress.data;
    const { level, into, need } = levelFor(d.xp);
    const { challenge: c, state } = dailyState(d);
    const $ = (id) => document.getElementById(id);
    $('meta-level').textContent = level;
    $('meta-xp').style.transform = `scaleX(${(into / need).toFixed(3)})`;
    $('meta-xp-text').textContent = `${into.toLocaleString('en')} / ${need.toLocaleString('en')} XP`;
    $('daily-text').textContent = c.text;
    $('daily-where').textContent = challengeWhere(c);
    $('daily-fill').style.transform = `scaleX(${(state.progress / c.target).toFixed(3)})`;
    $('daily-prog').textContent = state.done ? 'DONE' : `${state.progress.toLocaleString('en')} / ${c.target.toLocaleString('en')}`;
    $('daily-card').classList.toggle('done', state.done);
    $('daily-streak').textContent = d.streak > 0 ? `🔥 ${d.streak} DAY${d.streak > 1 ? 'S' : ''}` : '';
    $('daily-reward').textContent = `+${DAILY_XP} XP`;
    $('daily-bonus').textContent = d.firstWinDay === today()
      ? `First win of the day: done • new challenge in ${this.untilTomorrow()}`
      : `First win of the day: +${FIRST_WIN_XP.toLocaleString('en')} XP`;
  }

  /** What the hints need to know this frame. */
  hintState(dt) {
    const hk = this.human;
    const hc = this.hintCount;
    const blocked = this.paused || this.lobbyMenu || !['lobby', 'playing'].includes(this.phase) || !hk;
    if (blocked) return { blocked: true };
    const p = hk.p;
    const speed = p.speed;
    hc.moved += speed * dt;
    hc.idle = speed < 0.3 ? hc.idle + dt : 0;
    hc.withBall = hk.possession ? hc.withBall + dt : 0;
    hc.running = hk.possession && speed > 2 ? hc.running + dt : 0;
    hc.sinceTrick += dt;
    const f = p.facing(new THREE.Vector3());
    let defenderAhead = false;
    let pressed = false;
    for (const o of this.match.outfield('away')) {
      const dx = o.p.position.x - p.position.x;
      const dz = o.p.position.z - p.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 3.5 && (dx * f.x + dz * f.z) / Math.max(d, 1e-3) > 0.6) defenderAhead = true;
      if (d < 2) pressed = true;
    }
    const owner = this.match.owner;
    const theyHaveIt = owner && owner.team === 'away';
    return {
      blocked: false,
      phase: this.phase,
      idle: hc.idle,
      moved: hc.moved,
      hasBall: hk.possession,
      runningWithBall: hc.running,
      ballTime: hc.withBall,
      sprinting: hk.sprinting,
      defenderAhead,
      pressed,
      goalDist: Math.hypot(hk.attackSign * COURT.halfLength - p.position.x, p.position.z),
      tricks: hc.tricks,
      flair: hc.flair,
      sinceTrick: hc.sinceTrick,
      shots: hc.shots,
      passes: hc.passes,
      tackles: hc.tackles,
      switches: hc.switches,
      theyHaveIt,
      carrierDist: theyHaveIt ? Math.hypot(owner.p.position.x - p.position.x, owner.p.position.z - p.position.z) : 99,
      gbReady: this.gb.meter >= 1 && this.gb.active <= 0,
    };
  }

  /** Boots / celebration chosen on the team screen (level-locked). */
  setCosmetic(kind, id) {
    const list = kind === 'boots' ? BOOTS : CELEBRATIONS;
    const item = list.find((b) => b.id === id);
    if (!item || item.level > levelFor(this.progress.data.xp).level) return;
    this.progress.update((d) => {
      d[kind] = id;
    });
    if (this.phase === 'lobby') {
      const other = TEAM_LIST.find((t) => t.id !== this.choice.team) ?? TEAM_LIST[1];
      this.applyTeams(this.choice.team, this.choice.kit, other.id);
    }
  }

  // ------------------------------------------------------------- content

  saveChoice(patch = {}) {
    Object.assign(this.choice, patch);
    this.storage.set('choice', JSON.stringify(this.choice));
    // The court and kit behind the menu follow the choice straight away.
    if (this.phase === 'lobby') {
      const other = TEAM_LIST.find((t) => t.id !== this.choice.team) ?? TEAM_LIST[1];
      this.applyTeams(this.choice.team, this.choice.kit, other.id);
      this.setVenue(this.choice.court);
    }
  }

  get mode() {
    return MODES[this.modeId] ?? MODES.quick;
  }

  /** Swap backdrop, lighting, court surface and ambience for a venue. The cage and colliders never change. */
  setVenue(id) {
    const style = VENUE_STYLE[id] ?? VENUE_STYLE.brazil;
    if (this.venueId === id && this.venueApplied) return;
    this.venueId = id;
    this.venueApplied = true;
    this.venueStyle = style;
    const seed = [...id].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    applyVenueLighting(this.env, style);
    this.audio.setVenue(id);
    this.court.setSurface(style.court, createRng(seed), style.ads ?? null);
    this.court.ground.material.color.set(style.ground);
    // New York is a rooftop: the street-level ground plane would hide the drop.
    this.court.ground.visible = id !== 'newyork';
    this.court.lampMaterial.emissiveIntensity = style.lamps;
    const brazil = id === 'brazil';
    this.hood.group.visible = brazil;
    this.festoons.group.visible = brazil;
    if (this.crowd.billboards?.mesh) this.crowd.billboards.mesh.visible = brazil;
    if (!brazil && !this.backdrops[id]) {
      const b = buildVenueBackdrop(id, createRng(seed + 11));
      this.scene.add(b.group);
      this.backdrops[id] = b;
    }
    for (const [vid, b] of Object.entries(this.backdrops)) b.group.visible = vid === id;
    for (const m of this.backdrops[id]?.windowMats ?? []) m.emissiveIntensity = style.windows ?? 0;
    this.renderer.toneMappingExposure = style.exposure ?? (style.night ? 1.2 : 1);
  }

  /** Dress both sides: names, numbers, ratings and kit colours (characters are reused). */
  applyTeams(homeId, homeKitId, awayId) {
    const home = teamById(homeId);
    const away = teamById(awayId);
    const hk = home.kits.find((k) => k.id === homeKitId && this.progress.unlocked(k)) ?? home.kits[0];
    let ak = away.kits[0];
    // Kit clash: the away side changes into its second kit.
    const dist = (a, b) => {
      const x = new THREE.Color(a);
      const y = new THREE.Color(b);
      return Math.abs(x.r - y.r) + Math.abs(x.g - y.g) + Math.abs(x.b - y.b);
    };
    if (dist(hk.jersey, ak.jersey) < 0.6 && away.kits[1]) ak = away.kits[1];
    const strip = ({ id, label, unlock, ...colors }) => colors;
    Object.assign(TEAMS.home, { name: home.name, short: home.short, ...strip(hk) });
    Object.assign(TEAMS.away, { name: away.name, short: away.short, ...strip(ak) });
    this.homeTeam = home;
    this.awayTeam = away;
    for (const [teamId, team, kit] of [['home', home, hk], ['away', away, ak]]) {
      this.allPlayers[teamId].forEach((c, i) => {
        const pl = team.players[i % team.players.length];
        c.rating = { spd: pl.spd, sht: pl.sht, skl: pl.skl };
        c.p.look.name = pl.name;
        c.p.name = pl.name;
        c.p.look.number = pl.number;
        // Each side's own faces and hair (height and build stay with the role).
        const key = `${team.id}:${pl.name}`;
        if (pl.look && c.lookKey !== key) {
          c.lookKey = key;
          Object.assign(c.p.look, pl.look);
          c.p.look.beard = !!pl.look.beard;
          c.p.look.headband = pl.look.headband ?? null;
          this.lib.restyle(c.p.character, c.p.look);
        }
        const u = c.p.character.material?.userData?.uniforms;
        if (!u) return;
        u.uJersey.value.set(kit.jersey);
        u.uJersey2.value.set(kit.jersey2);
        u.uShorts.value.set(kit.shorts);
        u.uSocks.value.set(kit.socks);
        u.uSockStripe.value.set(kit.sockStripe);
        u.uShoes.value.set(kit.shoes);
        u.uPattern.value = kit.pattern;
        u.uNumberCell.value.set((pl.number - 1) % 5, Math.floor((pl.number - 1) / 5));
        u.uNumberOutline.value.set(kit.pattern === 2 ? '#f4f1e8' : '#0b2a14');
      });
    }
    // Your boots (unlocked by level) on your side.
    const boots = BOOTS.find((b) => b.id === this.progress.data.boots && b.color);
    if (boots) for (const c of this.allPlayers.home) c.p.character.material?.userData?.uniforms?.uShoes.value.set(boots.color);
    this.hud.setTeams(home.short, away.short);
    this.crowd.setTeamColors(hk, ak);
    if (this.human) this.hud.setPlayer(this.human.p.look);
  }

  /** Outfield players per side (1 for 1 v 1). Benched players leave the pitch entirely. */
  setRosterSize(n) {
    for (const teamId of ['home', 'away']) {
      const all = this.allPlayers[teamId];
      this.match.teams[teamId].players = all.slice(0, n);
      all.forEach((c, i) => {
        if (i >= n) this.benchPlayer(c, teamId, i);
        else {
          c.benched = false;
          c.p.holder.visible = true;
        }
      });
    }
    if (this.human?.benched) this.human = null;
  }

  /**
   * AI level for the next match. AUTO (the default) starts new players on Easy and moves a step
   * up after two good results, a step down after two bad ones (see Meta.applyAutoLevel).
   */
  aiLevel() {
    const set = this.settings.difficulty;
    if (set !== 'auto') return set;
    return this.progress.data.autoLevel ?? 'easy';
  }

  applyDifficulty(level) {
    for (const t of Object.values(this.match.teams)) {
      t.keeper.difficulty = level;
      t.ai.difficulty = level;
    }
  }

  /** A fresh three-round knockout: three different opponents, each at its home court. */
  newTournament() {
    const others = TEAM_LIST.filter((t) => t.id !== this.choice.team);
    for (let i = others.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [others[i], others[j]] = [others[j], others[i]];
    }
    return { round: 0, opponents: others.slice(0, TOURNAMENT_ROUNDS.length).map((t) => t.id), results: [] };
  }

  /** Set up mode, teams, court, roster size and AI level for the next match. */
  prepareMatch() {
    const mode = this.mode;
    const homeId = this.choice.team;
    let awayId;
    let venue = this.choice.court;
    let level = this.aiLevel();
    if (mode.id === 'tournament') {
      this.tournament ??= this.newTournament();
      const r = this.tournament.round;
      awayId = this.tournament.opponents[r];
      venue = teamById(awayId).venue;
      level = TOURNAMENT_ROUNDS[r].difficulty;
    } else {
      // The side that plays at this court is the opponent, unless that is you.
      const local = TEAM_LIST.find((t) => t.venue === venue && t.id !== homeId);
      const pool = TEAM_LIST.filter((t) => t.id !== homeId);
      awayId = (local ?? pool[Math.floor(Math.random() * pool.length)]).id;
    }
    this.matchLevel = level;
    this.benchKeepers(false);
    this.lobbyMenu = false;
    document.getElementById('hud').classList.remove('lobby', 'menu-open');
    this.setRosterSize(mode.size);
    this.applyTeams(homeId, this.choice.kit, awayId);
    this.setVenue(venue);
    this.applyDifficulty(level);
    this.goldenGoal = false;
    this.matchOver = false;
    this.lastResult = null;
    this.goalsBy = new Map();
    this.commentary.reset();
  }

  /** Banner subtitle at kick-off for the current mode. */
  modeTagline() {
    const m = this.mode;
    if (m.id === 'tournament') return `${TOURNAMENT_ROUNDS[this.tournament.round].label} • vs ${TEAMS.away.name}`;
    if (m.id === 'firstTo5') return `First to ${m.target} goals`;
    if (m.id === 'style') return `Score ${m.styleGoal.toLocaleString('en')} style in 2:00`;
    if (m.id === 'oneVone') return '1 v 1 • beat your man';
    return '3 v 3 • first to the most goals';
  }

  // ------------------------------------------------------------- phases

  setPhase(phase) {
    this.phase = phase;
    this.phaseTime = 0;
    this.syncTouchUi();
  }

  enterMenu() {
    this.enterLobby({ openMenu: true });
  }

  /**
   * Home screen: an empty court, your player and a ball to practise with.
   * ESC / M or the MENU button opens the menu over it; FREE PLAY closes it.
   */
  enterLobby({ openMenu = false } = {}) {
    this.endGamebreaker(true);
    this.commentary.reset();
    this.goldenGoal = false;
    this.matchOver = false;
    const other = TEAM_LIST.find((t) => t.id !== this.choice.team) ?? TEAM_LIST[1];
    this.setRosterSize(1);
    for (const c of this.allPlayers.away) this.benchPlayer(c, 'away', 0);
    this.match.teams.away.players = [];
    this.benchKeepers(true);
    this.applyTeams(this.choice.team, this.choice.kit, other.id);
    this.setVenue(this.choice.court);
    this.setPhase('lobby');
    this.paused = false;
    this.match.owner = null;
    this.match.passTarget = null;
    const hk = this.allPlayers.home[0];
    hk.reset();
    hk.frozen = false;
    hk.p.anim.stopAll();
    hk.p.holder.visible = true;
    hk.p.teleport(4, 0, -Math.PI / 2);
    hk.p.setGhost(false);
    this.human = null;
    this.setHuman(hk);
    this.ball.inGoal = false;
    this.ball.placeAt(3.4, BALL.radius, 0);
    this.lobbyGoalAt = null;
    this.score = { home: 0, away: 0 };
    this.style = 0;
    this.hud.reset();
    this.hud.show(true);
    document.getElementById('hud').classList.add('lobby');
    this.cameraRig.setMode('play');
    this.cameraRig.snap(hk.p, this.ball);
    this.lobbyTime = 0;
    document.getElementById('lobby-play-btn').classList.toggle('nudge', !!this.lobbyNudged && (this.progress.data.matchesPlayed ?? 0) === 0);
    if (openMenu) this.openLobbyMenu();
    else this.closeLobbyMenu();
  }

  openLobbyMenu() {
    this.renderMeta();
    this.lobbyMenu = true;
    document.getElementById('hud').classList.add('menu-open');
    this.input.releaseAll();
    this.input.enabled = false;
    this.menus.showMain(this.best());
    this.platform.gameplayStop();
    this.syncTouchUi();
  }

  closeLobbyMenu() {
    this.lobbyMenu = false;
    document.getElementById('hud').classList.remove('menu-open');
    this.menus.hideAll();
    this.input.enabled = true;
    this.platform.gameplayStart();
    this.syncTouchUi();
    this.canvas.focus?.({ preventScroll: true });
  }

  /** Free play's PLAY MATCH (button or ENTER): a quick match straight away with the saved team and court. */
  quickPlay() {
    if (this.phase !== 'lobby') return;
    this.menus.click();
    this.startMode('quick');
  }

  /**
   * New players are pointed at a real match once they have had a feel of the ball:
   * after a goal in free play or 20 s, whichever comes first.
   */
  updateLobbyNudge(dt) {
    this.lobbyTime = (this.lobbyTime ?? 0) + dt;
    if (this.lobbyNudged || (this.progress.data.matchesPlayed ?? 0) > 0) return;
    if (this.lobbyTime < 20 && !(this.lobbyGoals > 0 && this.lobbyGoalAt == null)) return;
    this.lobbyNudged = true;
    document.getElementById('lobby-play-btn').classList.add('nudge');
    this.hud.toast(this.touchUi ? 'READY? TAP PLAY MATCH FOR A 3 V 3' : 'READY? PRESS ENTER FOR A 3 V 3 MATCH', 4);
  }

  /** ESC in the lobby: open the menu, step back a screen, or close it from the main screen. */
  lobbyEscape() {
    if (!this.lobbyMenu) this.openLobbyMenu();
    else if (this.menus.current === 'menu') this.closeLobbyMenu();
    else this.menus.back();
  }

  benchPlayer(c, teamId, i) {
    c.benched = true;
    c.reset();
    c.frozen = true;
    c.isHuman = false;
    c.p.anim.stopAll();
    c.p.holder.visible = false;
    c.p.teleport(teamId === 'home' ? -60 : 60, 40 + i * 3, 0);
    c.p.setGhost(true);
  }

  benchKeepers(on) {
    for (const t of Object.values(this.match.teams)) {
      const k = t.keeper;
      k.benched = on;
      k.k.holder.visible = !on;
      if (on) {
        k.k.anim.stopAll();
        k.k.teleport(t.attackSign * 70, 0, 0);
        k.k.setGhost(true);
        if (this.ball.heldBy === k.k) this.ball.release?.();
      }
    }
  }

  /** Free play: a shot into the empty net gets a moment, then the ball comes back. */
  checkLobbyGoal() {
    if (this.lobbyGoalAt != null) {
      if (this.time - this.lobbyGoalAt > 1.4) {
        this.lobbyGoalAt = null;
        this.ball.inGoal = false;
        // Dropped on the pitch side of the player (never back toward the net he just scored in).
        const p = this.human.p.position;
        const toMid = new THREE.Vector3(-p.x, 0, -p.z);
        if (toMid.lengthSq() < 1) toMid.set(1, 0, 0);
        toMid.normalize();
        const x = THREE.MathUtils.clamp(p.x + toMid.x * 1.6, -COURT.halfLength + 4, COURT.halfLength - 4);
        const z = THREE.MathUtils.clamp(p.z + toMid.z * 1.6, -COURT.halfWidth + 1.5, COURT.halfWidth - 1.5);
        this.ball.placeAt(x, 0.8, z);
      }
      return;
    }
    const b = this.ball.position;
    if (Math.abs(b.x) < COURT.halfLength + BALL.radius || Math.abs(b.z) > COURT.goalHalfWidth || b.y > COURT.goalHeight) return;
    this.ball.inGoal = true;
    this.lobbyGoalAt = this.time;
    this.lobbyGoals = (this.lobbyGoals ?? 0) + 1;
    const at = new THREE.Vector3(Math.sign(b.x) * (COURT.halfLength - 1), 2.4, b.z);
    this.hud.popup(this.venueId === 'brazil' ? 'GOL!' : 'GOAL!', at, this.camera, { big: true });
    this.audio.play('cheer', { group: 'crowd', volume: 0.5 });
    this.crowd.react(0.5);
    this.vfx.confetti(new THREE.Vector3(Math.sign(b.x) * (COURT.halfLength + 0.4), 0.6, 0), ['#f6c915', '#ffffff', TEAMS.home.jersey]);
  }

  /** Kick-off shape. The kicking team's first player stands on the ball. */
  resetPositions(kickoffTeam = 'home') {
    this.ball.placeAt(0, BALL.radius + 0.002, 0);
    this.match.owner = null;
    this.match.passTarget = null;
    this.match.lastPossessionTeam = kickoffTeam;
    for (const teamId of ['home', 'away']) {
      const team = this.match.teams[teamId];
      const s = team.attackSign;
      const heading = s < 0 ? -Math.PI / 2 : Math.PI / 2;
      team.players.forEach((c, i) => {
        const f = FORMATION.kickoff[i];
        let x = -s * f[0] * COURT.halfLength;
        const z = f[1] * COURT.halfWidth;
        if (teamId === kickoffTeam && i === 0) x = -s * 0.55;
        else if (Math.abs(x) < COURT.centerCircleRadius + 0.6) x = -s * (COURT.centerCircleRadius + 0.6);
        c.reset();
        c.p.anim.stopAll();
        c.p.teleport(x, z, heading);
        c.p.setGhost(false);
      });
      team.keeper.reset();
      team.ai.reset();
    }
    if (kickoffTeam === 'home') this.setHuman(this.match.teams.home.players[0]);
    this.flight = this.freshFlight();
  }

  /** Give keyboard/touch control to a home outfield player. */
  setHuman(ctrl) {
    if (!ctrl || ctrl === this.human) return;
    if (this.human) {
      this.human.isHuman = false;
      this.human.charge.active = false;
    }
    this.human = ctrl;
    // Autoplay (QA): the "human" slot is tracked for the camera but driven by AI.
    ctrl.isHuman = !this.autoplay;
    this.hud?.setPlayer(ctrl.p.look);
  }

  /** Q: switch to the teammate best placed for the ball (cycles on repeat presses). */
  switchPlayer() {
    const ball = this.ball.position;
    const mates = this.match.teams.home.players
      .filter((c) => c !== this.human)
      .sort((a, b) => Math.hypot(a.p.position.x - ball.x, a.p.position.z - ball.z) - Math.hypot(b.p.position.x - ball.x, b.p.position.z - ball.z));
    const pick = mates[0];
    if (!pick || this.human?.possession) return;
    this.hintCount.switches += 1;
    this.setHuman(pick);
    this.audio.play('click', { group: 'ui', variance: 0, volume: 0.6 });
  }

  /** Menu: pick a mode, then play it with the saved team / court choices. */
  startMode(modeId) {
    this.modeId = modeId;
    this.saveChoice({ mode: modeId });
    if (modeId === 'tournament') this.tournament = this.newTournament();
    this.startMatch();
  }

  startMatch() {
    this.audio.unlock().catch(() => {});
    this.prepareMatch();
    this.matchLog = this.freshLog();
    this.dailyAnnounced = false;
    this.hints.reset();
    this.score = { home: 0, away: 0 };
    this.timeLeft = this.mode.duration ?? Infinity;
    this.style = 0;
    this.combo = 0;
    this.hud.setCombo(0);
    this.endGamebreaker(true);
    this.gb.meter = 0;
    this.match.giveGo = null;
    this.stats = this.freshStats();
    this.resetPositions();
    this.menus.hideAll();
    this.hud.reset();
    this.hud.show(true);
    this.cameraRig.setMode('play');
    this.cameraRig.snap(this.human.p, this.ball);
    this.paused = false;
    this.countdownStep = -1;
    this.setPhase('countdown');
    this.input.enabled = false;
    this.platform.gameplayStart();
  }

  async restartFromMenu() {
    // From the results screen a tournament moves on (won) or starts over (lost / champions).
    if (this.phase === 'fulltime' && this.modeId === 'tournament' && this.tournament) {
      const won = this.lastResult?.won;
      if (won && this.tournament.round < TOURNAMENT_ROUNDS.length - 1) this.tournament.round += 1;
      else this.tournament = this.newTournament();
    }
    // Natural break between matches: the place for a midgame ad.
    if (this.phase === 'fulltime') {
      this.loop.stop();
      await this.platform.requestMidgameAd();
      this.loop.start();
    }
    this.startMatch();
  }

  quitToMenu() {
    this.paused = false;
    this.audio.resume();
    this.resetPositions();
    this.enterMenu();
  }

  pause(force = false) {
    if (this.paused || this.contextLost) return;
    if (!force && !['countdown', 'playing', 'kickoff', 'goal'].includes(this.phase)) return;
    this.paused = true;
    this.input.releaseAll();
    this.menus.open('pause');
    this.audio.pause();
    this.platform.gameplayStop();
    this.syncTouchUi();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.menus.hideAll();
    this.audio.resume();
    this.platform.gameplayStart();
    this.syncTouchUi();
  }

  // ------------------------------------------------------------- feedback

  isHome(footballer) {
    return footballer?.team === 'home';
  }

  wireFeedback() {
    const ev = this.events;
    ev.on('touch', ({ player, strength, trap }) => {
      if (player === this.human?.p && !trap) this.vfx.dust(this.ball.mesh.position, 0.22);
      this.audio.play('touch', { volume: (player === this.human?.p ? 0.35 : 0.2) + strength * 0.04, at: player.holder.position, cooldown: 0.05 });
    });
    ev.on('control', ({ player, relSpeed, stolenFrom }) => {
      this.audio.play('touch', { volume: 0.5 + relSpeed * 0.05, at: this.ball.mesh.position });
      this.flight.controlTime = this.time;
      if (this.phase !== 'playing') return;
      const home = this.isHome(player);
      // Interception: won a ball the other team had just played or was dribbling.
      const fromPass = this.flight.type === 'pass' && this.flight.team && this.flight.team !== player.team && this.time - this.flight.kickTime < 2;
      if (stolenFrom || fromPass) {
        if (home) {
          this.stats.interceptions += 1;
          this.addStyle(100, stolenFrom ? 'STEAL' : 'INTERCEPTION', new THREE.Vector3(player.position.x, 2.2, player.position.z));
        }
        this.crowd.react(0.3);
      }
      // The other team won the ball: the combo is over.
      if (!home) this.endCombo();
      // One-two: the receiver lays it straight back into the runner's path; control stays with the runner.
      const gg = this.match.giveGo;
      if (gg && (this.time > gg.until || !home || player.ctrl !== gg.receiver)) this.match.giveGo = null;
      if (gg && home && player.ctrl === gg.receiver && this.time <= gg.until) {
        this.match.giveGo = null;
        gg.receiver.requestKick('pass', 0.5, { target: gg.runner, through: true });
        return;
      }
      // Control follows the ball inside the human's team.
      if (home && player.ctrl && player.ctrl !== this.human) this.setHuman(player.ctrl);
    });
    ev.on('chargeStart', () => this.audio.play('charge', { volume: 0.12, variance: 0 }));
    this.wireTricks();
    ev.on('passRequest', ({ player }) => {
      // Pass pressed again right after your own pass: one-two. You keep the
      // runner; the receiver plays it straight back into your run.
      const lp = this.lastPass;
      if (this.phase !== 'playing' || !lp || lp.from.p !== player || !lp.to || this.time - lp.time > 1.4 || this.match.giveGo) return;
      this.match.giveGo = { runner: lp.from, receiver: lp.to, until: this.time + 3.5 };
      this.hud.popup('ONE-TWO', new THREE.Vector3(player.position.x, 2.3, player.position.z), this.camera);
      this.audio.play('click', { group: 'ui', variance: 0, volume: 0.6 });
    });
    ev.on('kick', ({ type, power, player, target, aerial, lob, through }) => {
      const at = this.ball.mesh.position;
      const firstTime = this.flight.controlTime != null && this.time - this.flight.controlTime < 0.55;
      this.flight = { ...this.freshFlight(), kickTime: this.time, power, type, firstTime, aerial, scorerX: player.position.x, team: player.team, kicker: player };
      const home = this.isHome(player);
      if (type === 'pass' && home) this.lastPass = { from: player.ctrl, to: target ?? null, time: this.time };
      if (aerial) {
        const pos = new THREE.Vector3(player.position.x, 2.4, player.position.z);
        if (home) this.addStyle(aerial === 'bicycle' ? 500 : 200, aerial === 'bicycle' ? 'BICYCLE KICK' : 'VOLLEY', pos, true);
        else this.hud.popup(aerial === 'bicycle' ? 'BICYCLE KICK' : 'VOLLEY', pos, this.camera);
        this.hitstop(aerial === 'bicycle' ? 0.12 : 0.06);
        this.crowd.react(0.6);
      }
      if (type === 'pass' && home && (lob || through) && player === this.human?.p) this.hud.trickName(lob ? 'LOB PASS' : 'THROUGH BALL');
      if (type === 'shot') {
        if (home) this.stats.shots += 1;
        else this.stats.awayShots += 1;
        this.audio.play(power > 0.6 ? 'kickHard' : 'kickSoft', { volume: 0.7 + power * 0.5, at });
        this.cameraRig.addTrauma((0.12 + power * 0.28) * (home ? 1 : 0.6));
        this.cameraRig.punchFov(1.5 + power * 4);
        this.vfx.dust(player.footPoint(new THREE.Vector3(), 0.5), 0.6 + power);
        if (power > 0.85 && home) this.hitstop(0.06);
        this.shotTracking = 1.6;
      } else {
        if (home) this.stats.passes += 1;
        this.audio.play('kickSoft', { volume: 0.55, at, rate: 1.15 });
        this.vfx.dust(at, 0.4);
        this.passFocus = target ?? null;
      }
    });
    ev.on('whiff', ({ player }) => {
      if (player === this.human?.p) this.hud.toast('Missed the ball — get closer before you strike', 1.5);
    });
    ev.on('possessionLost', ({ player, reason }) => {
      if (this.phase === 'playing' && player === this.human?.p && reason === 'heavy' && player.speed > 5) this.hud.toast('Heavy touch!', 1);
    });
    ev.on('tackleStart', ({ player, slide }) => {
      this.audio.play('step', { volume: slide ? 0.8 : 0.5, rate: slide ? 0.55 : 0.8, at: player.holder.position });
      if (slide) this.vfx.dust(player.footPoint(new THREE.Vector3(), 0.6), 1.2);
    });
    ev.on('tackle', ({ tackler, success, victim, slide }) => {
      if (!success) return;
      if (slide && victim && this.phase === 'playing') this.commentary.say('slide', { n: tackler.name }, { delay: 0.2 });
      const at = this.ball.mesh.position;
      this.audio.play('kickSoft', { volume: 0.7, rate: 0.85, at });
      this.vfx.dust(at, 0.8);
      if (victim) {
        this.cameraRig.addTrauma(0.22);
        this.crowd.react(0.35);
        if (this.isHome(tackler)) {
          this.stats.tackles += 1;
          this.addStyle(slide ? 250 : 150, slide ? 'SLIDE TACKLE' : 'TACKLE', new THREE.Vector3(tackler.position.x, 2.2, tackler.position.z));
        }
      }
    });
    ev.on('save', ({ keeper, type }) => {
      if (type === 'claim') return;
      if (keeper.team === 'away') {
        this.stats.saves += 1;
        this.stats.onTarget += 1;
      }
      this.audio.play('ooh', { group: 'crowd', volume: 0.9 });
      this.audio.play(type === 'catch' ? 'touch' : 'kickSoft', { volume: 0.9, at: this.ball.mesh.position });
      this.crowd.react(0.55);
      this.cameraRig.addTrauma(0.2);
      this.hud.popup(type === 'catch' ? 'SAVED!' : 'PARRIED!', new THREE.Vector3(keeper.position.x, 2.4, keeper.position.z), this.camera, { big: true });
      if (this.phase === 'playing') this.commentary.say(type === 'catch' ? 'save' : 'parry', { k: keeper.name }, { priority: 2, delay: 0.3 });
    });
    ev.on('keeperDive', () => this.audio.play('step', { volume: 0.5, rate: 0.7 }));
    ev.on('keeperThrow', () => this.audio.play('kickSoft', { volume: 0.35, rate: 1.3 }));
  }

  // ------------------------------------------------------------- freestyle

  wireTricks() {
    this.combo = 0;
    const ev = this.events;
    ev.on('trickDenied', ({ reason }) => {
      if (reason === 'noball' && ['playing', 'lobby'].includes(this.phase)) this.hud.toast('Skills need the ball at your feet', 1.2);
    });
    ev.on('trickStart', ({ player, kind, label, byHuman }) => {
      // Name the move as it starts, so the input always gets an answer.
      if (byHuman && ['playing', 'lobby'].includes(this.phase)) this.hud.trickName(label);
      this.audio.play('swish', { volume: player === this.human?.p ? 0.6 : 0.35, at: player.holder.position, variance: 0.12 });
      // Fake shot near goal: the keeper buys it.
      if (kind === 'fakeshot') {
        const opp = this.match.teams[this.match.opponent(player.team)].keeper;
        if (Math.abs(player.position.x - opp.goalX) < 13) opp.bite((this.rng() < 0.5 ? -1 : 1) * 0.8, this.time);
      }
    });
    ev.on('trickTouch', ({ player, lift }) => this.audio.play(lift ? 'kickSoft' : 'touch', { volume: 0.45, rate: lift ? 1.3 : 1, at: player.holder.position }));
    ev.on('fooled', ({ player }) => {
      this.crowd.react(0.35);
      if (this.isHome(player)) this.cameraRig.addTrauma(0.06);
    });
    ev.on('trick', (e) => this.onTrick(e));
  }

  onTrick({ player, label, points, outcome, solo, kind, byHuman, victim }) {
    const at = new THREE.Vector3(player.position.x, 2.3, player.position.z);
    const home = this.isHome(player);
    if (this.phase === 'lobby') {
      if (byHuman && outcome === 'success') this.hud.popup(label, at, this.camera);
      return;
    }
    if (this.phase !== 'playing') return;
    if (outcome === 'success' && !solo && victim) {
      const v = { n: player.name, v: victim.name };
      if (kind === 'nutmeg') this.commentary.say('nutmeg', v, { priority: 2 });
      else if (kind === 'rainbow' || kind === 'sombrero') this.commentary.say('lift', v, { priority: 2 });
      else if (home && this.combo >= 1) this.commentary.say('skins', v);
    }
    if (!home) {
      // AI opponents' moves: crowd reaction only.
      if (outcome === 'success' && !solo) {
        this.hud.popup(label, at, this.camera);
        this.crowd.react(0.3);
      }
      return;
    }
    if (outcome === 'fail' || outcome === 'lost') {
      if (byHuman) {
        this.stats.failedTricks += 1;
        this.hud.popup(outcome === 'fail' ? 'FAILED!' : 'LOST IT', at, this.camera);
        this.audio.play('fail', { volume: 0.5, variance: 0.05 });
      }
      this.endCombo();
      return;
    }
    if (solo || !points) {
      // No defender to beat: a small showboat bonus, no combo.
      if (byHuman && points) this.addStyle(Math.round(points * 0.2 / 10) * 10, label, at);
      else if (byHuman) this.hud.popup(label, at, this.camera);
      return;
    }
    this.combo += 1;
    const mult = Math.min(5, this.combo);
    const pts = points * mult;
    this.stats.tricks += 1;
    if (kind === 'nutmeg') this.stats.nutmegs += 1;
    this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo);
    this.addStyle(pts, label, at, kind === 'nutmeg' || kind === 'rainbow');
    if (this.combo >= 2) {
      setTimeout(() => this.hud.popup(`COMBO x${this.combo}`, at.clone().add(new THREE.Vector3(0, 0.6, 0)), this.camera, { big: true }), 220);
    }
    this.hud.setCombo(this.combo);
    this.audio.play('combo', { group: 'ui', volume: 0.5, rate: 1 + Math.min(4, this.combo - 1) * 0.12, variance: 0 });
    this.crowd.react(Math.min(0.9, 0.35 + this.combo * 0.1));
  }

  endCombo() {
    if (this.combo >= 2) this.hud.toast(`Combo x${this.combo} ended`, 1.2);
    this.combo = 0;
    this.hud.setCombo(0);
  }

  onContact(a, b) {
    const other = a?.type === 'ball' ? b : b?.type === 'ball' ? a : null;
    if (!other) return;
    const v = this.ball.velocity;
    const speed = v.length();
    const at = this.ball.position;
    if (speed < 1.2 && other.type !== 'player') return;
    const vol = Math.min(1, speed / 18);
    switch (other.type) {
      case 'ground':
        if (Math.abs(v.y) > 1.2) this.audio.play('bounce', { volume: 0.25 + vol * 0.6, at, cooldown: 0.06 });
        break;
      case 'board':
        this.audio.play('board', { volume: 0.3 + vol * 0.8, at });
        if (this.flight.kickTime > 0) this.flight.bank = true;
        if (speed > 9) this.cameraRig.addTrauma(0.08);
        break;
      case 'fence':
        this.audio.play('fence', { volume: 0.25 + vol * 0.85, at, cooldown: 0.08 });
        if (this.flight.kickTime > 0) this.flight.bank = true;
        if (speed > 10) {
          this.vfx.sparks(at, 6);
          this.cameraRig.addTrauma(0.1);
        }
        this.checkNearMiss(at);
        break;
      case 'post':
        this.audio.play('post', { volume: 0.4 + vol * 0.7, at });
        this.flight.post = true;
        if (this.flight.type === 'shot' && this.phase === 'playing' && Math.abs(at.x) > COURT.halfLength - 1) {
          const defending = Math.sign(at.x) === Math.sign(this.match.ownGoalX('home')) ? 'home' : 'away';
          this.commentary.say('post', { t: TEAMS[defending].name }, { priority: 2, delay: 0.2 });
        }
        this.vfx.sparks(at, 14);
        this.cameraRig.addTrauma(0.25);
        if (Math.abs(at.x) > COURT.halfLength - 1) {
          this.crowd.react(0.6);
          this.audio.play('ooh', { group: 'crowd', volume: 1 });
        }
        break;
      case 'net':
        this.audio.play('net', { volume: 0.4 + vol * 0.6, at, cooldown: 0.2 });
        break;
      case 'player': {
        this.audio.play('touch', { volume: 0.3 + vol * 0.6, at, cooldown: 0.08 });
        // A defender's body in the way of a shot.
        const who = other.who;
        if (this.flight.type === 'shot' && who && who.team !== this.flight.team && speed > 8 && !this.flight.blocked) {
          this.flight.blocked = true;
          this.hud.popup('BLOCKED!', new THREE.Vector3(who.position.x, 2.2, who.position.z), this.camera);
          if (this.isHome(who)) this.addStyle(100, 'BLOCK', new THREE.Vector3(who.position.x, 1.8, who.position.z));
        }
        break;
      }
      default:
        break;
    }
  }

  checkNearMiss(at) {
    const f = this.flight;
    if (f.type !== 'shot' || f.nearMissed || this.phase !== 'playing') return;
    if (Math.abs(at.x) > COURT.halfLength - 0.5 && Math.abs(at.z) < COURT.goalHalfWidth + 1.4 && at.y < COURT.goalHeight + 1.4) {
      f.nearMissed = true;
      this.crowd.react(0.5);
      this.audio.play('ooh', { group: 'crowd', volume: 0.8 });
      this.hud.popup('SO CLOSE!', new THREE.Vector3(at.x, 2.2, at.z), this.camera);
    }
  }

  hitstop(seconds) {
    if (this.reducedMotion) return;
    this.hitstopTime = Math.max(this.hitstopTime ?? 0, seconds);
  }

  addStyle(points, label, at, big = false) {
    this.style += points;
    this.hud.popup(`${label} +${points}`, at, this.camera, { big });
    // Style Challenge: reaching the target wins on the spot (after the goal, if one is being celebrated).
    const goal = this.mode.styleGoal;
    if (goal && this.style >= goal && !this.matchOver && ['playing', 'goal'].includes(this.phase)) {
      this.matchOver = true;
      if (this.phase === 'playing') this.fullTime();
    }
    // Style fills the Gamebreaker meter (not while one is running).
    if (this.gb.active <= 0) {
      const was = this.gb.meter;
      this.gb.meter = Math.min(1, was + points / GAMEBREAKER.cost);
      if (was < 1 && this.gb.meter >= 1) {
        this.hud.toast(this.touchUi ? 'GAMEBREAKER ready — tap GB' : 'GAMEBREAKER ready — press H', 2.4);
        this.audio.play('combo', { group: 'ui', volume: 0.6, rate: 1.5, variance: 0 });
      }
    }
  }

  // ----------------------------------------------------------- gamebreaker

  activateGamebreaker() {
    if (this.gb.meter < 1 || this.gb.active > 0 || this.phase !== 'playing') return;
    this.gb.meter = 0;
    this.gb.active = GAMEBREAKER.duration;
    for (const c of this.match.teams.home.players) c.shotBoost = GAMEBREAKER.shotBoost;
    this.match.teams.away.keeper.debuff = GAMEBREAKER.keeperPenalty;
    document.getElementById('app').classList.add('gb-on');
    this.hud.banner('GAMEBREAKER!', 'Shoot — the keeper is beaten', { seconds: 1.6 });
    this.slowMo = 0.5;
    this.cameraRig.addTrauma(0.3);
    this.crowd.react(1);
    this.audio.play('cheer', { group: 'crowd', volume: 0.9 });
    this.audio.play('whistle', { volume: 0.25, rate: 1.6 });
  }

  endGamebreaker(silent = false) {
    this.gb ??= { meter: 0, active: 0 };
    if (this.gb.active > 0 && !silent) this.hud.toast('Gamebreaker over', 1.2);
    this.gb.active = 0;
    for (const c of this.match.teams.home.players) c.shotBoost = 1;
    this.match.teams.away.keeper.debuff = 0;
    document.getElementById('app')?.classList.remove('gb-on');
  }

  // ------------------------------------------------------------- simulation

  fixedUpdate(dt) {
    const it = this.stepIntents ?? NEUTRAL_INTENTS;
    const lobby = this.phase === 'lobby';
    const active = this.phase === 'playing' || (lobby && !this.lobbyMenu);
    if (this.phase === 'menu') {
      for (const f of this.footballers) {
        f.beginStep();
        f.commitStep();
      }
      this.ball.preStep(dt);
      return;
    }
    if (active && !lobby && it.switchPressed) this.switchPlayer();
    if (active && !lobby && it.specialPressed) this.activateGamebreaker();
    if (active && this.gb.active > 0) {
      this.gb.active -= dt;
      if (this.gb.active <= 0) this.endGamebreaker();
    }
    if (active && !lobby) {
      this.match.teams.home.ai.update(dt, this.time);
      this.match.teams.away.ai.update(dt, this.time);
    }
    if (this.phase === 'goal') {
      this.updateCelebration(dt);
    } else {
      for (const c of this.match.allOutfield()) {
        c.frozen = !active;
        const intents = !active ? NEUTRAL_INTENTS : c.isHuman ? it : c.aiIntents ?? NEUTRAL_INTENTS;
        c.update(dt, intents, this.cameraRig.yaw, this.time);
      }
    }
    for (const t of Object.values(this.match.teams)) if (!t.keeper.benched) t.keeper.update(dt, this.time);
    this.separateAll();
    this.ball.preStep(dt);
    // Edge-triggered intents only fire on the first sub-step of a frame.
    if (this.stepIntents && this.stepIntents !== NEUTRAL_INTENTS) {
      this.stepIntents = {
        ...this.stepIntents,
        shootPressed: false,
        shootReleased: false,
        passPressed: false,
        passReleased: false,
        skillPressed: false,
        skill2Pressed: false,
        specialPressed: false,
        switchPressed: false,
        tacklePressed: false,
      };
    }
  }

  /** Bodies never overlap: pairwise circle separation (keepers mid-dive excluded). */
  separateAll() {
    const fs = this.footballers;
    const min = 0.62;
    for (let i = 0; i < fs.length; i += 1) {
      for (let j = i + 1; j < fs.length; j += 1) {
        const a = fs[i];
        const b = fs[j];
        if (Math.abs(a.roll) > 0.2 || Math.abs(b.roll) > 0.2) continue;
        // A nutmeg / rainbow victim is slipped past, not bumped into.
        if ((a.ctrl && a.ctrl.ghostUntil > this.time) || (b.ctrl && b.ctrl.ghostUntil > this.time)) continue;
        const dx = a.position.x - b.position.x;
        const dz = a.position.z - b.position.z;
        const d = Math.hypot(dx, dz);
        if (d < min && d > 1e-4) {
          const push = ((min - d) / d) * 0.5;
          a.position.x += dx * push;
          a.position.z += dz * push;
          b.position.x -= dx * push;
          b.position.z -= dz * push;
        }
      }
    }
  }

  postFixed(dt) {
    this.ball.postStep();
    this.time += dt;
    if (this.phase === 'playing' || this.phase === 'goal') this.checkGoal();
    else if (this.phase === 'lobby') this.checkLobbyGoal();
    this.checkStuckBall(dt);
  }

  checkGoal() {
    if (this.ball.inGoal) return;
    const p = this.ball.position;
    const line = COURT.halfLength + BALL.radius;
    if (Math.abs(p.x) < line || Math.abs(p.z) > COURT.goalHalfWidth || p.y > COURT.goalHeight) return;
    if (this.phase !== 'playing') return;
    this.ball.inGoal = true;
    // Home attacks -X, away attacks +X.
    this.onGoal(p.x < 0 ? 'home' : 'away');
  }

  checkStuckBall(dt) {
    const p = this.ball.position;
    const v = this.ball.velocity;
    if (!this.ball.heldBy && p.y > 1.0 && v.length() < 0.4) {
      this.stuckTime += dt;
      if (this.stuckTime > 1.2) {
        this.stuckTime = 0;
        this.ball.kick(new THREE.Vector3(-Math.sign(p.x) * 2.5, 1.5, -Math.sign(p.z) * 0.5), null, null, this.time);
      }
    } else this.stuckTime = 0;
    if (Math.abs(p.x) > COURT.halfLength + COURT.goalDepth + 1.5 || Math.abs(p.z) > COURT.halfWidth + 1.5 || p.y < -1) {
      this.ball.placeAt(0, 1.5, 0);
    }
  }

  onGoal(team) {
    this.score[team] += 1;
    const m = this.mode;
    if (this.goldenGoal || (m.target && this.score[team] >= m.target)) this.matchOver = true;
    if (team === 'home' && this.flight.aerial === 'bicycle' && this.ball.lastTouch?.team === 'home') this.stats.bicycleGoals += 1;
    const home = team === 'home';
    const at = this.ball.position.clone();
    this.lastGoalX = Math.sign(at.x) * COURT.halfLength;
    this.events.emit('goal', { team, flight: { ...this.flight, kicker: undefined }, lastTouch: this.ball.lastTouch?.look?.name, lastTouchTeam: this.ball.lastTouch?.team, lastTouchKeeper: !this.ball.lastTouch?.ctrl, at: { x: at.x, y: at.y, z: at.z }, since: this.time - this.flight.kickTime });
    this.setPhase('goal');
    this.input.enabled = false;
    this.slowMo = 1.0;
    this.kickoffTeam = home ? 'away' : 'home';
    this.audio.play('cheer', { group: 'crowd', volume: home ? 1 : 0.55, variance: 0 });
    this.audio.play('whistle', { volume: 0.5, variance: 0 });
    this.audio.play('net', { volume: 1, at });
    this.audio.setLoopIntensity('crowdBed', home ? 2.2 : 1.4);
    this.crowd.react(home ? 1 : 0.45);
    this.cameraRig.addTrauma(home ? 0.45 : 0.25);
    this.cameraRig.punchFov(6);
    this.postfx.pulse(home ? 0.5 : 0.2);
    const colors = home ? ['#f6c915', '#1f8a4c', '#1d4fa3', '#ffffff'] : ['#c8102e', '#141414', '#ffffff'];
    this.vfx.confetti(new THREE.Vector3(Math.sign(at.x) * (COURT.halfLength + 0.4), 0.6, 0), colors);
    if (home) this.vfx.confetti(new THREE.Vector3(at.x * 0.7, 3, COURT.halfWidth + 1.5), colors);
    if (home) this.platform.happytime();
    this.match.owner = null;

    // Scorer: last touch if it was the scoring team, otherwise (own goal) their nearest player.
    const last = this.ball.lastTouch;
    let scorer = last?.ctrl && last.team === team ? last : null;
    const ownGoal = !scorer && last && last.team && last.team !== team;
    if (!scorer) scorer = this.match.closest(team, at)?.p ?? null;
    const concedingKeeper = this.match.teams[this.match.opponent(team)].keeper;
    concedingKeeper.concede();

    for (const c of this.match.allOutfield()) {
      c.frozen = true;
      c.charge.active = false;
      c.p.anim.stopAll();
      if (c.team !== team) c.p.anim.setOverlay('Dejected', { fade: 0.4 });
    }
    // A celebration per goal: the airplane run, a knee slide, or a standing one to the camera.
    const kinds = ['airplane', 'slide', 'fist', 'dance', 'jump', 'airplane', 'slide'];
    let kind = kinds[Math.floor(this.rng() * kinds.length)];
    // Your side celebrates your way, once you have unlocked one.
    const own = this.progress.data.celebration;
    if (team === 'home' && own && own !== 'random') kind = own;
    const clip = { airplane: 'Celebrate_Airplane', slide: 'Celebrate_KneeSlide', fist: 'Celebrate_FistPump', dance: 'Dance_Loop', jump: 'Jump_Loop' }[kind];
    if (scorer) {
      scorer.anim.stopAll();
      scorer.anim.setOverlay(clip, { fade: kind === 'slide' ? 0.15 : 0.25 });
    }
    this.celebration = { scorer, kind, turn: (Math.sign(scorer?.position.z ?? 1) || 1) * 0.9 };
    this.cameraRig.setMode('goal', scorer ?? this.human.p);

    const scoreLine = `${TEAMS.home.short} ${this.score.home} - ${this.score.away} ${TEAMS.away.short}`;
    this.commentGoal(team, scorer, ownGoal, at);
    if (home) {
      this.stats.goals += 1;
      this.stats.onTarget += 1;
      const f = this.flight;
      const pos = new THREE.Vector3(at.x, 2.4, at.z);
      this.addStyle(1000, ownGoal ? 'OWN GOAL' : 'GOAL', pos, true);
      const bonus = [];
      if (!ownGoal) {
        if (f.power > 0.85) bonus.push([500, 'ROCKET']);
        if (at.y > 1.35 && Math.abs(at.z) > COURT.goalHalfWidth * 0.55) bonus.push([500, 'TOP BINS']);
        if (f.post) bonus.push([300, 'OFF THE POST']);
        if (f.bank) bonus.push([400, 'WALL BANK']);
        if (f.firstTime) bonus.push([250, 'FIRST TIME']);
        if (f.aerial === 'volley') bonus.push([700, 'VOLLEY']);
        if (f.aerial === 'bicycle') bonus.push([1500, 'BICYCLE KICK']);
        if (this.gb.active > 0 && team === 'home') bonus.push([GAMEBREAKER.goalBonus, 'GAMEBREAKER']);
        if (f.scorerX != null && Math.abs(f.scorerX - Math.sign(at.x) * COURT.halfLength) > 13) bonus.push([600, 'FROM DISTANCE']);
      }
      bonus.forEach(([pts, label], i) => {
        setTimeout(() => this.addStyle(pts, label, pos.clone().add(new THREE.Vector3(0, -0.5 - i * 0.45, 0))), 350 + i * 260);
      });
      // A goal at the end of a trick combo cashes in a style bonus.
      if (this.combo >= 2) {
        const bonusPts = 250 * this.combo;
        setTimeout(() => this.addStyle(bonusPts, 'STYLE BONUS', pos.clone().add(new THREE.Vector3(0, 0.7, 0)), true), 200);
      }
      this.combo = 0;
      this.hud.setCombo(0);
      this.hud.banner('GOOOL!', `${scorer?.look.name ?? ''} • ${scoreLine}`);
    } else {
      this.stats.conceded += 1;
      this.hud.banner(ownGoal ? 'OWN GOAL' : 'GOAL', `${TEAMS.away.name} • ${scoreLine}`);
    }
  }

  /** The commentary line for a goal: the most telling thing about it. */
  commentGoal(team, scorer, ownGoal, at) {
    const f = this.flight;
    const name = scorer?.look?.name ?? '';
    const key = `${team}:${name}`;
    const goals = ownGoal ? 0 : (this.goalsBy?.get(key) ?? 0) + 1;
    this.goalsBy?.set(key, goals);
    const us = this.score[team];
    const them = this.score[this.match.opponent(team)];
    const far = f.scorerX != null && Math.abs(f.scorerX - Math.sign(at.x) * COURT.halfLength) > 13;
    let kind;
    if (this.goldenGoal) kind = 'golden';
    else if (ownGoal) kind = 'ownGoal';
    else if (goals === 3) kind = 'hattrick';
    else if (f.aerial === 'bicycle') kind = 'bicycle';
    else if (this.mode.duration && this.timeLeft < 20 && us - them <= 1) kind = 'late';
    else if (far) kind = 'distance';
    else if (f.aerial === 'volley') kind = 'volley';
    else if (us + them === 1) kind = 'opener';
    else if (us === them) kind = 'level';
    else if (us - them === 1) kind = 'lead';
    else if (us > them) kind = 'extend';
    else kind = 'pullBack';
    const n = ownGoal ? (this.ball.lastTouch?.look?.name ?? '') : name;
    this.commentary.say(kind, { n, t: TEAMS[team].name, s: `${Math.max(us, them)}-${Math.min(us, them)}` }, { priority: 3, delay: 2.5 }); // after the GOAL banner
  }

  updateCelebration(dt) {
    const c = this.celebration;
    for (const ctrl of this.match.allOutfield()) {
      const p = ctrl.p;
      p.beginStep();
      if (c?.scorer === p && c.kind !== 'airplane') {
        p.speed = 0;
        const f = p.facing(new THREE.Vector3());
        if (c.kind === 'slide') {
          // Down on the knees and sliding to a stop.
          const v = Math.max(0, 5.5 - this.phaseTime * 4.2);
          p.position.addScaledVector(f, v * dt);
        } else {
          // Standing celebrations turn to the camera.
          const cam = this.camera.position;
          const want = Math.atan2(cam.x - p.position.x, cam.z - p.position.z);
          const d = Math.atan2(Math.sin(want - p.heading), Math.cos(want - p.heading));
          p.heading += THREE.MathUtils.clamp(d, -4 * dt, 4 * dt);
        }
        p.position.x = THREE.MathUtils.clamp(p.position.x, -COURT.halfLength + 0.4, COURT.halfLength - 0.4);
        p.position.z = THREE.MathUtils.clamp(p.position.z, -COURT.halfWidth + 0.4, COURT.halfWidth - 0.4);
      } else if (c?.scorer === p) {
        // Run arcs at the celebration clip's natural jog speed: feet stay planted.
        const speed = this.lib.locomotion.Jog_Fwd_Loop.natural;
        p.speed = 0; // locomotion layer is replaced by the celebration overlay
        const f = p.facing(new THREE.Vector3());
        const nx = p.position.x + f.x * 1.5;
        const nz = p.position.z + f.z * 1.5;
        const nearWall = Math.abs(nx) > COURT.halfLength - 1.2 || Math.abs(nz) > COURT.halfWidth - 1.2;
        p.heading += (nearWall ? 2.6 * Math.sign(c.turn) : c.turn) * dt;
        p.position.addScaledVector(p.facing(f), speed * dt);
        p.position.x = THREE.MathUtils.clamp(p.position.x, -COURT.halfLength + 0.4, COURT.halfLength - 0.4);
        p.position.z = THREE.MathUtils.clamp(p.position.z, -COURT.halfWidth + 0.4, COURT.halfWidth - 0.4);
      } else {
        p.speed = Math.max(0, p.speed - 12 * dt);
        p.position.addScaledVector(p.facing(new THREE.Vector3()), p.speed * dt);
      }
      p.setGhost(true);
      p.commitStep();
    }
  }

  // ------------------------------------------------------------- frame

  /** update() wrapped with CPU timing for the perf monitor / benchmark. */
  timedUpdate(dt) {
    const t0 = performance.now();
    this.update(dt);
    const cpu = performance.now() - t0;
    this.perf.frame(cpu);
    // Wall-clock frame time (the game delta is clamped, so it cannot show hitches).
    this.perf.sample(this.perf.lastWallMs, cpu);
    if (this.benchmarkPending && this.phase === 'lobby' && this.frame > 10) this.startBenchmark();
    if (this.bench && performance.now() - this.bench.t0 > 20000) this.finishBenchmark();
  }

  /** ?bench: 20 s of AI-vs-AI play with the full scene, then a summary card. */
  startBenchmark() {
    this.benchmarkPending = false;
    this.autoplay = true;
    this.skipReplays = true;
    this.startMatch();
    this.human.isHuman = false;
    this.phaseTime = MATCH.countdown + 0.01;
    this.countdownStep = MATCH.countdown;
    this.setPhase('playing');
    this.hud.hideBanner();
    this.bench = { t0: performance.now() };
    this.perfChecked = true; // no auto-downgrade while measuring
    this.perf.startRun();
    this.perf.toggle(true);
  }

  finishBenchmark() {
    const result = this.perf.endRun({ quality: this.settings.quality, canvas: `${this.canvas.width}x${this.canvas.height}` });
    this.bench = null;
    this.autoplay = false;
    this.human.isHuman = true;
    this.quitToMenu();
    window.__RUA10_BENCH__ = result;
    const box = document.createElement('pre');
    box.id = 'bench-result';
    box.textContent = `BENCHMARK (20 s, ${result.quality})\n${JSON.stringify(result, null, 2)}\n\nClick to copy.`;
    box.addEventListener('click', () => navigator.clipboard?.writeText(JSON.stringify(result)).catch(() => {}));
    document.getElementById('app').appendChild(box);
  }

  /** Loop errors: keep playing through a one-off, stop cleanly if it repeats every frame. */
  onLoopError(err) {
    this.loopErrors = (this.loopErrors ?? 0) + 1;
    if (this.loopErrors === 1) console.error('[game] frame error', err);
    if (this.loopErrors > 30) {
      this.loop.stop();
      this.menus.fatal('The game hit an unexpected error. Please reload the page.');
    }
  }

  update(dt) {
    this.frame += 1;
    this.loopErrors = 0;
    this.lastDt = dt;
    if (resizeRenderer(this.renderer, this.camera, this.quality.dpr)) this.postfx.resize();
    this.vfx.setPixelScale(this.renderer.domElement.height, this.camera.fov);
    const it = this.input.poll();

    if (it.pausePressed) {
      if (this.phase === 'lobby') this.lobbyEscape();
      else if (this.paused) this.resume();
      else this.pause();
    }
    if (this.pausedForScreenshot || this.paused) {
      this.publishDiagnostics();
      return;
    }
    if (this.phase === 'lobby' && !this.lobbyMenu) this.updateLobbyNudge(dt);
    if (it.anyPressed) this.audio.unlock().catch(() => {});
    this.phaseTime += dt;
    this.updatePhase(dt, it);


    let scale = 1;
    if (this.slowMo > 0) {
      this.slowMo -= dt;
      scale = 0.35;
    }
    if (this.hitstopTime > 0) {
      this.hitstopTime -= dt;
      scale = Math.min(scale, 0.08);
    }
    if (this.phase === 'replay') {
      this.updateReplay(dt, it.anyPressed);
      this.crowd.update(this.reducedMotion ? 0 : dt);
      this.festoons.update(performance.now() / 1000);
      this.vfx.update(dt, this.ball, this.camera);
      this.hud.update(dt, this.hudState());
      this.publishDiagnostics();
      return;
    }

    this.stepIntents = it;
    const alpha = this.physics.update(dt * scale);
    this.stepIntents = null;

    this.syncVisuals(alpha, dt * scale);
    this.recordReplay(dt);
    this.crowd.update(this.reducedMotion ? 0 : dt);
    // The court's music swells with the crowd's excitement.
    this.audio.setMusicIntensity(0.85 + this.crowd.excitement * 1.4);
    this.audio.update(dt);
    this.festoons.update(this.reducedMotion ? 0 : performance.now() / 1000);
    if (this.shotTracking > 0) this.shotTracking -= dt;
    if (this.cameraRig.mode === 'menu') this.updateMenuCamera(dt);
    else this.cameraRig.update(dt, { player: this.human.p, ball: this.ball, shotTracking: this.shotTracking > 0 && this.phase === 'playing' });
    this.vfx.update(dt * scale, this.ball, this.camera);
    this.court.nearFenceMaterial.opacity = this.cameraRig.mode === 'goal' ? 0.15 : 0.32;
    const pt = this.match.passTarget;
    const showTarget = pt && pt.ctrl.team === 'home' && !this.match.owner && this.time - pt.time < 1.5 ? pt.ctrl : null;
    this.indicators.update(dt, this.human, showTarget, ['playing', 'countdown', 'kickoff'].includes(this.phase));

    this.hud.update(dt, this.hudState());
    this.updateAimMarker(dt);
    this.updateTouchContext();
    if (!this.autoplay && !this.pausedForScreenshot) this.hints.update(dt, this.hintState(dt), this.touchUi);
    this.commentary.update(dt);
    if (!this.pausedForScreenshot) this.watchPerformance(dt);
    this.publishDiagnostics();
  }

  recordReplay(dt) {
    if (this.phase === 'playing' || (this.phase === 'goal' && this.phaseTime < 0.8)) this.replay.record(dt);
  }

  /** Restart a one-shot CSS animation class on an element. */
  retrigger(id, cls = 'go') {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  startReplay() {
    this.setPhase('replay');
    this.hud.hideBanner();
    const scorer = this.celebration?.scorer ?? null;
    document.getElementById('replay-name').textContent = scorer ? `${scorer.look.number ?? ''} ${scorer.look.name}`.trim() : '';
    document.getElementById('letterbox').classList.remove('hidden');
    document.getElementById('hud').classList.add('replay');
    document.getElementById('app').classList.add('replay-on');
    this.retrigger('stinger');
    this.audio.play('swish', { group: 'ui', volume: 0.5, rate: 0.8, variance: 0 });
    this.replay.start(this.lastGoalX ?? -COURT.halfLength, {
      scorer,
      // Hard broadcast cuts get a quick white flash; the strike itself a whoosh.
      onCut: (seg) => {
        this.retrigger('replay-flash');
        if (seg === 3) this.audio.play('swish', { group: 'ui', volume: 0.35, rate: 1.2, variance: 0 });
      },
    });
    this.replayEnding = 0;
  }

  /** Advance the instant replay; any input skips it. The stinger sweeps over the hand-back. */
  updateReplay(dt, skip) {
    if (this.replayEnding > 0) {
      this.replayEnding -= dt;
      this.replay.update(dt);
      if (this.replayEnding <= 0) this.endReplay();
      return;
    }
    const running = this.replay.update(dt);
    if (!running || (skip && this.phaseTime > 0.4)) {
      // Cut to kickoff behind the stinger's full-screen band (it covers the screen at ~0.2 s).
      this.retrigger('stinger');
      this.replayEnding = this.reducedMotion ? 0.01 : 0.22;
    }
  }

  endReplay() {
    this.replay.stop();
    this.replayEnding = 0;
    document.getElementById('letterbox').classList.add('hidden');
    document.getElementById('hud').classList.remove('replay');
    document.getElementById('app').classList.remove('replay-on');
    this.beginKickoff();
  }

  beginKickoff() {
    if (this.matchOver) {
      this.fullTime();
      return;
    }
    this.audio.setLoopIntensity('crowdBed', 1);
    this.replay.clear();
    this.resetPositions(this.kickoffTeam ?? 'home');
    this.cameraRig.setMode('play');
    this.cameraRig.snap(this.human.p, this.ball);
    this.setPhase('kickoff');
    this.hud.banner('READY', this.kickoffTeam === 'away' ? `${TEAMS.away.name} kick off` : '', { seconds: 0.8, count: true });
  }

  syncVisuals(alpha, animDt) {
    this.ball.syncVisual(alpha);
    for (const f of this.footballers) f.syncVisual(alpha, animDt);
  }

  /** One-time automatic downgrade when the first seconds of play run slowly. */
  watchPerformance(dt) {
    if (this.perfChecked || this.phase !== 'playing' || this.settings.quality === 'low') return;
    this.perfSamples = (this.perfSamples ?? 0) + 1;
    this.perfTime = (this.perfTime ?? 0) + dt;
    if (this.perfTime < 4) return;
    this.perfChecked = true;
    const avg = this.perfTime / this.perfSamples;
    if (avg > 1 / 28) {
      this.setSetting('quality', 'low');
      this.hud.toast('Graphics set to LOW for smoother play (change in Settings)', 3);
    }
  }

  hudState() {
    const h = this.human;
    return {
      score: this.score,
      timeLeft: this.timeLeft,
      style: this.style,
      stamina: h.stamina,
      possession: h.possession,
      charge: h.chargeLevel,
      clockText: this.goldenGoal ? 'GOLDEN' : this.mode.duration == null ? `FIRST TO ${this.mode.target}` : null,
      styleGoal: this.mode.styleGoal ?? null,
      gb: this.gb.active > 0 ? this.gb.active / GAMEBREAKER.duration : this.gb.meter,
      gbActive: this.gb.active > 0,
      phase: this.phase,
      screenPos: this.screenPos(h.p.holder.position, 1.9),
    };
  }

  updatePhase(dt) {
    switch (this.phase) {
      case 'countdown': {
        const step = Math.floor(this.phaseTime);
        if (step !== this.countdownStep) {
          this.countdownStep = step;
          const left = MATCH.countdown - step;
          if (left > 0) {
            this.hud.banner(String(left), '', { seconds: 0.95, count: true });
            this.audio.play('beep', { group: 'ui', variance: 0 });
          } else {
            this.hud.banner(this.venueId === 'brazil' ? 'JOGA!' : 'GO!', this.modeTagline(), { seconds: 1.3 });
            this.audio.play('beepGo', { group: 'ui', variance: 0 });
            this.audio.play('whistle', { variance: 0 });
            this.setPhase('playing');
            this.input.enabled = true;
          }
        }
        break;
      }
      case 'playing': {
        const before = this.timeLeft;
        this.timeLeft -= dt;
        if (before > 60 && this.timeLeft <= 60 && this.mode.duration > 90) {
          const h = this.score.home;
          const a = this.score.away;
          this.commentary.say('minute', { s: h === a ? `${h}-${a}` : `${Math.max(h, a)}-${Math.min(h, a)} ${h > a ? TEAMS.home.short : TEAMS.away.short}` });
        }
        if (this.timeLeft <= 0) {
          this.timeLeft = 0;
          if (this.mode.id === 'tournament' && this.score.home === this.score.away) {
            // Knockout: no draws. Next goal wins.
            this.goldenGoal = true;
            this.timeLeft = Infinity;
            this.hud.banner('NEXT GOAL WINS', 'Golden goal', { seconds: 2 });
            this.audio.play('whistle', { variance: 0 });
          } else this.fullTime();
        }
        break;
      }
      case 'goal':
        if (this.phaseTime >= MATCH.goalCelebration) {
          if (this.replay.available && !this.skipReplays) this.startReplay();
          else this.beginKickoff();
        }
        break;
      case 'kickoff':
        if (this.phaseTime >= MATCH.kickoffCountdown) {
          this.audio.play('whistle', { variance: 0 });
          this.hud.banner('GO!', '', { seconds: 0.7, count: true });
          this.setPhase('playing');
          this.input.enabled = true;
        }
        break;
      case 'fulltime':
        if (this.phaseTime > 2.2 && !this.resultsShown) {
          this.resultsShown = true;
          this.showResults();
        }
        break;
      default:
        break;
    }
  }

  fullTime() {
    this.setPhase('fulltime');
    this.resultsShown = false;
    this.input.enabled = false;
    for (const c of this.match.allOutfield()) c.frozen = true;
    this.audio.play('whistleLong', { variance: 0 });
    this.endGamebreaker(true);
    const m = this.mode;
    const won = m.styleGoal ? this.style >= m.styleGoal : this.score.home > this.score.away;
    const draw = !m.styleGoal && this.score.home === this.score.away;
    const final = m.id === 'tournament' && this.tournament?.round === TOURNAMENT_ROUNDS.length - 1;
    this.lastResult = { won, draw, champion: won && final };
    if (m.id === 'tournament') this.tournament.results[this.tournament.round] = { won, score: { ...this.score }, opponent: TEAMS.away.name };
    this.crowd.react(won ? 1 : 0.4);
    let title = won ? 'YOU WIN!' : draw ? 'DRAW' : 'FULL TIME';
    if (m.styleGoal) title = won ? 'CHALLENGE COMPLETE!' : 'CHALLENGE FAILED';
    if (this.lastResult.champion) title = 'CHAMPIONS!';
    const sub = m.styleGoal ? `${this.style.toLocaleString('en')} / ${m.styleGoal.toLocaleString('en')} style` : `${this.score.home} - ${this.score.away}`;
    this.hud.banner(title, sub, { seconds: 2.2 });
    // Progress and kit unlocks.
    const s = this.stats;
    // Match log → XP, level and today's challenge.
    const log = this.matchLog;
    Object.assign(log, { style: this.style, wins: won ? 1 : 0, cleanWins: won && this.score.away === 0 ? 1 : 0, court: this.venueId, mode: m.id });
    const before = levelFor(this.progress.data.xp).level;
    let dailyDone = false;
    let firstWin = false;
    let levelChange = null;
    const xp = matchXp(log);
    if (!this.autoplay) {
      this.progress.update((d) => {
        d.xp += xp;
        dailyDone = applyDaily(d, log);
        // First win of the day: a reason to come back tomorrow.
        if (won && d.firstWinDay !== today()) {
          d.firstWinDay = today();
          d.xp += FIRST_WIN_XP;
          firstWin = true;
        }
        // AUTO AI level follows how the matches go (the tournament sets its own levels).
        if (this.settings.difficulty === 'auto' && m.id !== 'tournament' && !m.styleGoal) levelChange = applyAutoLevel(d, this.score.home - this.score.away);
      });
    }
    const after = levelFor(this.progress.data.xp).level;
    const newItems = [...BOOTS, ...CELEBRATIONS].filter((it) => it.level > before && it.level <= after).map((it) => `${it.label} ${BOOTS.includes(it) ? 'boots' : 'celebration'}`);
    this.metaResult = { xp: xp + (dailyDone ? DAILY_XP : 0) + (firstWin ? FIRST_WIN_XP : 0), before, after, dailyDone, firstWin, levelChange, newItems };
    this.newUnlocks = this.autoplay ? [] : this.progress.update((d) => {
      if (won) d.wins += 1;
      d.bestStyle = Math.max(d.bestStyle, this.style);
      d.tricks += s.tricks;
      d.bicycleGoals += s.bicycleGoals;
      if (won && m.id === 'firstTo5') d.firstTo5Wins += 1;
      if (this.lastResult.champion) d.tournaments += 1;
      d.matchesPlayed = (d.matchesPlayed ?? 0) + 1;
    });
    this.platform.gameplayStop();
  }

  showResults() {
    const best = this.best();
    const newBest = !best || this.stats.goals > best.goals || (this.stats.goals === best.goals && this.style > best.style);
    if (newBest) this.storage.set(BEST_KEY, JSON.stringify({ goals: this.stats.goals, style: this.style }));
    this.hud.show(false);
    this.hud.hideBanner();
    this.syncTouchUi();
    const s = this.stats;
    const m = this.mode;
    const r = this.lastResult ?? {};
    let title = r.won ? 'YOU WIN' : r.draw ? 'DRAW' : 'FULL TIME';
    let again = 'PLAY AGAIN';
    if (m.styleGoal) title = r.won ? 'CHALLENGE COMPLETE' : 'CHALLENGE FAILED';
    if (m.id === 'tournament') {
      const round = TOURNAMENT_ROUNDS[this.tournament.round].label;
      title = r.champion ? 'CHAMPIONS!' : r.won ? `${round} WON` : `OUT IN THE ${round}`;
      again = r.champion ? 'NEW TOURNAMENT' : r.won ? `NEXT: ${TOURNAMENT_ROUNDS[this.tournament.round + 1].label}` : 'TRY AGAIN';
    }
    const extra = {};
    if (m.styleGoal) extra['STYLE TARGET'] = `${this.style.toLocaleString('en')} / ${m.styleGoal.toLocaleString('en')}`;
    const mr = this.metaResult;
    if (mr) {
      extra.XP = `+${mr.xp.toLocaleString('en')}${mr.after > mr.before ? `  •  LEVEL UP! ${mr.before} → ${mr.after}` : `  •  LEVEL ${mr.after}`}`;
      const { challenge: c, state } = dailyState(this.progress.data);
      if (mr.firstWin) extra['FIRST WIN OF THE DAY'] = `+${FIRST_WIN_XP.toLocaleString('en')} XP`;
      extra['DAILY CHALLENGE'] = mr.dailyDone ? `DONE! +${DAILY_XP} XP  •  streak ${this.progress.data.streak}  •  new one in ${this.untilTomorrow()}` : state.done ? `Done  •  new one in ${this.untilTomorrow()}` : `${state.progress.toLocaleString('en')} / ${c.target.toLocaleString('en')} — ${c.text}`;
      if (mr.newItems.length) extra['NEW GEAR'] = mr.newItems.join(', ');
      if (mr.levelChange) extra['AI LEVEL'] = mr.levelChange === 'easy' ? 'Back to EASY for the next one' : `Up to ${mr.levelChange.toUpperCase()}: they will press harder`;
    }
    if (this.newUnlocks?.length) extra.UNLOCKED = this.newUnlocks.join(', ');
    this.menus.showResults(this.score, {
      ...extra,
      SHOTS: `${s.shots} - ${s.awayShots}`,
      'PASSES': s.passes,
      'TACKLES WON': s.tackles,
      'STEALS & INTERCEPTIONS': s.interceptions,
      'TRICKS LANDED': `${s.tricks}${s.nutmegs ? ` (${s.nutmegs} nutmeg${s.nutmegs > 1 ? 's' : ''})` : ''}`,
      'BEST COMBO': s.bestCombo >= 2 ? `x${s.bestCombo}` : '—',
      'STYLE POINTS': this.style,
      [newBest ? 'NEW BEST!' : 'BEST']: newBest ? `${s.goals} goals / ${this.style}` : `${best.goals} goals / ${best.style}`,
    }, { title, again, next: m.id === 'tournament' ? null : `NEXT MATCH • ${this.nextVenue().name}`, home: TEAMS.home.short, away: TEAMS.away.short, mode: m.label, progress: this.progressBar() });
  }

  /** "5h 12m" until the next daily challenge. */
  untilTomorrow() {
    const mins = Math.max(1, Math.round(timeToTomorrow() / 60000));
    return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  }

  /** Level bar for the results screen: where you are and the next thing it unlocks. */
  progressBar() {
    const { level, into, need } = levelFor(this.progress.data.xp);
    const next = nextUnlock(level);
    const togo = need - into;
    let text = `${togo.toLocaleString('en')} XP to level ${level + 1}`;
    if (next) text += next.level === level + 1 ? `  •  unlocks ${next.label} ${next.kind}` : `  •  next unlock: ${next.label} ${next.kind} at level ${next.level}`;
    return { level, fill: into / need, text };
  }

  /** The court after the current one: NEXT MATCH tours the cities. */
  nextVenue() {
    const i = VENUES.findIndex((v) => v.id === this.venueId);
    return VENUES[(i + 1) % VENUES.length];
  }

  /** Results screen: the next court (and its home side) with the same mode. */
  nextMatch() {
    this.saveChoice({ court: this.nextVenue().id });
    this.restartFromMenu();
  }

  updateMenuCamera(dt) {
    this.menuOrbit = (this.menuOrbit ?? 0.6) + dt * 0.05;
    const a = this.menuOrbit;
    this.camera.position.set(Math.sin(a) * 6 - 4, 6.5, -Math.cos(a) * 3 - 15);
    this.camera.lookAt(-3, 1.2, 1);
    this.cameraRig.position.copy(this.camera.position);
  }

  screenPos(world, lift) {
    const v = new THREE.Vector3(world.x, world.y + lift, world.z).project(this.camera);
    const c = this.canvas;
    return { x: ((v.x + 1) / 2) * c.clientWidth, y: ((1 - v.y) / 2) * c.clientHeight };
  }

  render() {
    // Count every pass of the frame (post-processing renders several times).
    this.renderer.info.reset();
    if (this.postfx.enabled) this.postfx.render(this.lastDt ?? 1 / 60);
    else this.renderer.render(this.scene, this.camera);
  }

  // ------------------------------------------------------------- QA hooks

  publishDiagnostics() {
    if (!this.qa) return;
    const info = this.renderer.info;
    const b = this.ball.position;
    const h = this.human;
    const owner = this.match.owner;
    const pos = (f) => ({ x: +f.position.x.toFixed(3), z: +f.position.z.toFixed(3) });
    window.__THREE_GAME_DIAGNOSTICS__ = {
      frame: this.frame,
      phase: this.phase,
      paused: this.paused,
      time: this.time,
      timeLeft: this.timeLeft,
      score: { ...this.score },
      style: this.style,
      stats: { ...this.stats },
      player: {
        name: h.p.look.name,
        position: { x: h.p.position.x, y: h.p.position.y, z: h.p.position.z },
        speed: h.p.speed,
        heading: h.p.heading,
        possession: h.possession,
        stamina: h.stamina,
        kicking: !!h.kick,
        tackling: !!h.tackle,
      },
      possession: { team: this.match.possessionTeam, owner: owner ? owner.p.look.name : null },
      combo: this.combo,
      trick: h.trick ? h.trick.kind : null,
      teams: Object.fromEntries(
        Object.entries(this.match.teams).map(([id, t]) => [
          id,
          {
            players: t.players.map((c) => ({ name: c.p.look.name, ...pos(c.p), role: t.ai.roles.get(c)?.type ?? (c.isHuman ? 'human' : null), human: c.isHuman })),
            keeper: { state: t.keeper.state, ...pos(t.keeper.k) },
          },
        ]),
      ),
      keeper: { state: this.match.teams.away.keeper.state, position: pos(this.match.teams.away.keeper.k) },
      ball: {
        position: { x: b.x, y: b.y, z: b.z },
        speed: this.ball.velocity.length(),
        held: !!this.ball.heldBy,
      },
      renderer: {
        calls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        programs: info.programs?.length ?? 0,
      },
      physics: this.physics.diagnostics(),
      quality: this.settings.quality,
      canvas: {
        clientWidth: this.canvas.clientWidth,
        clientHeight: this.canvas.clientHeight,
        width: this.canvas.width,
        height: this.canvas.height,
        dpr: Math.min(window.devicePixelRatio || 1, this.quality.dpr),
      },
      platform: this.platform.environment,
    };
  }

  /** Advance the simulation synchronously (test hooks only). */
  simulate(seconds, intents = NEUTRAL_INTENTS) {
    const steps = Math.ceil(seconds * 60);
    for (let i = 0; i < steps; i += 1) {
      if (this.phase === 'replay') {
        this.phaseTime += 1 / 60;
        this.updateReplay(1 / 60, false);
        continue;
      }
      this.stepIntents = intents;
      this.physics.update(1 / 60);
      this.updatePhase(1 / 60);
      this.phaseTime += 1 / 60;
      this.syncVisuals(1, 1 / 60);
      this.recordReplay(1 / 60);
      this.crowd.update(1 / 60);
      if (this.cameraRig.mode !== 'menu') this.cameraRig.update(1 / 60, { player: this.human.p, ball: this.ball, shotTracking: false });
      this.vfx.update(1 / 60, this.ball, this.camera);
    }
    this.stepIntents = null;
    this.indicators.update(0, this.human, null, this.phase === 'playing');
  }

  /** Place a team's players (test hooks). */
  place(teamId, spots) {
    const team = this.match.teams[teamId];
    team.players.forEach((c, i) => {
      if (spots[i]) c.p.teleport(spots[i][0], spots[i][1], spots[i][2] ?? (team.attackSign < 0 ? -Math.PI / 2 : Math.PI / 2));
    });
  }

  installTestHooks() {
    const STATES = ['menu', 'active-play', 'dribble', 'shot', 'pass', 'defending', 'tackle', 'trick', 'combo', 'keeper-save', 'goal', 'replay', 'fulltime'];
    window.__THREE_GAME_TEST_HOOKS__ = {
      states: STATES,
      seed: (value) => {
        this.rng = createRng(value);
        for (const c of this.match.allOutfield()) c.rng = this.rng;
        for (const t of Object.values(this.match.teams)) {
          t.keeper.rng = this.rng;
          t.ai.rng = this.rng;
        }
        this.vfx.rng = this.rng;
      },
      setState: (name) => {
        if (!STATES.includes(name)) throw new Error(`Unknown test state: ${name}`);
        this.pausedForScreenshot = false;
        this.audio.pause();
        if (name === 'menu') {
          this.quitToMenu();
        } else {
          this.startMatch();
          this.phaseTime = MATCH.countdown + 0.01;
          this.countdownStep = MATCH.countdown;
          this.setPhase('playing');
          this.input.enabled = true;
          this.hud.hideBanner();
          const run = { ...NEUTRAL_INTENTS, moveX: 1, moveY: 0.25 };
          const home = this.match.teams.home.players;
          const away = this.match.teams.away.players;
          const hk = this.human;
          if (name === 'active-play') {
            this.place('home', [[4, 0], [2, 4.5], [7, -4]]);
            this.place('away', [[-3, -1.5], [-6, 3], [-9, -2]]);
            this.ball.placeAt(3.4, BALL.radius, 0.1);
            this.simulate(1.2, run);
          } else if (name === 'dribble') {
            this.place('home', [[6, 0], [4, 5], [9, -4]]);
            this.place('away', [[-4, 2], [-7, -3], [-10, 1]]);
            this.ball.placeAt(5.4, BALL.radius, 0);
            this.simulate(1.6, { ...run, sprint: true });
          } else if (name === 'shot') {
            this.place('home', [[-6, 0], [-3, 5], [1, -4]]);
            this.place('away', [[-10, 3.5], [-4, -5], [2, 2]]);
            this.ball.placeAt(-6.6, BALL.radius, 0.3);
            this.simulate(0.4, run);
            hk.requestKick('shot', 0.9);
            this.simulate(0.36, run);
          } else if (name === 'pass') {
            this.place('home', [[4, -2], [-2, 4], [8, 3]]);
            this.place('away', [[0, -4], [-6, 0], [-9, -3]]);
            this.ball.placeAt(3.45, BALL.radius, -2);
            this.simulate(0.3, { ...NEUTRAL_INTENTS, moveX: 1, moveY: 0.6 });
            hk.requestPass();
            this.simulate(0.45, NEUTRAL_INTENTS);
          } else if (name === 'defending') {
            this.place('home', [[-1, 0, Math.PI / 2], [-4, 4], [5, -3]]);
            this.place('away', [[2, 0.3], [-2, -4], [6, 4]]);
            this.ball.placeAt(2.6, BALL.radius, 0.3);
            this.simulate(1.0, { ...NEUTRAL_INTENTS, moveX: -0.6 });
          } else if (name === 'tackle') {
            this.place('home', [[1.4, 0, Math.PI / 2], [-4, 4], [5, -3]]);
            this.place('away', [[2.6, 0, -Math.PI / 2], [-2, -4], [7, 4]]);
            this.ball.placeAt(2.15, BALL.radius, 0);
            this.simulate(0.15, NEUTRAL_INTENTS);
            hk.requestTackle();
            this.simulate(0.24, NEUTRAL_INTENTS);
          } else if (name === 'trick' || name === 'combo') {
            // Ball at the feet, a defender closing in: a roulette mid-spin (or a landed combo).
            this.place('home', [[3, 0], [0, 5], [7, -4]]);
            this.place('away', [[1.2, 0.2, Math.PI / 2], [-3, -4], [-8, 2]]);
            this.ball.placeAt(2.55, BALL.radius, 0);
            this.simulate(0.25, { ...NEUTRAL_INTENTS, moveX: 0.4 });
            if (name === 'combo') {
              this.combo = 2;
              hk.lastTrickKind = null;
            }
            const rng = this.rng;
            hk.rng = () => 0.99; // force the success roll for a deterministic capture
            hk.rng.gauss = rng.gauss;
            hk.rng.range = rng.range;
            hk.requestTrick(name === 'combo' ? 'stepover' : 'roulette', 1);
            this.simulate(name === 'combo' ? 0.78 : 0.45, NEUTRAL_INTENTS);
            hk.rng = rng;
          } else if (name === 'keeper-save') {
            const k = this.match.teams.away.keeper;
            k.difficulty = 'hard';
            this.place('home', [[-8, 0], [-3, 5], [1, -4]]);
            this.place('away', [[2, 3], [4, -5], [6, 2]]);
            this.ball.placeAt(-8.6, BALL.radius, 0.6);
            this.simulate(0.3, run);
            hk.requestKick('shot', 0.45);
            this.simulate(0.62, NEUTRAL_INTENTS);
            k.difficulty = this.aiLevel();
          } else if (name === 'goal') {
            this.place('home', [[-11, 0], [-6, 4], [-2, -4]]);
            this.place('away', [[-9, 4], [-8, -3], [0, 2]]);
            this.ball.placeAt(-COURT.halfLength - 0.4, BALL.radius, 0.6);
            this.ball.lastTouch = home[0].p;
            this.flight = { ...this.freshFlight(), kickTime: this.time, power: 0.9, type: 'shot', scorerX: -11, team: 'home' };
            this.simulate(1.4, NEUTRAL_INTENTS);
          } else if (name === 'replay') {
            // Dribble in and finish, then let the celebration hand over to the replay.
            this.place('home', [[-8, 0.5], [-4, 4], [-1, -4]]);
            this.place('away', [[-3, -2], [2, 4], [4, -3]]);
            this.ball.placeAt(-8.6, BALL.radius, 0.4);
            this.simulate(0.9, run);
            this.match.teams.away.keeper.k.teleport(this.match.teams.away.keeper.homeX, 1.4, Math.PI / 2);
            // A real strike through the controller (kick clip, contact frame), placed low away from the keeper.
            const rng = this.rng;
            hk.rng = () => 0.5;
            hk.rng.gauss = () => 0;
            hk.rng.range = rng.range;
            hk.requestKick('shot', 0.75, { aimZ: -1.1 });
            this.simulate(0.5, NEUTRAL_INTENTS);
            hk.rng = rng;
            if (this.phase !== 'goal') this.ball.kick(new THREE.Vector3(-22, 1.2, -1.6), null, hk.p, this.time);
            this.simulate(0.6 + MATCH.goalCelebration, NEUTRAL_INTENTS);
            this.simulate(1.6, NEUTRAL_INTENTS);
          } else if (name === 'fulltime') {
            this.score = { home: 3, away: 2 };
            this.stats = { ...this.freshStats(), shots: 9, awayShots: 7, onTarget: 6, saves: 3, goals: 3, conceded: 2, tackles: 4, interceptions: 5, passes: 21 };
            this.style = 4950;
            this.timeLeft = 0.01;
            this.simulate(2.6, NEUTRAL_INTENTS);
          }
          void away;
        }
        this.hud.update(0, this.hudState());
        this.render();
        this.publishDiagnostics();
        return { state: name };
      },
      setPausedForScreenshot: (paused) => {
        this.pausedForScreenshot = paused;
      },
      setAutoplay: (enabled) => {
        this.autoplay = enabled;
        this.human.isHuman = !enabled;
      },
      setDifficulty: (level) => this.setSetting('difficulty', level),
      setReducedMotion: (enabled) => {
        this.reducedMotion = enabled;
      },
      hideDebugUi: () => {},
      simulate: (seconds, intents) => this.simulate(seconds, { ...NEUTRAL_INTENTS, ...intents }),
    };
  }

  dispose() {
    this.loop.stop();
    this.input.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    this.physics.dispose();
    window.__THREE_GAME_DIAGNOSTICS__ = undefined;
    window.__THREE_GAME_TEST_HOOKS__ = undefined;
  }
}
