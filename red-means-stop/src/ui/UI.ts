import { LEVELS, type LevelDef } from '../game/levels';
import { UPGRADES, type UpgradeId } from '../game/Upgrades';
import type { Mode, ObjectiveStatus, SandboxSettings, SessionResult } from '../game/Session';
import type { EventId } from '../game/levels';
import type { SaveData, Settings } from '../save/Save';
import { THEMES } from '../render/Themes';
import { t, tk, fmtNum, LANGS, type Lang } from '../i18n';

export interface UIActions {
  sound(name: 'click' | 'hover' | 'back' | 'error'): void;
  continueGame(): void;
  play(): void;
  openMode(mode: Mode): void;
  startLevel(mode: Mode, id: number): void;
  buyUpgrade(id: UpgradeId): void;
  setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void;
  setLanguage(lang: Lang | 'auto'): void;
  resetSave(): void;
  pause(): void;
  resume(): void;
  restart(): void;
  quit(): void;
  next(): void;
  setSpeed(n: number): void;
  togglePause(): void;
  cameraReset(): void;
  zoom(f: number): void;
  rotate(a: number): void;
  sandboxChange(s: Partial<SandboxSettings>): void;
  sandboxEvent(id: EventId): void;
  skipTutorial(): void;
  closeVehicle(): void;
  towVehicle(): void;
  junctionMode(mode: 'manual' | 'auto' | 'smart'): void;
  openUpgrades(): void;
  openSettings(): void;
  backToMenu(): void;
}

export interface HudData {
  levelLabel: string;
  title: string;
  objectives: ObjectiveStatus[];
  progress: number; // 0..1
  efficiency: number;
  effReason: string;
  timeLeft: number; // Infinity for none
  money: number;
  score: number;
  speed: number;
  paused: boolean;
  combo: number;
}

export interface VehicleInfo {
  kind: string;
  persIcon: string;
  persLabel: string;
  quip: string;
  status: string;
  speed: number;
  wait: number;
  patience: number;
  dest: string;
  broken: boolean;
  emergency: boolean;
}

type Child = Node | string | null | undefined | false;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = String(v);
    else if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v as EventListener);
    else if (k === 'style') e.setAttribute('style', String(v));
    else if (k === 'html') e.innerHTML = String(v);
    else if (v === true) e.setAttribute(k, '');
    else e.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

const fmtMoney = (n: number) => `$${fmtNum(n)}`;
const fmtTime = (s: number) => {
  if (!Number.isFinite(s)) return '∞';
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const starsHtml = (n: number, of = 3) => '<b>★</b>'.repeat(n) + '★'.repeat(Math.max(0, of - n));

const MODE_TEXT: Record<Mode, { title: string; desc: string; icon: string }> = {
  career: { title: tk('Career'), desc: tk('Ten cities, rising traffic. Earn stars and cash.'), icon: '🏙' },
  chaos: { title: tk('Chaos'), desc: tk('Every light is yours. Combos, pile-ups, mayhem.'), icon: '💥' },
  sandbox: { title: tk('Sandbox'), desc: tk('Tweak density, weather, drivers and physics.'), icon: '🧪' },
  emergency: { title: tk('Emergency'), desc: tk('Clear the way for ambulances, police and fire trucks.'), icon: '🚑' },
};
/** Mode titles/descriptions in the active language. */
export function modeInfo(m: Mode) {
  const i = MODE_TEXT[m];
  return { title: t(i.title), desc: t(i.desc), icon: i.icon };
}

const EVENT_BUTTONS: [EventId, string][] = [
  ['rushHour', '🕗 ' + tk('Rush')], ['rain', '🌧 ' + tk('Rain')], ['malfunction', '⚡ ' + tk('Malfunction')], ['breakdown', '🛠 ' + tk('Breakdown')],
  ['roadworks', '🚧 ' + tk('Roadworks')], ['emergency', '🚨 ' + tk('Emergency')], ['eventEnding', '🎤 ' + tk('Event')], ['surge', '🏭 ' + tk('Surge')], ['ducks', '🦆 ' + tk('Ducks')],
];

export class UI {
  readonly root: HTMLElement;
  private screen: HTMLElement | null = null;
  private hud: HTMLElement | null = null;
  private hudRefs: Record<string, HTMLElement> = {};
  private toastBox: HTMLElement;
  private floatBox: HTMLElement;
  private markerBox: HTMLElement;
  private overlayBox: HTMLElement;
  private vpanel: HTMLElement | null = null;
  private tut: HTMLElement | null = null;
  private pointer: HTMLElement | null = null;
  private sbox: HTMLElement | null = null;
  private fpsEl: HTMLElement;
  private markers: HTMLElement[] = [];
  private lastObjKey = '';
  current = 'none';

  constructor(root: HTMLElement, private a: UIActions) {
    this.root = root;
    this.floatBox = el('div', { class: 'floats' });
    this.markerBox = el('div', { class: 'markers' });
    this.overlayBox = el('div', { class: 'overlay-box' });
    this.toastBox = el('div', { class: 'toasts' });
    this.fpsEl = el('div', { class: 'fps hidden' });
    root.append(this.markerBox, this.floatBox, this.overlayBox, this.toastBox, this.fpsEl);
    // button sounds
    root.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('button') && !t.closest('[data-silent]')) a.sound('click');
    });
  }

  private setScreen(name: string, node: HTMLElement | null) {
    this.screen?.remove();
    this.screen = node;
    this.current = name;
    if (node) this.root.append(node);
  }

  clearScreen() { this.setScreen('none', null); }

  // ------------------------------------------------------------------ loading
  showLoading(): HTMLElement {
    const bar = el('i', { style: 'width:5%' });
    const node = el('div', { class: 'loading', 'data-screen': 'loading' },
      this.logo(),
      el('div', { class: 'bar' }, bar),
    );
    this.setScreen('loading', node);
    return bar;
  }

  private logo() {
    return el('div', {},
      el('div', { class: 'logo' },
        el('div', { class: 'lamp' }, el('i', { class: 'r' }), el('i', { class: 'y' }), el('i', { class: 'g' })),
        el('h1', { html: 'RED MEANS<br><span>STOP</span>' }),
      ),
      el('p', { class: 'tagline' }, t('Control the traffic. Or unleash the chaos.')),
    );
  }

  // ------------------------------------------------------------------ menu
  showMenu(save: SaveData) {
    const a = this.a;
    const hasProgress = save.hasSession || Object.keys(save.levels).length > 0;
    const next = this.nextCareerLevel(save);
    const node = el('div', { class: 'screen menu', 'data-screen': 'menu' },
      el('div', { class: 'menu-col' },
        this.logo(),
        el('div', { class: 'menu-buttons' },
          hasProgress ? el('button', { class: 'btn green', onclick: () => a.continueGame() }, `▶ ${t('Continue — Level {n}', { n: Math.min(save.lastLevel, LEVELS.length) })}`) : null,
          el('button', { class: 'btn', onclick: () => a.play() }, hasProgress ? t('Play Level {n}', { n: next }) : `▶ ${t('Play')}`),
          el('div', { class: 'row' },
            el('button', { class: 'btn ghost', onclick: () => a.openMode('career') }, `🏙 ${t('Career')}`),
            el('button', { class: 'btn red', onclick: () => a.openMode('chaos') }, `💥 ${t('Chaos')}`),
          ),
          el('div', { class: 'row' },
            el('button', { class: 'btn ghost', onclick: () => a.openMode('sandbox') }, `🧪 ${t('Sandbox')}`),
            el('button', { class: 'btn ghost', onclick: () => a.openMode('emergency') }, `🚑 ${t('Emergency')}`),
          ),
          el('div', { class: 'row' },
            el('button', { class: 'btn ghost', onclick: () => a.openUpgrades() }, `⬆ ${t('Upgrades')}`),
            el('button', { class: 'btn ghost', onclick: () => a.openSettings() }, `⚙ ${t('Settings')}`),
          ),
        ),
        el('div', { class: 'menu-foot' },
          el('span', { class: 'money-pill' }, `💰 ${fmtMoney(save.money)}`),
          el('span', {}, `★ ${this.totalStars(save)} / ${LEVELS.length * 3}`),
        ),
      ),
    );
    this.setScreen('menu', node);
  }

  totalStars(save: SaveData) {
    return Object.values(save.levels).reduce((s, r) => s + (r?.stars ?? 0), 0);
  }

  nextCareerLevel(save: SaveData) {
    for (const l of LEVELS) if (!save.levels[l.id]?.completed) return this.isUnlocked(save, l) ? l.id : Math.max(1, l.id - 1);
    return LEVELS[LEVELS.length - 1].id;
  }

  isUnlocked(save: SaveData, l: LevelDef) {
    if (l.id === 1) return true;
    return !!save.levels[l.id - 1]?.completed;
  }

  // ------------------------------------------------------------------ level select
  showLevelSelect(save: SaveData, mode: Mode) {
    const a = this.a;
    const info = modeInfo(mode);
    const cards = LEVELS.map((l) => {
      const unlocked = this.isUnlocked(save, l) || (mode !== 'career' && l.id <= 2);
      const rec = save.levels[l.id];
      const theme = THEMES[l.theme];
      const stars = mode === 'career' ? rec?.stars ?? 0 : 0;
      return el('div', {
        class: `card${unlocked ? '' : ' locked'}`,
        'data-level': l.id,
        onclick: () => { if (unlocked) a.startLevel(mode, l.id); else a.sound('error'); },
      },
      el('div', { class: 'swatch', style: `background:linear-gradient(90deg, ${theme.sky[0]}, ${theme.sky[1]})` }),
      el('div', { class: 'num' }, t('LEVEL {n}', { n: l.id })),
      el('div', { class: 'name' }, t(l.name)),
      el('div', { class: 'desc' }, t(l.tagline)),
      mode === 'career' ? el('div', { class: 'stars', html: starsHtml(stars) }) : null,
      unlocked ? null : el('div', { class: 'lock' }, `🔒 ${t('Finish level {n}', { n: l.id - 1 })}`),
      );
    });
    const node = el('div', { class: 'screen modal', 'data-screen': 'levels' },
      el('div', { class: 'panel sheet' },
        el('div', { class: 'sheet-head' },
          el('div', {}, el('h2', {}, `${info.icon} ${info.title}`), el('p', { class: 'sub' }, mode === 'career' ? info.desc : `${info.desc} ${t('Pick a map.')}`)),
          el('button', { class: 'btn ghost small', onclick: () => a.backToMenu() }, `← ${t('Back')}`),
        ),
        el('div', { class: 'grid' }, ...cards),
      ),
    );
    this.setScreen('levels', node);
  }

  // ------------------------------------------------------------------ upgrades
  showUpgrades(save: SaveData) {
    const a = this.a;
    const completed = (id: number) => !!save.levels[id]?.completed;
    const cards = UPGRADES.map((u) => {
      const owned = (save.upgrades[u.id] ?? 0) > 0;
      const reqOk = !u.requires || (save.upgrades[u.requires] ?? 0) > 0;
      const lvlOk = completed(u.unlockLevel);
      const afford = save.money >= u.cost;
      const reqName = u.requires ? UPGRADES.find((x) => x.id === u.requires)?.name ?? '' : '';
      let action: HTMLElement;
      if (owned) action = el('span', { class: 'owned' }, `✔ ${t('Owned')}`);
      else if (!lvlOk) action = el('span', { class: 'lock' }, `🔒 ${t('Clear level {n}', { n: u.unlockLevel })}`);
      else if (!reqOk) action = el('span', { class: 'lock' }, `🔒 ${t('Needs {name}', { name: t(reqName) })}`);
      else action = el('button', { class: `btn small${afford ? ' green' : ''}`, disabled: !afford, onclick: () => a.buyUpgrade(u.id) }, t('Buy {price}', { price: fmtMoney(u.cost) }));
      return el('div', { class: 'card upg', 'data-upgrade': u.id },
        el('div', { class: 'row' }, el('span', { class: 'ico' }, u.icon), action),
        el('div', { class: 'name' }, t(u.name)),
        el('div', { class: 'desc' }, t(u.desc)),
        el('div', { class: 'eff' }, t(u.effect)),
      );
    });
    const node = el('div', { class: 'screen modal', 'data-screen': 'upgrades' },
      el('div', { class: 'panel sheet' },
        el('div', { class: 'sheet-head' },
          el('div', {}, el('h2', {}, `⬆ ${t('Upgrades')}`), el('p', { class: 'sub' }, t('Permanent city improvements. You have {money}.', { money: fmtMoney(save.money) }))),
          el('button', { class: 'btn ghost small', onclick: () => a.backToMenu() }, `← ${t('Back')}`),
        ),
        el('div', { class: 'grid' }, ...cards),
      ),
    );
    this.setScreen('upgrades', node);
  }

  // ------------------------------------------------------------------ settings
  showSettings(s: Settings, inGame: boolean) {
    const a = this.a;
    const slider = (k: 'music' | 'sfx' | 'ambience', label: string) =>
      el('label', { class: 'setting' }, t(label),
        el('input', { type: 'range', min: 0, max: 1, step: 0.05, value: s[k], 'aria-label': t(label), oninput: (e: Event) => a.setSetting(k, Number((e.target as HTMLInputElement).value)) }));
    const seg = <T extends string>(k: keyof Settings, label: string, opts: [T, string][]) => {
      const box = el('div', { class: 'seg' });
      for (const [v, txt] of opts) {
        const b = el('button', { class: s[k] === v ? 'on' : '' }, t(txt));
        b.onclick = () => { a.setSetting(k, v as never); box.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); };
        box.append(b);
      }
      return el('div', { class: 'setting' }, t(label), box);
    };
    const toggle = (k: 'showFps' | 'reducedMotion' | 'colorAssist' | 'edgePan', label: string) => {
      const box = el('div', { class: 'seg toggle' });
      for (const [v, txt] of [[false, tk('Off')], [true, tk('On')]] as [boolean, string][]) {
        const b = el('button', { class: s[k] === v ? 'on' : '' }, t(txt));
        b.onclick = () => { a.setSetting(k, v); box.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); };
        box.append(b);
      }
      return el('div', { class: 'setting' }, t(label), box);
    };
    const langSel = el('select', { class: 'lang-select', 'aria-label': t('Language'), onchange: (e: Event) => a.setLanguage((e.target as HTMLSelectElement).value as Lang | 'auto') },
      el('option', { value: 'auto', ...(s.lang === 'auto' ? { selected: true } : {}) }, t('Automatic')),
      ...LANGS.map((l) => el('option', { value: l.id, ...(s.lang === l.id ? { selected: true } : {}) }, l.name)));
    const node = el('div', { class: 'screen modal', 'data-screen': 'settings' },
      el('div', { class: 'panel sheet', style: 'max-width:640px' },
        el('div', { class: 'sheet-head' },
          el('h2', {}, `⚙ ${t('Settings')}`),
          el('button', { class: 'btn ghost small', onclick: () => (inGame ? a.pause() : a.backToMenu()) }, `← ${t('Back')}`),
        ),
        el('div', { class: 'settings' },
          el('div', { class: 'setting' }, `🌐 ${t('Language')}`, langSel),
          slider('music', tk('Music')),
          slider('sfx', tk('Sound effects')),
          slider('ambience', tk('City ambience')),
          seg('quality', tk('Graphics quality'), [['auto', tk('Auto')], ['low', tk('Low')], ['medium', tk('Medium')], ['high', tk('High')]]),
          toggle('reducedMotion', tk('Reduced motion (no shake/slow-mo)')),
          toggle('showFps', tk('Show FPS')),
          inGame ? null : el('div', { class: 'setting' }, t('Progress'),
            el('button', { class: 'btn red small', onclick: () => this.confirm(t('Reset all progress?'), t('Stars, money, upgrades and unlocks will be erased. Settings are kept.'), () => a.resetSave(), () => a.openSettings()) }, t('Reset progress'))),
          el('p', { class: 'sub', style: 'margin:6px 0 0;font-size:13px' },
            t('Desktop: click lights · right-drag rotate · middle/left-drag pan · wheel zoom · WASD pan · Space pause · 1/2/3 speed · M signal mode · Esc menu. Mobile: tap lights · drag pan · pinch zoom · twist rotate.')),
        ),
      ),
    );
    this.setScreen('settings', node);
  }

  confirm(title: string, text: string, yes: () => void, no: () => void) {
    const node = el('div', { class: 'screen modal', 'data-screen': 'confirm' },
      el('div', { class: 'panel confirm' },
        el('h2', {}, title),
        el('p', {}, text),
        el('div', { class: 'res-actions' },
          el('button', { class: 'btn ghost', onclick: no }, t('Cancel')),
          el('button', { class: 'btn red', onclick: yes }, t('Yes, reset')),
        ),
      ),
    );
    this.setScreen('confirm', node);
  }

  // ------------------------------------------------------------------ HUD
  showHud(mode: Mode) {
    this.hideHud();
    const a = this.a;
    const r: Record<string, HTMLElement> = {};
    const mk = <T extends HTMLElement>(k: string, e: T) => { r[k] = e; return e; };
    const speedBtn = (n: number) => mk(`spd${n}`, el('button', { class: 'icon-btn', title: `${t('Speed')} ×${n} (${n})`, 'aria-label': `${t('Speed')} ${n}`, onclick: () => a.setSpeed(n) }, `${n}×`));
    this.hud = el('div', { class: 'hud', 'data-hud': mode },
      el('div', { class: 'panel hud-tl' },
        mk('lvl', el('div', { class: 'lvl' })),
        mk('title', el('div', { class: 'title' })),
        mk('objs', el('div', {})),
        mk('barWrap', el('div', { class: 'bar' }, mk('bar', el('i', { style: 'width:0%' })))),
      ),
      el('div', { class: 'hud-tc' },
        el('div', { class: 'panel eff' },
          el('div', { class: 'row' },
            el('div', { style: 'text-align:left' }, el('div', { class: 'lab' }, t('EFFICIENCY')), mk('pct', el('div', { class: 'pct' }, '100%'))),
            el('div', { style: 'text-align:right' }, mk('timerLab', el('div', { class: 'lab' }, t('TIME'))), mk('timer', el('div', { class: 'timer' }, '0:00'))),
          ),
          el('div', { class: 'meter' }, mk('meter', el('i', { style: 'width:100%' }))),
          mk('why', el('div', { class: 'why' })),
        ),
      ),
      el('div', { class: 'hud-tr' },
        el('div', { class: 'panel stat money' }, el('div', { class: 'lab' }, t('CASH')), mk('money', el('div', { class: 'v' }, '$0'))),
        el('div', { class: 'panel stat score' }, el('div', { class: 'lab' }, t('SCORE')), mk('score', el('div', { class: 'v' }, '0'))),
        mk('pauseBtn', el('button', { class: 'icon-btn', title: `${t('Pause')} (Esc)`, 'aria-label': t('Pause'), onclick: () => a.pause() }, '❚❚')),
      ),
      el('div', { class: 'hud-bottom' },
        el('div', { class: 'panel cluster' },
          mk('playBtn', el('button', { class: 'icon-btn', title: `${t('Pause / resume')} (Space)`, 'aria-label': t('Pause / resume'), onclick: () => a.togglePause() }, '⏯')),
          speedBtn(1), speedBtn(2), speedBtn(3),
        ),
        el('div', { class: 'panel cluster' },
          el('button', { class: 'icon-btn cam-opt', title: t('Rotate left'), 'aria-label': t('Rotate left'), onclick: () => a.rotate(Math.PI / 4) }, '⟲'),
          el('button', { class: 'icon-btn cam-opt', title: t('Zoom out'), 'aria-label': t('Zoom out'), onclick: () => a.zoom(1.25) }, '−'),
          el('button', { class: 'icon-btn cam-opt', title: t('Zoom in'), 'aria-label': t('Zoom in'), onclick: () => a.zoom(0.8) }, '+'),
          el('button', { class: 'icon-btn cam-opt', title: t('Rotate right'), 'aria-label': t('Rotate right'), onclick: () => a.rotate(-Math.PI / 4) }, '⟳'),
          el('button', { class: 'icon-btn', title: t('Recenter camera'), 'aria-label': t('Recenter camera'), onclick: () => a.cameraReset() }, '⌖'),
        ),
      ),
    );
    this.hudRefs = r;
    this.lastObjKey = '';
    this.root.insertBefore(this.hud, this.markerBox);
  }

  hideHud() {
    this.hud?.remove();
    this.hud = null;
    this.hideVehicle();
    this.hideTutorial();
    this.hideSandbox();
    this.markerBox.replaceChildren();
    this.markers = [];
    this.floatBox.replaceChildren();
    this.toastBox.replaceChildren();
  }

  updateHud(d: HudData) {
    const r = this.hudRefs;
    if (!this.hud) return;
    r.lvl.textContent = d.levelLabel;
    r.title.textContent = d.title;
    const key = d.objectives.map((o) => `${o.label}|${o.value}|${o.met}|${o.failed}`).join(';');
    if (key !== this.lastObjKey) {
      this.lastObjKey = key;
      r.objs.replaceChildren(...d.objectives.map((o) =>
        el('div', { class: `obj${o.met ? ' met' : ''}${o.failed ? ' failed' : ''}` },
          el('span', { class: 'chk' }, o.met ? '✓' : o.failed ? '✕' : ''),
          el('span', { class: 'lab' }, o.label),
          el('span', { class: 'val' }, o.value),
        )));
    }
    r.barWrap.style.display = d.progress >= 0 ? '' : 'none';
    r.bar.style.width = `${Math.round(Math.min(1, Math.max(0, d.progress)) * 100)}%`;
    const e = Math.round(d.efficiency);
    r.pct.textContent = `${e}%`;
    const col = e >= 70 ? '#36d982' : e >= 45 ? '#ffc23d' : '#ff4d4f';
    r.pct.style.color = col;
    r.meter.style.width = `${e}%`;
    r.meter.style.background = col;
    r.why.textContent = d.effReason ? (d.effReason === 'Smooth flow' ? `✓ ${t('Smooth flow')}` : `▼ ${t(d.effReason)}`) : '';
    r.why.classList.toggle('good', d.effReason === 'Smooth flow');
    if (Number.isFinite(d.timeLeft)) {
      r.timerLab.textContent = t('TIME');
      r.timer.textContent = fmtTime(d.timeLeft);
      r.timer.classList.toggle('low', d.timeLeft < 20);
    } else {
      r.timerLab.textContent = t('MODE');
      r.timer.textContent = t('FREE');
      r.timer.classList.remove('low');
    }
    r.money.textContent = fmtMoney(d.money);
    r.score.textContent = d.combo > 1 ? `${fmtNum(d.score)} ×${d.combo}` : fmtNum(d.score);
    for (const n of [1, 2, 3]) r[`spd${n}`].classList.toggle('on', d.speed === n && !d.paused);
    r.playBtn.classList.toggle('on', d.paused);
  }

  // ------------------------------------------------------------------ feedback
  toast(text: string, kind: 'info' | 'good' | 'bad' | 'warn' | 'event' = 'info', icon = '') {
    const t = el('div', { class: `panel toast ${kind}` }, icon ? el('span', {}, icon) : null, el('span', {}, text));
    this.toastBox.append(t);
    while (this.toastBox.children.length > 3) this.toastBox.firstElementChild?.remove();
    setTimeout(() => t.classList.add('out'), 3200);
    setTimeout(() => t.remove(), 3600);
  }

  float(sx: number, sy: number, text: string, kind: 'money' | 'bad' | 'combo' | 'info') {
    if (this.floatBox.children.length > 14) this.floatBox.firstElementChild?.remove();
    const f = el('div', { class: `float ${kind}`, style: `left:${sx}px;top:${sy}px` }, text);
    this.floatBox.append(f);
    setTimeout(() => f.remove(), 1450);
  }

  banner(title: string, sub = '') {
    const b = el('div', { class: 'banner' }, el('h3', {}, title), sub ? el('p', {}, sub) : null);
    this.overlayBox.append(b);
    setTimeout(() => b.remove(), 2500);
  }

  /** Pooled world-anchored markers; pass the full list each frame. */
  setMarkers(list: { x: number; y: number; text: string; kind: 'warn' | 'queue' | 'emoji' }[]) {
    while (this.markers.length < list.length) {
      const m = el('div', { class: 'marker' });
      this.markerBox.append(m);
      this.markers.push(m);
    }
    this.markers.forEach((m, i) => {
      const d = list[i];
      if (!d) { m.style.display = 'none'; return; }
      m.style.display = '';
      m.style.left = `${d.x}px`;
      m.style.top = `${d.y}px`;
      const cls = `marker ${d.kind === 'emoji' ? '' : d.kind}`;
      if (m.className !== cls) m.className = cls;
      if (m.textContent !== d.text) m.textContent = d.text;
    });
  }

  // ------------------------------------------------------------------ vehicle panel
  showVehicle(v: VehicleInfo) {
    const a = this.a;
    const pc = v.patience > 0.6 ? '#36d982' : v.patience > 0.3 ? '#ffc23d' : '#ff4d4f';
    const node = el('div', { class: 'panel vpanel', 'data-panel': 'vehicle' },
      el('button', { class: 'icon-btn close', 'aria-label': t('Close'), onclick: () => a.closeVehicle() }, '✕'),
      el('div', { class: 'top' },
        el('span', { class: 'kind' }, `${v.emergency ? '🚨 ' : ''}${v.kind}`),
        el('span', { class: 'pers' }, `${v.persIcon} ${v.persLabel}`),
      ),
      el('div', { class: 'quip' }, `“${v.quip}”`),
      el('div', { class: 'kv' },
        el('span', {}, t('Status')), el('span', {}, v.status),
        el('span', {}, t('Speed')), el('span', {}, `${v.speed} km/h`),
        el('span', {}, t('Heading to')), el('span', {}, v.dest),
        el('span', {}, t('Waited')), el('span', {}, `${Math.round(v.wait)} s`),
        el('span', {}, t('Patience')), el('span', {}, el('div', { class: 'patience' }, el('i', { style: `width:${Math.round(v.patience * 100)}%;background:${pc}` }))),
      ),
      v.broken ? el('button', { class: 'btn small', style: 'margin-top:10px;width:100%', onclick: () => a.towVehicle() }, `🛻 ${t('Call a tow ($20)')}`) : null,
    );
    if (this.vpanel) this.vpanel.replaceWith(node); else this.root.append(node);
    this.vpanel = node;
  }

  hideVehicle() { this.vpanel?.remove(); this.vpanel = null; }
  get vehicleOpen() { return !!this.vpanel; }

  // ------------------------------------------------------------------ tutorial
  showTutorial(step: number, total: number, msg: string, detail: string) {
    const a = this.a;
    const node = el('div', { class: 'panel tut', 'data-panel': 'tutorial' },
      el('div', { class: 'grow' },
        el('div', { class: 'step' }, `${t('TUTORIAL')} ${step}/${total}`),
        el('div', { class: 'msg' }, msg),
        el('div', { class: 'det' }, detail),
      ),
      el('button', { class: 'btn ghost small', onclick: () => a.skipTutorial() }, t('Skip')),
    );
    if (this.tut) this.tut.replaceWith(node); else this.root.append(node);
    this.tut = node;
  }

  setPointer(x: number | null, y = 0) {
    if (x === null) { this.pointer?.remove(); this.pointer = null; return; }
    if (!this.pointer) {
      this.pointer = el('div', {}, el('div', { class: 'pointer-ring' }), el('div', { class: 'pointer-hand' }, '👆'));
      this.overlayBox.append(this.pointer);
    }
    const [ring, hand] = this.pointer.children as unknown as HTMLElement[];
    ring.style.left = hand.style.left = `${x}px`;
    ring.style.top = hand.style.top = `${y}px`;
  }

  hideTutorial() { this.tut?.remove(); this.tut = null; this.setPointer(null); }

  // ------------------------------------------------------------------ pause / results
  showPause(mode: Mode, levelName: string, canRestart: boolean) {
    const a = this.a;
    const node = el('div', { class: 'screen modal', 'data-screen': 'pause' },
      el('div', { class: 'panel results' },
        el('h2', {}, t('Paused')),
        el('p', { class: 'reason' }, `${modeInfo(mode).title} · ${t(levelName)}`),
        el('div', { class: 'menu-buttons', style: 'margin-top:8px' },
          el('button', { class: 'btn green', onclick: () => a.resume() }, `▶ ${t('Resume')}`),
          canRestart ? el('button', { class: 'btn ghost', onclick: () => a.restart() }, `↻ ${t('Restart')}`) : null,
          el('button', { class: 'btn ghost', onclick: () => a.openSettings() }, `⚙ ${t('Settings')}`),
          el('button', { class: 'btn ghost', onclick: () => a.quit() }, `⌂ ${t('Main menu')}`),
        ),
      ),
    );
    this.setScreen('pause', node);
  }

  showResults(r: SessionResult, levelName: string, hasNext: boolean) {
    const a = this.a;
    const title = t(r.mode === 'chaos' ? tk('Mayhem over!') : r.passed ? tk('Level complete!') : tk('Level failed'));
    const stats: [string, string][] = r.mode === 'chaos'
      ? [[tk('Score'), fmtNum(r.score)], [tk('Crashes'), String(r.accidents)], [tk('Delivered'), String(r.delivered)], [tk('Cash earned'), fmtMoney(r.money)]]
      : r.mode === 'emergency'
        ? [[tk('On time'), `${r.emergencyOnTime}/${r.goal}`], [tk('Late'), String(r.emergencyLate)], [tk('Delivered'), String(r.delivered)], [tk('Accidents'), String(r.accidents)], [tk('Efficiency'), `${Math.round(r.efficiency)}%`], [tk('Cash earned'), fmtMoney(r.money)]]
        : [[tk('Delivered'), `${r.delivered}/${r.goal}`], [tk('Average wait'), `${r.avgWait.toFixed(1)} s`], [tk('Accidents'), String(r.accidents)], [tk('Efficiency'), `${Math.round(r.efficiency)}%`], [tk('Cash earned'), fmtMoney(r.money)], [tk('Score'), fmtNum(r.score)]];
    const node = el('div', { class: 'screen modal', 'data-screen': 'results' },
      el('div', { class: 'panel results' },
        el('h2', {}, title),
        el('p', { class: 'reason' }, `${t(levelName)} — ${r.reason}`),
        el('div', { class: 'big-stars', html: Array.from({ length: 3 }, (_, i) => (i < r.stars ? `<b style="animation-delay:${0.25 + i * 0.3}s">★</b>` : '★')).join('') }),
        el('div', { class: 'res-grid' }, ...stats.map(([k, v]) => el('div', {}, el('div', { class: 'k' }, t(k)), el('div', { class: 'v' }, v)))),
        el('p', { class: 'reason' }, t('Personal best: {score}', { score: fmtNum(r.bestScore) }), r.newBest ? el('span', { class: 'pb' }, t('NEW BEST!')) : null),
        el('div', { class: 'res-actions' },
          el('button', { class: 'btn ghost', onclick: () => a.quit() }, `⌂ ${t('Menu')}`),
          el('button', { class: `btn ${r.passed && hasNext ? 'ghost' : 'green'}`, onclick: () => a.restart() }, `↻ ${t('Retry')}`),
          r.passed && hasNext ? el('button', { class: 'btn green', onclick: () => a.next() }, `${t('Next level')} ▶`) : null,
        ),
      ),
    );
    this.setScreen('results', node);
  }

  // ------------------------------------------------------------------ sandbox
  showSandbox(s: SandboxSettings) {
    const a = this.a;
    const range = (k: keyof SandboxSettings, label: string, min: number, max: number, step: number, fmt: (v: number) => string) => {
      const out = el('span', {}, fmt(s[k] as number));
      return el('label', {}, t(label), out,
        el('input', { type: 'range', min, max, step, value: s[k] as number, oninput: (e: Event) => {
          const v = Number((e.target as HTMLInputElement).value);
          out.textContent = fmt(v);
          a.sandboxChange({ [k]: v } as Partial<SandboxSettings>);
        } }));
    };
    const seg = <T extends string | boolean>(k: keyof SandboxSettings, label: string, opts: [T, string][]) => {
      const box = el('div', { class: 'seg', style: 'grid-column:1/-1;margin-top:4px' });
      for (const [v, txt] of opts) {
        const b = el('button', { class: s[k] === v ? 'on' : '' }, t(txt));
        b.onclick = () => { a.sandboxChange({ [k]: v } as Partial<SandboxSettings>); box.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); };
        box.append(b);
      }
      return el('label', {}, t(label), el('span'), box);
    };
    const body = el('div', {},
      range('density', tk('Traffic density'), 0.2, 3, 0.1, (v) => `×${v.toFixed(1)}`),
      range('spawnRate', tk('Spawn rate'), 4, 60, 1, (v) => `${v}/min`),
      range('aggression', tk('Driver aggression'), 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`),
      range('pedestrians', tk('Pedestrians'), 0, 80, 1, (v) => `${v}`),
      range('physics', tk('Crash physics'), 0.5, 2.5, 0.1, (v) => `×${v.toFixed(1)}`),
      range('emergency', tk('Emergency vehicles'), 0, 2, 0.1, (v) => `${v.toFixed(1)}/min`),
      seg('weather', tk('Weather'), [['clear', tk('Clear')], ['rain', tk('Rain')]]),
      seg('timeOfDay', tk('Time of day'), [['day', tk('Day')], ['dusk', tk('Dusk')], ['night', tk('Night')]]),
      seg('independent', tk('Light control'), [[false, tk('Safe phases')], [true, tk('Independent')]]),
      el('div', { class: 'ev' }, ...EVENT_BUTTONS.map(([id, txt]) => el('button', { class: 'btn ghost small', onclick: () => a.sandboxEvent(id) }, `${txt.split(' ')[0]} ${t(txt.slice(txt.indexOf(' ') + 1))}`))),
    );
    const toggle = el('button', { class: 'btn ghost small', style: 'float:right;min-height:30px;padding:4px 10px' }, '–');
    const node = el('div', { class: 'panel sbox', 'data-panel': 'sandbox' }, toggle, el('h4', {}, `🧪 ${t('Sandbox')}`), body);
    toggle.onclick = () => { const hid = body.classList.toggle('hidden'); toggle.textContent = hid ? '+' : '–'; };
    if (matchMedia('(max-width: 760px)').matches) { body.classList.add('hidden'); toggle.textContent = '+'; }
    this.hideSandbox();
    this.sbox = node;
    this.root.append(node);
  }

  hideSandbox() { this.sbox?.remove(); this.sbox = null; }

  setFps(text: string | null) {
    this.fpsEl.classList.toggle('hidden', text === null);
    if (text !== null) this.fpsEl.textContent = text;
  }
}
