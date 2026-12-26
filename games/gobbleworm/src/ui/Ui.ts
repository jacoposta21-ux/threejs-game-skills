import { ICON } from './icons';
import { fmt, t, type Key } from '../core/i18n';
import * as sfx from '../core/audio';
import * as sdk from '../core/sdk';
import { cost, maxed, UPS } from '../game/economy';
import { ISLANDS } from '../game/islands';
import { SKINS } from '../game/worm';
import type { Game, RunResult } from '../game/Game';
import type { Mission } from '../core/save';

const $ = <T extends HTMLElement = HTMLElement>(s: string): T => { const e = document.querySelector<T>(s); if (!e) throw new Error(`missing ${s}`); return e; };
const css = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

export class Ui {
  quiet = false;
  private game!: Game;
  private el = { hud: $('#hud'), bar: $('#hunger i'), hunger: $('#hunger'), secs: $('#secs'), lvl: $('#lvl b'), lvlBar: $('#lvlbar i'), lvlBox: $('#lvl'), gold: $('#gold b'), pct: $('#pct b'), combo: $('#combo'), hint: $('#hint'), banner: $('#banner'), shop: $('#shop'), pause: $('#pausebox'), pops: $('#pops'), arrow: $('#arrow'), hp: $('#hp'), hpBar: $('#hp i'), hurt: $('#hurt'), toast: $('#toast'), leap: $<HTMLButtonElement>('#leap'), skins: $('#skins'), buff: $('#buff') };
  private pops: Array<{ e: HTMLElement; x: number; y: number; z: number; t: number }> = []; private popI = 0;
  private keys = ['W', 'A', 'S', 'D'];
  private hintKey = ''; private lastFrame = performance.now(); private doubled = false; private last: RunResult | null = null; private timers: Record<string, number> = {}; private busy = false; private txt = new Map<HTMLElement, string>();

  bind(game: Game): void {
    this.game = game;
    // Label the physical WASD keys with whatever this keyboard prints on them (ZQSD on AZERTY).
    const kb = (navigator as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
    kb?.getLayoutMap().then((m) => { this.keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((c, i) => m.get(c)?.toUpperCase() ?? this.keys[i]); this.hintKey = '?'; }).catch(() => { /* blocked in some iframes */ });
    for (let i = 0; i < 16; i++) { const e = document.createElement('div'); e.className = 'pop'; this.el.pops.append(e); this.pops.push({ e, x: 0, y: 0, z: 0, t: 9 }); }
    $('#hunger label').textContent = t('time'); $('#lvl span').textContent = t('grow'); $('#gold em').innerHTML = ICON.gold;
    $('#btn-pause').innerHTML = ICON.pause; this.el.leap.innerHTML = ICON.leap_u;
    const tap = (s: string, f: () => void): void => { $(s).addEventListener('click', (e) => { (e.currentTarget as HTMLElement).blur(); sfx.unlock(); sfx.play.click(); f(); }); };
    tap('#btn-pause', () => game.togglePause()); tap('#resume', () => game.togglePause()); tap('#quit', () => game.endRun());
    for (const s of ['#btn-mute', '#shop-mute']) tap(s, () => { game.save.muted = !game.save.muted; sfx.setMute({ user: game.save.muted }); game.persist(); this.muteIcon(); });
    tap('#open-skins', () => { this.renderSkins(); this.el.skins.hidden = false; }); tap('#close-skins', () => { this.el.skins.hidden = true; this.renderShop(); });
    $('#play').addEventListener('click', () => { sfx.unlock(); this.pressPlay(); });
    this.el.leap.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); sfx.unlock(); game.input.leap(); });
    $('#pausebox h2').textContent = t('paused'); $('#resume').textContent = t('resume'); $('#quit').textContent = t('quit'); $('#skins h2').textContent = t('skins'); $('#close-skins').textContent = t('close'); $('#open-skins').innerHTML = `${ICON.hanger}<i>${t('skins')}</i>`;
    document.body.classList.toggle('touch', sdk.isTouch()); this.muteIcon();
  }
  private muteIcon(): void { const h = this.game.save.muted ? ICON.mute : ICON.sound; $('#btn-mute').innerHTML = h; $('#shop-mute').innerHTML = h; }
  private set(e: HTMLElement, v: string): void { if (this.txt.get(e) !== v) { this.txt.set(e, v); e.textContent = v; } }

  async pressPlay(): Promise<void> {
    if (this.busy || this.el.shop.hidden || !this.el.skins.hidden) return;
    this.busy = true; sfx.play.click();
    // Natural break between two runs: the only midgame slot. The SDK paces it to one per 3 minutes.
    if (this.game.save.runs >= 2) await this.ad('midgame');
    this.busy = false; this.game.newRun();
  }
  private async ad(kind: 'midgame' | 'rewarded'): Promise<boolean> { document.body.classList.add('blocked'); const ok = await sdk.showAd(kind, (on) => sfx.setMute({ ad: !on })); document.body.classList.remove('blocked'); return ok; }

  showPlay(): void { this.el.shop.hidden = true; this.el.skins.hidden = true; this.el.hud.hidden = false; this.pops.forEach((p) => { p.t = 9; p.e.style.opacity = '0'; }); this.combo(0, 1); const isl = this.game.world.island; $('#pct em').innerHTML = ICON[isl.id]; this.el.arrow.innerHTML = `<b></b>${ICON[isl.id]}`; this.hintKey = '?'; }
  showPause(on: boolean): void { this.el.pause.hidden = !on; }
  showShop(r: RunResult | null): void { this.last = r; this.doubled = false; this.el.hud.hidden = true; this.el.shop.hidden = false; this.renderShop(); const g = this.game.claimDaily(); if (g) { this.toast(`${t('gift')}: +${g}`, ICON.star); sfx.play.star(); this.renderShop(); } if (r && r.unlocked >= 0) { this.toast(t('unlock')); } else if (r?.season) this.toast(t('season')); if (r?.done.length) sfx.play.star(); }

  private missionRow(m: Mission, done = false): string { const got = Math.min(m.n, m.got); return `<li class="${done ? 'done' : ''}"><span>${t(`m_${m.kind === 'cannon' ? 'dodge' : m.kind}` as Key, m.n)}</span><b>${done ? ICON.check : `${got}/${m.n}`}</b><em>+1${ICON.star}</em><i style="width:${100 * got / m.n}%"></i></li>`; }
  private renderShop(): void {
    const g = this.game, s = g.save, r = this.last;
    $('#shop-gold').innerHTML = `${ICON.gold}<b>${fmt(s.gold)}</b>`; $('#shop-star').innerHTML = `${ICON.star}<b>${s.stars}</b>`;
    $('#isles').innerHTML = ISLANDS.map((l, i) => `<button data-i="${i}" class="${i === s.island ? 'on' : ''}" ${i > s.unlocked ? 'disabled' : ''} aria-label="${t(l.id as Key)}">${i > s.unlocked ? ICON.lock : ICON[l.id]}<i>${i > s.unlocked ? '' : s.best[i] + '%'}</i></button>`).join('');
    $('#isles').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { sfx.play.click(); s.island = Number(b.dataset.i); g.persist(); this.renderShop(); }));
    $('#isle-name').innerHTML = `${t(ISLANDS[s.island].id as Key)}${s.season ? ` <small>★${s.season + 1}</small>` : ''}`;
    const res = $('#result');
    res.innerHTML = r ? `<h2>${r.cleared ? t('cleared') : t('results')}</h2><div class="sum"><span>${t('earned')}</span><b class="g">+${fmt(r.gold * (this.doubled ? 2 : 1))}</b><span>${t('eaten')}</span><b>${r.pct}%${r.best ? `<small>${t('newbest')}</small>` : ''}</b><span>${t('grow')}</span><b>${r.level}</b></div>` : '';
    const x2 = $<HTMLButtonElement>('#x2'); x2.hidden = !r || this.doubled || r.gold < 1 || !sdk.rewardedAvailable(); x2.innerHTML = `${ICON.video}<span>${t('x2')}</span>`;
    x2.onclick = async () => { if (this.busy || !r) return; this.busy = true; const ok = await this.ad('rewarded'); this.busy = false; if (ok) { this.doubled = true; s.gold += r.gold; g.persist(); sfx.play.buy(); } else this.toast(t('noad')); this.renderShop(); };
    $('#missions').innerHTML = (r?.done.map((d) => this.missionRow(d.m, true)).join('') ?? '') + s.missions.slice(0, Math.max(1, 3 - (r?.done.length ?? 0))).map((m) => this.missionRow(m)).join('');
    const grid = $('#ups'); grid.innerHTML = '';
    UPS.forEach((u, i) => {
      const l = s.up[i], m = maxed(i, l), c = cost(i, l), b = document.createElement('button'); b.disabled = m || s.gold < c; b.className = m ? 'max' : ''; b.dataset.up = u;
      b.innerHTML = `<em>${ICON[u]}</em><span>${t(u)}</span><small>${l}</small><b>${m ? t('max') : `${ICON.gold}${fmt(c)}`}</b>`;
      b.addEventListener('click', () => { if (g.buy(i)) { sfx.play.buy(); this.renderShop(); const n = grid.children[i] as HTMLElement; n.classList.add('bought'); } else sfx.play.deny(); }); grid.append(b);
    });
    $('#play').innerHTML = `${ICON.play}<span>${t(r ? 'again' : 'play')}</span>`;
    $('#open-skins').classList.toggle('dot', SKINS.some((k, i) => !s.skins.includes(i) && s.stars >= k.cost));
  }
  private renderSkins(): void {
    const g = this.game, s = g.save, box = $('#skinlist'); box.innerHTML = '';
    SKINS.forEach((k, i) => {
      const own = s.skins.includes(i), b = document.createElement('button'); b.className = s.skin === i ? 'on' : ''; b.disabled = !own && s.stars < k.cost;
      b.innerHTML = `<svg viewBox="0 0 80 56" stroke="#2a1740" stroke-width="2.5"><g>${[0, 1, 2, 3].map((j) => `<circle cx="${14 + j * 11}" cy="${40 - Math.sin(j * 1.1) * 12}" r="${9 + j * 1.6}" fill="${css(j % 2 ? k.a : k.b)}"/>`).join('')}<path d="M48 12l4-9 5 7 5-6 3 9z" fill="${css(k.fin)}"/><circle cx="58" cy="28" r="17" fill="${css(k.a)}"/><path d="M45 35c8 8 20 7 28-2-2 14-22 18-28 2z" fill="${css(k.belly)}"/><circle cx="53" cy="22" r="6" fill="#fff"/><circle cx="66" cy="22" r="6" fill="#fff"/><circle cx="55" cy="23" r="2.6" fill="#14131f"/><circle cx="67" cy="23" r="2.6" fill="#14131f"/></g></svg><b>${s.skin === i ? t('worn') : own ? t('equip') : `${ICON.star}${k.cost}`}</b>`;
      b.addEventListener('click', () => { if (g.buySkin(i)) { sfx.play.buy(); this.renderSkins(); } }); box.append(b);
    });
  }

  // ------------------------------------------------------------- in-run feedback
  pop(x: number, y: number, z: number, text: string, kind: string): void { if (this.quiet) return; const p = this.pops[this.popI = (this.popI + 1) % this.pops.length]; p.x = x; p.y = y; p.z = z; p.t = 0; if (kind === 'star') p.e.innerHTML = `${text}${ICON.star}`; else p.e.textContent = text; p.e.className = `pop ${kind}`; }
  private flash(e: HTMLElement, cls: string, ms: number, key: string): void { e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls); clearTimeout(this.timers[key]); this.timers[key] = window.setTimeout(() => e.classList.remove(cls), ms); }
  banner(text: string, kind: string): void { if (this.quiet) return; this.el.banner.textContent = text; this.el.banner.className = kind; this.flash(this.el.banner, 'show', 1300, 'banner'); }
  toast(text: string, icon = ''): void { if (this.quiet) return; this.el.toast.textContent = text; this.el.toast.insertAdjacentHTML('beforeend', icon); this.flash(this.el.toast, 'show', 2600, 'toast'); }
  combo(n: number, m: number): void { if (this.quiet) return; const e = this.el.combo; if (n < 3) { e.classList.remove('show'); return; } e.innerHTML = `<b>${n}</b><span>${t('combo')} ×${m.toFixed(1)}</span>`; e.classList.add('show'); e.style.setProperty('--h', String(Math.max(0, 48 - n))); if (n % 3 === 0) this.flash(e, 'bump', 160, 'combo'); }
  hurt(): void { if (!this.quiet) this.flash(this.el.hurt, 'show', 420, 'hurt'); }
  levelPulse(): void { if (!this.quiet) this.flash(this.el.lvlBox, 'bump', 400, 'lvl'); }
  hint(step: number, mode: string): void {
    const k = `${step}${mode}`; if (k === this.hintKey) return; this.hintKey = k; const e = this.el.hint; e.hidden = !step; if (!step) return;
    const touch = document.body.classList.contains('touch');
    const keys = step === 1 ? `<div class="keys">${this.keys.map((q) => `<kbd>${q}</kbd>`).join('')}</div>` : '<div class="keys"><kbd class="sp">SPACE</kbd></div>';
    e.innerHTML = `${touch ? (step === 1 ? '<div class="swipe"><i></i></div>' : `<div class="btnhint">${ICON.leap_u}</div>`) : `${keys}<div class="ms ${step === 2 ? 'click' : ''}">${ICON.mouse}</div>`}<span>${t(step === 1 ? 'move' : 'leap')}</span>`;
    this.el.leap.classList.toggle('call', step === 2);
  }

  frame(g: Game): void {
    const now = performance.now(), dt = Math.min(0.1, (now - this.lastFrame) / 1000); this.lastFrame = now; if (this.el.hud.hidden) return;
    const f = g.time / g.maxTime; this.el.bar.style.width = `${f * 100}%`; this.el.hunger.classList.toggle('low', g.time < 8); this.set(this.el.secs, String(Math.ceil(g.time)));
    this.set(this.el.lvl, String(g.level)); this.el.lvlBar.style.width = `${g.levelFrac() * 100}%`; this.set(this.el.gold, fmt(g.gold)); this.set(this.el.pct, `${Math.floor(100 * g.world.eaten / g.world.total)}%`);
    this.el.leap.style.setProperty('--cd', String(g.worm.airborne ? 1 : g.worm.cool / g.st.cool));
    this.el.buff.style.width = `${Math.max(g.frenzy / 6, g.magnet / 8) * 100}%`; this.el.buff.style.background = g.frenzy > 0 ? '#ff5a3c' : '#5cc9ff'; document.body.classList.toggle('frenzy', g.frenzy > 0 && g.phase === 'play');
    for (const p of this.pops) { if (p.t > 0.9) continue; if (g.phase !== 'pause') p.t += dt; const s = g.screen(p.x, p.y, p.z), k = p.t / 0.9; p.e.style.opacity = k >= 1 ? '0' : String(Math.min(1, (1 - k) * 2.2)); p.e.style.transform = `translate(${s.x}px,${s.y - 26 - k * 46}px) translate(-50%,-50%) scale(${1 + Math.max(0, 0.25 - p.t) * 2.4})`; }
    const it = g.target, hp = this.el.hp; if (it && !it.state && it.def.r >= 1.2) { const s = g.screen(it.x, Math.min(it.def.h * 0.75, 7) + 1, it.z); hp.style.opacity = '1'; hp.style.transform = `translate(${Math.max(60, Math.min(innerWidth - 60, s.x))}px,${Math.max(84, s.y)}px) translate(-50%,-50%)`; this.el.hpBar.style.width = `${100 * it.hp / it.max}%`; hp.classList.toggle('boss', it.def.kind === 'landmark'); } else hp.style.opacity = '0';
    // boss-snack compass
    const l = g.world.landmark, a = this.el.arrow; if (l.state || g.phase !== 'play') { a.style.opacity = '0'; return; }
    const W = innerWidth, H = innerHeight, s = g.screen(l.x, 3, l.z); if (!s.behind && s.x > 30 && s.x < W - 30 && s.y > 60 && s.y < H - 20) { a.style.opacity = '0'; return; }
    const dx = l.x - g.worm.x, dz = l.z - g.worm.z, an = Math.atan2(dz, dx), m = Math.min((W / 2 - 46) / Math.abs(Math.cos(an) || 1e-3), (H / 2 - (W < H ? 150 : 92)) / Math.abs(Math.sin(an) || 1e-3)); a.style.opacity = '1'; a.style.transform = `translate(${W / 2 + Math.cos(an) * m}px,${H / 2 + 26 + Math.sin(an) * m}px) translate(-50%,-50%)`; a.style.setProperty('--a', `${an}rad`);
  }
}
