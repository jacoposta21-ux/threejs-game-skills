// DOM UI: HUD, workshop, map, menus, settings, toasts and touch controls. Reads game state, dispatches intents.
import * as THREE from 'three';
import { TOOLS, TOOL_BY_ID, UPGRADES, dronePrice, ECONOMY, type ToolId, type UpgradeId } from '../config/economy';
import { DISTRICTS, LANDMARKS, STATIONS, type DistrictId } from '../world/layout';
import type { GameState, Settings } from '../game/State';
import { upgradeValue } from '../game/State';
import { TOOL_ICONS } from './icons';
import { ACHIEVEMENTS } from '../game/Progression';
import { TOOL_SKINS } from '../game/Tools';
import type { Input } from '../core/Input';

export interface UIActions {
  buyTool(id: ToolId): void;
  buyUpgrade(id: UpgradeId): void;
  buyDrone(): void;
  assignDrone(i: number, d: DistrictId | 'auto'): void;
  recallDrones(): void;
  selectTool(id: ToolId): void;
  setWaypoint(p: { x: number; z: number } | null): void;
  resume(): void;
  newGame(): void;
  continueGame(): void;
  quitToTitle(): void;
  resetPosition(): void;
  settingsChanged(s: Settings): void;
  toggleCreative(): void;
  photoMode(): void;
  setPalette(i: number): void;
  setSkin(i: number): void;
  modalOpened(open: boolean): void;
}

export interface DroneView {
  status: string;
  battery: number;
  paint: number;
  assign: DistrictId | 'auto';
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number) => Math.floor(n).toLocaleString('en-US');

export class UI {
  private toolbar = $('toolbar');
  private slots = new Map<ToolId, HTMLElement>();
  private toolName = document.createElement('div');
  private toolNameTimer = 0;
  private shopTab: 'tools' | 'upgrades' | 'drones' | 'style' = 'tools';
  private lastCoins = -1;
  private hintText = '';
  openModal: string | null = null;
  shopDirty = true;
  private floaterPool: HTMLElement[] = [];
  private stickTouch: number | null = null;
  private lookTouch: number | null = null;
  private lookLast = { x: 0, y: 0 };
  touchMode = false;
  /** automated capture: suppress transient overlays */
  testMode = false;
  private confirmCb: (() => void) | null = null;

  constructor(private readonly actions: UIActions, private readonly input: Input) {
    this.toolName.className = 'tool-name';
    $('hud').appendChild(this.toolName);
    for (const t of TOOLS) {
      const el = document.createElement('div');
      el.className = 'slot';
      el.style.setProperty('--slot-color', t.color);
      el.innerHTML = `<span class="key">${t.key}</span>${TOOL_ICONS[t.id]}`;
      el.title = t.name;
      el.addEventListener('click', () => this.actions.selectTool(t.id));
      this.toolbar.appendChild(el);
      this.slots.set(t.id, el);
    }
    document.querySelectorAll<HTMLElement>('[data-close]').forEach((b) => b.addEventListener('click', () => this.closeModal()));
    $('p-resume').addEventListener('click', () => this.actions.resume());
    $('p-settings').addEventListener('click', () => this.open('settings'));
    $('p-achievements').addEventListener('click', () => this.open('achievements'));
    $('p-reset').addEventListener('click', () => this.actions.resetPosition());
    $('p-quit').addEventListener('click', () => this.actions.quitToTitle());
    $('p-creative').addEventListener('click', () => this.actions.toggleCreative());
    $('p-photo').addEventListener('click', () => this.actions.photoMode());
    $('btn-continue').addEventListener('click', () => this.actions.continueGame());
    $('btn-new').addEventListener('click', () => this.actions.newGame());
    $('btn-title-settings').addEventListener('click', () => this.open('settings'));
    $('confirm-no').addEventListener('click', () => this.closeModal());
    $('confirm-yes').addEventListener('click', () => {
      const cb = this.confirmCb;
      this.closeModal();
      cb?.();
    });
    $('celebrate-ok').addEventListener('click', () => this.actions.resume());
    this.setupTouch();
  }

  // ---------- screens ----------
  loading(p: number, text: string): void {
    $('load-fill').style.width = `${Math.round(p * 100)}%`;
    $('load-text').textContent = text;
  }

  showTitle(hasSave: boolean): void {
    $('loading').classList.add('hidden');
    $('title').classList.remove('hidden');
    $('hud').classList.add('hidden');
    $('touch').classList.add('hidden');
    $('btn-continue').classList.toggle('hidden', !hasSave);
    $('btn-new').classList.toggle('primary', !hasSave);
  }

  showGame(): void {
    $('title').classList.add('hidden');
    $('loading').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('touch').classList.toggle('hidden', !this.touchMode);
  }

  setHudVisible(v: boolean): void {
    $('hud').style.visibility = v ? 'visible' : 'hidden';
    $('touch').style.visibility = v ? 'visible' : 'hidden';
  }

  clickToPlay(show: boolean): void {
    $('click-to-play').classList.toggle('hidden', !show || this.touchMode || this.testMode || this.openModal !== null);
  }

  // ---------- modals ----------
  open(name: 'shop' | 'map' | 'pause' | 'settings' | 'achievements' | 'celebration' | 'confirm'): void {
    for (const n of ['shop', 'map', 'pause', 'settings', 'achievements', 'celebration', 'confirm']) $(n).classList.add('hidden');
    $(name).classList.remove('hidden');
    this.openModal = name;
    this.shopDirty = true;
    $('click-to-play').classList.add('hidden');
    this.actions.modalOpened(true);
  }

  closeModal(): void {
    const was = this.openModal;
    for (const n of ['shop', 'map', 'pause', 'settings', 'achievements', 'celebration', 'confirm']) $(n).classList.add('hidden');
    this.openModal = null;
    if (was === null) return;
    if (was === 'settings' && !$('title').classList.contains('hidden')) return;
    this.actions.modalOpened(false);
  }

  confirm(title: string, text: string, cb: () => void): void {
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    this.confirmCb = cb;
    this.open('confirm');
  }

  // ---------- HUD ----------
  updateHud(state: GameState, o: {
    capacity: number; district: DistrictId; districtPct: number; island: number; objective: string; prompt: string | null; crosshair: 'none' | 'target' | 'done' | 'far'; cooldown: number; creative: boolean;
  }): void {
    if (state.coins !== this.lastCoins) {
      $('coin-value').textContent = o.creative ? '∞' : fmt(state.coins);
      if (state.coins > this.lastCoins && this.lastCoins >= 0) {
        const c = $('coins');
        c.classList.remove('bump');
        void c.offsetWidth;
        c.classList.add('bump');
      }
      this.lastCoins = state.coins;
      this.shopDirty = true;
    }
    const d = DISTRICTS.find((q) => q.id === o.district)!;
    $('district-name').textContent = o.creative ? `${d.name} · Creative` : d.name;
    $('district-pct').textContent = `${Math.floor(o.districtPct * 100)}%`;
    const ring = $('district-ring') as unknown as SVGCircleElement;
    ring.style.strokeDashoffset = String(113.1 * (1 - o.districtPct));
    ring.style.stroke = d.color;
    $('objective-line').textContent = o.objective;
    $('island-value').textContent = `${(o.island * 100).toFixed(1)}%`;
    const frac = o.creative ? 1 : Math.max(0, Math.min(1, state.paint / o.capacity));
    $('tank-fill').style.height = `${frac * 100}%`;
    $('tank-wave').style.bottom = `calc(${frac * 100}% - 3px)`;
    $('tank-value').textContent = o.creative ? '∞' : `${Math.floor(state.paint)}`;
    $('paint-tank').classList.toggle('low', !o.creative && frac < 0.15);
    for (const [id, el] of this.slots) {
      el.classList.toggle('active', id === state.tool);
      el.classList.toggle('locked', !state.tools.includes(id));
    }
    const wslot = this.slots.get('wave')!;
    let cd = wslot.querySelector<HTMLElement>('.cd');
    if (o.cooldown > 0) {
      if (!cd) {
        cd = document.createElement('div');
        cd.className = 'cd';
        wslot.appendChild(cd);
      }
      cd.style.transform = `scaleY(${o.cooldown})`;
    } else cd?.remove();
    const pr = $('prompt');
    if (o.prompt && !this.testMode) {
      pr.innerHTML = o.prompt;
      pr.classList.remove('hidden');
    } else pr.classList.add('hidden');
    const ch = $('crosshair');
    ch.className = o.crosshair === 'none' ? '' : o.crosshair;
    this.toolNameTimer -= 1 / 60;
    if (this.toolNameTimer <= 0) this.toolName.classList.remove('show');
  }

  announceTool(id: ToolId): void {
    this.toolName.textContent = TOOL_BY_ID[id].name;
    this.toolName.classList.add('show');
    this.toolNameTimer = 1.6;
  }

  hint(text: string | null): void {
    const el = $('hint');
    if (!text) {
      el.classList.add('hidden');
      this.hintText = '';
      return;
    }
    if (text !== this.hintText) {
      el.textContent = text;
      el.classList.remove('hidden');
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
      this.hintText = text;
    }
  }

  toast(text: string, sub = '', color = '#ff7a59', big = false, ms = 3200): void {
    if (this.testMode) return;
    const el = document.createElement('div');
    el.className = `toast${big ? ' big' : ''}`;
    el.style.setProperty('--toast-color', color);
    el.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
    const box = $('toasts');
    box.appendChild(el);
    while (box.children.length > 4) box.firstElementChild?.remove();
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 450);
    }, ms);
  }

  floater(text: string, x: number, y: number, bonus = false): void {
    const el = this.floaterPool.pop() ?? document.createElement('div');
    el.className = `floater${bonus ? ' bonus' : ''}`;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    $('floaters').appendChild(el);
    setTimeout(() => {
      el.remove();
      if (this.floaterPool.length < 30) this.floaterPool.push(el);
    }, 1000);
  }

  waypoint(screen: { x: number; y: number; visible: boolean; dist: number; label: string } | null): void {
    const el = $('waypoint');
    if (!screen) {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    el.style.left = `${screen.x}px`;
    el.style.top = `${screen.y}px`;
    el.querySelector('span')!.textContent = `${screen.label} · ${Math.round(screen.dist)} m`;
  }

  perf(text: string | null): void {
    const el = $('perf');
    el.classList.toggle('hidden', !text);
    if (text) el.textContent = text;
  }

  cinema(on: boolean, text = ''): void {
    $('cinema').classList.toggle('hidden', !on);
    $('cinema-text').textContent = text;
  }

  saveStatus(text: string): void {
    $('save-status').textContent = text;
  }

  pauseMenu(completed: boolean, creative: boolean): void {
    $('p-creative').classList.toggle('hidden', !completed);
    $('p-creative').textContent = creative ? 'Exit Creative Mode' : 'Creative Mode';
    $('p-photo').classList.toggle('hidden', false);
    this.open('pause');
  }

  // ---------- shop ----------
  renderShop(state: GameState, drones: DroneView[], island: number): void {
    if (!this.shopDirty || this.openModal !== 'shop') return;
    this.shopDirty = false;
    $('shop-coins').textContent = fmt(state.coins);
    const tabs = $('shop-tabs');
    const tabDefs: [typeof this.shopTab, string][] = [['tools', 'Tools'], ['upgrades', 'Upgrades'], ['drones', 'Drones'], ['style', 'Style']];
    tabs.innerHTML = '';
    for (const [id, label] of tabDefs) {
      const b = document.createElement('button');
      b.className = `tab${this.shopTab === id ? ' on' : ''}`;
      b.textContent = label;
      b.addEventListener('click', () => {
        this.shopTab = id;
        this.shopDirty = true;
        this.renderShop(state, drones, island);
      });
      tabs.appendChild(b);
    }
    const body = $('shop-body');
    body.innerHTML = '';
    const card = (color: string, html: string, btn: { label: string; disabled: boolean; onClick: () => void } | null, owned = false) => {
      const c = document.createElement('div');
      c.className = `card${owned ? ' owned' : ''}`;
      c.style.setProperty('--card-color', color);
      c.innerHTML = html;
      if (btn) {
        const b = document.createElement('button');
        b.className = `btn${btn.disabled ? '' : ' primary'}`;
        b.textContent = btn.label;
        b.disabled = btn.disabled;
        b.addEventListener('click', () => {
          btn.onClick();
          this.shopDirty = true;
          this.renderShop(state, drones, island);
        });
        c.appendChild(b);
      }
      body.appendChild(c);
    };
    if (this.shopTab === 'tools') {
      for (const t of TOOLS) {
        const owned = state.tools.includes(t.id);
        const r = upgradeValue(state, 'radius'), sp = upgradeValue(state, 'speed'), rg = upgradeValue(state, 'range');
        const statRows = t.id === 'drones'
          ? `<span>Drones</span><b>${state.drones.count} owned</b>`
          : t.id === 'wave'
            ? `<span>Radius</span><b>${(t.radius * Math.sqrt(r)).toFixed(0)} m</b><span>Cost</span><b>${t.shotCost} paint · ${t.interval}s cooldown</b>`
            : `<span>Range</span><b>${(t.range * rg).toFixed(1)} m</b><span>Radius</span><b>${(t.radius * r).toFixed(2)} m</b><span>Flow</span><b>${Math.round(t.rate * sp)}</b><span>Paint/m²</span><b>${t.paintPerM2.toFixed(2)}${t.shotCost ? ` · ${t.shotCost}/shot` : ''}</b>`;
        const locked = island * 100 < t.requiresIsland;
        const html = `<div class="head">${TOOL_ICONS[t.id]}<div><h3>${t.name}</h3><div class="sub">Key ${t.key}</div></div></div><p>${t.blurb}</p><div class="stats">${statRows}</div>${locked && !owned ? `<div class="req">Requires ${t.requiresIsland}% island restored</div>` : ''}`;
        card(t.color, html, owned ? { label: state.tool === t.id ? 'Equipped' : 'Equip', disabled: state.tool === t.id, onClick: () => this.actions.selectTool(t.id) } : { label: `Buy · ${fmt(t.price)}`, disabled: locked || state.coins < t.price, onClick: () => this.actions.buyTool(t.id) }, owned);
      }
    } else if (this.shopTab === 'upgrades') {
      for (const u of UPGRADES) {
        if (u.group === 'drones') continue;
        if (u.needsTool && !state.tools.includes(u.needsTool)) continue;
        this.upgradeCard(state, u.id, card);
      }
    } else if (this.shopTab === 'drones') {
      if (!state.tools.includes('drones')) {
        card('#59cd90', `<div class="head">${TOOL_ICONS.drones}<h3>Drone Controller required</h3></div><p>Buy the Drone Controller in Tools to start automating restoration. Drones paint real surfaces, earn coins for new colour, and recharge at drone pads in the Village, Ironworks and Spectrum City.</p>`, null);
      } else {
        const price = dronePrice(state.drones.count);
        const maxed = state.drones.count >= ECONOMY.drone.maxDrones;
        card('#59cd90', `<div class="head">${TOOL_ICONS.drones}<div><h3>Add a drone</h3><div class="sub">${state.drones.count}/${ECONOMY.drone.maxDrones} drones</div></div></div><p>Another autonomous painter for your fleet.</p>`, { label: maxed ? 'Fleet full' : `Buy · ${fmt(price)}`, disabled: maxed || state.coins < price, onClick: () => this.actions.buyDrone() });
        drones.forEach((d, i) => {
          const c = document.createElement('div');
          c.className = 'card';
          c.style.setProperty('--card-color', '#59cd90');
          c.innerHTML = `<h3>Drone ${i + 1}</h3><div class="stats"><span>Status</span><b>${d.status}</b><span>Battery</span><b>${Math.round(d.battery * 100)}%</b><span>Paint</span><b>${Math.round(d.paint * 100)}%</b></div>`;
          const sel = document.createElement('select');
          sel.className = 'btn';
          sel.innerHTML = `<option value="auto">Auto (current district)</option>${DISTRICTS.map((q) => `<option value="${q.id}">${q.name}</option>`).join('')}`;
          sel.value = d.assign;
          sel.addEventListener('change', () => this.actions.assignDrone(i, sel.value as DistrictId | 'auto'));
          c.appendChild(sel);
          body.appendChild(c);
        });
        if (drones.length) card('#e46d4f', '<h3>Recall fleet</h3><p>Send every drone back to its charging pad.</p>', { label: 'Recall all', disabled: false, onClick: () => this.actions.recallDrones() });
        for (const u of UPGRADES) if (u.group === 'drones') this.upgradeCard(state, u.id, card);
      }
    } else {
      const palettes = ['Natural', 'Candy', 'Sunset', 'Vivid'];
      const unlocked = state.completed || state.creative;
      palettes.forEach((p, i) => card(['#7fc97a', '#ff5d8f', '#f29e4c', '#b07de8'][i], `<h3>${p} palette</h3><p>${i === 0 ? 'The island\'s original colours.' : 'Alternative colour palette — unlocked by restoring the whole island.'}</p>`, { label: state.palette === i ? 'Active' : i === 0 || unlocked ? 'Use' : 'Locked', disabled: state.palette === i || (i > 0 && !unlocked), onClick: () => this.actions.setPalette(i) }));
      TOOL_SKINS.forEach((s, i) => {
        const need = i * 10;
        const ok = state.crystals.length >= need;
        card(s.tint && s.tint !== 'rainbow' ? s.tint : '#ffd166', `<h3>${s.name} tools</h3><p>${i === 0 ? 'Standard finish.' : `Cosmetic finish. Unlocks with ${need} Color Crystals (${state.crystals.length}/30).`}</p>`, { label: state.skin === i ? 'Active' : ok ? 'Use' : 'Locked', disabled: state.skin === i || !ok, onClick: () => this.actions.setSkin(i) });
      });
    }
  }

  private upgradeCard(state: GameState, id: UpgradeId, card: (color: string, html: string, btn: { label: string; disabled: boolean; onClick: () => void } | null, owned?: boolean) => void): void {
    const u = UPGRADES.find((q) => q.id === id)!;
    const lvl = state.upgrades[id];
    const max = lvl >= u.prices.length;
    const cur = u.levels[lvl];
    const next = max ? null : u.levels[lvl + 1];
    const pips = u.prices.map((_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
    const color = u.group === 'drones' ? '#59cd90' : u.group === 'movement' ? '#5aa9e6' : '#ff7a59';
    const html = `<h3>${u.name}</h3><p>${u.blurb}</p><div class="pips">${pips}</div><div class="stats"><span>Now</span><b>${u.format(cur)}</b>${next !== null ? `<span>Next</span><b><em>${u.format(next)}</em></b>` : ''}</div>`;
    card(color, html, { label: max ? 'Maxed' : `Upgrade · ${fmt(u.prices[lvl])}`, disabled: max || state.coins < u.prices[lvl], onClick: () => this.actions.buyUpgrade(id) }, max);
  }

  // ---------- map ----------
  renderMapSide(progress: Record<DistrictId, number>, towers: Partial<Record<DistrictId, boolean>>, onPick: (p: { x: number; z: number }, label: string) => void): void {
    const side = $('map-side');
    side.innerHTML = '';
    for (const d of DISTRICTS) {
      const row = document.createElement('div');
      row.className = 'drow';
      row.innerHTML = `<span class="dot" style="background:${d.color}"></span><span style="width:130px">${d.name}${towers[d.id] ? ' ✦' : ''}</span><span class="bar"><i style="width:${progress[d.id] * 100}%;background:${d.color}"></i></span><b>${Math.floor(progress[d.id] * 100)}%</b>`;
      row.addEventListener('click', () => onPick(d.tower, `${d.name} tower`));
      side.appendChild(row);
    }
    const h = document.createElement('div');
    h.className = 'sub';
    h.style.marginTop = '8px';
    h.textContent = 'Landmarks — click to set a marker';
    side.appendChild(h);
    for (const l of LANDMARKS) {
      const row = document.createElement('div');
      row.className = 'drow lm';
      row.textContent = `◆ ${l.name}`;
      row.addEventListener('click', () => onPick(l.pos, l.name));
      side.appendChild(row);
    }
    for (const s of STATIONS.filter((q) => q.kind === 'workshop')) {
      const row = document.createElement('div');
      row.className = 'drow lm';
      row.textContent = `⚒ Workshop (${DISTRICTS.find((d) => d.id === s.district)!.name})`;
      row.addEventListener('click', () => onPick(s.pos, 'Workshop'));
      side.appendChild(row);
    }
    const clr = document.createElement('div');
    clr.className = 'drow lm';
    clr.textContent = '✕ Clear marker';
    clr.addEventListener('click', () => this.actions.setWaypoint(null));
    side.appendChild(clr);
  }

  // ---------- settings ----------
  renderSettings(s: Settings): void {
    const body = $('settings-body');
    body.innerHTML = '';
    const range = (label: string, key: keyof Settings, min: number, max: number, step: number) => {
      const l = document.createElement('label');
      l.innerHTML = `<span>${label}</span>`;
      const i = document.createElement('input');
      i.type = 'range';
      i.min = String(min);
      i.max = String(max);
      i.step = String(step);
      i.value = String(s[key]);
      i.addEventListener('input', () => {
        (s[key] as number) = Number(i.value);
        this.actions.settingsChanged(s);
      });
      l.appendChild(i);
      body.appendChild(l);
    };
    const check = (label: string, key: keyof Settings) => {
      const l = document.createElement('label');
      l.innerHTML = `<span>${label}</span>`;
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.checked = Boolean(s[key]);
      i.addEventListener('change', () => {
        (s[key] as boolean) = i.checked;
        this.actions.settingsChanged(s);
      });
      l.appendChild(i);
      body.appendChild(l);
    };
    range('Mouse sensitivity', 'sensitivity', 0.2, 3, 0.05);
    range('Field of view', 'fov', 60, 100, 1);
    range('Music', 'music', 0, 1, 0.05);
    range('Effects', 'sfx', 0, 1, 0.05);
    range('Ambience', 'ambience', 0, 1, 0.05);
    const ql = document.createElement('label');
    ql.innerHTML = '<span>Graphics quality</span>';
    const sel = document.createElement('select');
    sel.innerHTML = '<option value="auto">Auto (adaptive)</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>';
    sel.value = s.quality;
    sel.addEventListener('change', () => {
      s.quality = sel.value as Settings['quality'];
      this.actions.settingsChanged(s);
    });
    ql.appendChild(sel);
    body.appendChild(ql);
    check('Reduced camera motion', 'reducedMotion');
    check('Auto-paint (click toggles painting)', 'autoPaint');
    check('Invert mouse Y', 'invertY');
    check('Show performance overlay', 'showFps');
  }

  renderAchievements(unlocked: string[]): void {
    $('ach-body').innerHTML = ACHIEVEMENTS.map((a) => `<div class="ach${unlocked.includes(a.id) ? ' on' : ''}"><div><b>${a.name}</b><span>${a.desc}</span></div></div>`).join('');
  }

  celebrate(items: string[]): void {
    $('celebration-list').innerHTML = items.map((i) => `<li>${i}</li>`).join('');
    this.open('celebration');
  }

  // ---------- touch ----------
  private setupTouch(): void {
    const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.touchMode = isTouch;
    this.input.touchActive = isTouch;
    const stick = $('stick'), knob = $('stick-knob'), look = $('look-zone');
    const stickEnd = () => {
      this.stickTouch = null;
      this.input.moveX = 0;
      this.input.moveY = 0;
      knob.style.transform = '';
    };
    stick.addEventListener('pointerdown', (e) => {
      this.stickTouch = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickTouch) return;
      const r = stick.getBoundingClientRect();
      let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(dx, dy);
      if (l > 1) {
        dx /= l;
        dy /= l;
      }
      this.input.moveX = dx;
      this.input.moveY = -dy;
      knob.style.transform = `translate(${dx * 38}px, ${dy * 38}px)`;
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(ev, stickEnd);
    look.addEventListener('pointerdown', (e) => {
      this.lookTouch = e.pointerId;
      this.lookLast = { x: e.clientX, y: e.clientY };
      look.setPointerCapture(e.pointerId);
    });
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookTouch) return;
      this.input.lookDX += (e.clientX - this.lookLast.x) * 2.2;
      this.input.lookDY += (e.clientY - this.lookLast.y) * 2.2;
      this.lookLast = { x: e.clientX, y: e.clientY };
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) look.addEventListener(ev, () => (this.lookTouch = null));
    const hold = (id: string, down: () => void, up: () => void) => {
      const el = $(id);
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture(e.pointerId);
        el.classList.add('active');
        down();
      });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(ev, () => {
        el.classList.remove('active');
        up();
      });
    };
    hold('t-paint', () => (this.input.paintHeld = true), () => (this.input.paintHeld = false));
    hold('t-jump', () => this.input.keys.add('Space'), () => this.input.keys.delete('Space'));
    hold('t-use', () => this.input.pressed.add('KeyE'), () => {});
    hold('t-next', () => (this.input.wheel += 1), () => {});
    hold('t-menu', () => this.input.pressed.add('Escape'), () => {});
    hold('t-shop', () => this.input.pressed.add('Tab'), () => {});
    hold('t-map', () => this.input.pressed.add('KeyM'), () => {});
    window.addEventListener('blur', () => {
      stickEnd();
      this.input.paintHeld = false;
    });
  }

  worldToScreen(p: THREE.Vector3, camera: THREE.Camera, w: number, h: number): { x: number; y: number; visible: boolean } {
    const v = p.clone().project(camera);
    return { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, visible: v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 };
  }
}
