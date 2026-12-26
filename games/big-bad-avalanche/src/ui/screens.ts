import { MOUNTAINS, MOUNTAIN_LENGTH, PROPS, RIDERS, SNACKS, UPGRADES, ZONES, propName, upgradeCost } from '../sim/config';
import type { PropId, RiderId, UpgradeId } from '../sim/config';
import { completion, DAILY, fmt, payTotal, snackCount, snackKey, snackReward, SNACK_TOTAL } from '../sim/progress';
import type { RunResult, Save } from '../sim/progress';
import type { EndReason } from '../sim/run';
import { fmtSize } from '../view/stage';
import { button, el, setText } from './dom';
import { ICON } from './icons';

export interface Payday { reason: EndReason; res: RunResult; dist: number; size: number; need: number; had: number; zone: number; eaten: number; bonusReady: boolean }

export interface ScreenActions {
  buy: (id: UpgradeId) => boolean;
  go: () => void;
  rider: (id: RiderId) => boolean;
  mountain: (i: number) => void;
  setting: (k: 'music' | 'sfx' | 'shake') => boolean;
  click: () => void;
  bonus: () => void;
  propImg: (id: PropId, m: number) => string;
  riderImg: (id: RiderId) => string;
}

const UP_COLOR: Record<UpgradeId, string> = { pack: '#a9d2f7', freeze: '#8fe3f5', fluff: '#cfe3f8', greed: '#ffe08a', jaws: '#ffb3a8', gravity: '#b9d7ff', surge: '#ffd98a', reach: '#b5efe6', core: '#cdd4ff' };
const PREFER: Record<EndReason, UpgradeId[]> = { wall: ['pack', 'jaws', 'fluff'], melt: ['freeze', 'fluff', 'pack'], crash: ['core', 'jaws', 'pack'], clear: ['greed', 'pack', 'jaws'] };
const coin = `<i class="ic">${ICON.coin}</i>`;

export class Screens {
  private readonly root = el('div');
  private readonly a: ScreenActions;
  private readonly m: { save: Save; pay: Payday | null } = { save: null as unknown as Save, pay: null };
  private shopEl: HTMLElement | null = null;
  private wallet: HTMLElement | null = null;
  private readonly cards = new Map<UpgradeId, HTMLButtonElement>();
  private modal: HTMLElement | null = null;
  private shownCoins = 0;
  private raf = 0;
  /** Guards against a frantic last click landing on a button. */
  private openedAt = 0;

  constructor(parent: HTMLElement, a: ScreenActions) {
    this.a = a;
    this.root.id = 'screens';
    parent.append(this.root);
  }

  get open(): boolean { return this.shopEl !== null || this.modal !== null; }
  get modalOpen(): boolean { return this.modal !== null; }
  get shopOpen(): boolean { return this.shopEl !== null; }

  // ---------------------------------------------------------------- shop
  shop(save: Save, pay: Payday | null): void {
    this.closeAll();
    this.m.save = save;
    this.m.pay = pay;
    this.openedAt = performance.now();
    const s = el('div', 'screen');
    const shop = el('div', 'shop');
    shop.append(this.slip(save, pay));
    const ups = el('div', 'ups');
    this.cards.clear();
    UPGRADES.forEach((u, i) => {
      const b = button('up', `<div class="pic" style="--c:${UP_COLOR[u.id]}"><i class="ic">${ICON[u.id]}</i></div><div class="txt"><h3>${u.name}</h3><p>${u.desc}</p><p class="eff"></p></div><div class="buy"><small></small><span class="c"></span></div>`, `${u.name}: ${u.desc}`, () => this.tryBuy(u.id));
      b.dataset.key = String(i + 1);
      this.cards.set(u.id, b);
      ups.append(b);
    });
    shop.append(ups);
    const foot = el('div', 'foot');
    this.wallet = el('div', 'panel wallet num', `${coin}<span></span>`);
    const tabs = el('div', 'tabs');
    const tab = (icon: string, name: string, dot: string, fn: () => void): void => { tabs.append(button('tab', `<i class="ic">${ICON[icon]}</i>${name}${dot ? `<b class="dot num">${dot}</b>` : ''}`, name, () => { this.a.click(); fn(); })); };
    const canRider = RIDERS.some((r) => !save.riders.includes(r.id) && !r.need && save.coins >= r.price);
    tab('rider', 'Riders', canRider ? '!' : '', () => this.riders());
    tab('book', 'Snacks', pay && pay.res.newSnacks.length ? `+${pay.res.newSnacks.length}` : '', () => this.book());
    tab('mountain', 'Peaks', pay?.res.unlockedMountain !== null && pay ? 'NEW' : '', () => this.peaks());
    const go = button('go', save.runs === 0 ? 'SLIDE!' : 'SLIDE AGAIN', 'Slide again', () => { if (performance.now() - this.openedAt > 350) this.a.go(); });
    go.id = 'go';
    foot.append(this.wallet, tabs, go);
    shop.append(foot);
    s.append(shop);
    this.root.append(s);
    this.shopEl = s;
    this.shownCoins = pay ? Math.max(0, save.coins - payTotal(pay.res)) : save.coins;
    this.refresh();
    this.countTo(save.coins, 900);
  }

  private slip(save: Save, pay: Payday | null): HTMLElement {
    const p = el('div', 'panel snow slip');
    const m = save.mountain;
    const M = MOUNTAINS[m];
    if (!pay) {
      const pct = completion(save);
      p.innerHTML = `<h2>${M.name}</h2><div class="why">${M.tagline}</div><div class="rows"><div><span>Best slide</span><b>${m1(save.best[m])} m</b></div><div><span>Biggest size</span><b>${fmtSize(save.bestSize)}</b></div><div><span>Snacks found</span><b>${snackCount(save)}/${SNACK_TOTAL}</b></div><div><span>World eaten</span><b>${pct}%</b></div></div>`;
      p.append(this.goalBox(save));
      return p;
    }
    const wall = ZONES[pay.zone];
    const title: Record<EndReason, string> = { clear: 'You reached the sea!', wall: 'Splat!', crash: 'Crunched!', melt: 'You melted!' };
    const why: Record<EndReason, string> = {
      clear: `${M.name} is all yours. Everything on it, too.`,
      wall: `The ${wall.wallName} needs size ${fmtSize(pay.need)}. You brought ${fmtSize(pay.had)}.`,
      crash: 'Red rings mean too big. Swing around them!',
      melt: `${M.zoneNames[pay.zone]} was too warm. Eat faster or freeze deeper.`,
    };
    const r = pay.res;
    const rows: string[] = [`<div><span>${m1(pay.dist)} m${r.record ? ' <b class="good">New best!</b>' : ''}</span><b>${coin1(r.coins)}</b></div>`];
    if (r.firstBonus) rows.push(`<div><span class="good">First slide bonus</span><b class="good">${coin1(r.firstBonus)}</b></div>`);
    for (const d of r.doneMissions) rows.push(`<div><span class="good">✔ ${d.text}</span><b class="good">${coin1(d.reward)}</b></div>`);
    if (r.newSnacks.length) rows.push(`<div><span>New: ${r.newSnacks.slice(0, 3).map((i) => propName(i, M.key)).join(', ')}${r.newSnacks.length > 3 ? ` +${r.newSnacks.length - 3}` : ''}</span><b>${coin1(r.snackCoins)}</b></div>`);
    for (const id of r.newRiders) rows.push(`<div><span class="good">New rider: ${RIDERS.find((x) => x.id === id)!.name}</span><b class="good">FREE</b></div>`);
    p.innerHTML = `<h2>${title[pay.reason]}</h2><div class="why">${why[pay.reason]}</div><div class="rows">${rows.join('')}</div>`;
    if (r.unlockedMountain !== null) p.append(button('wide', `<i class="ic">${ICON.mountain}</i>New: ${MOUNTAINS[r.unlockedMountain].name}`, 'New mountain', () => { this.a.click(); this.peaks(); }));
    else p.append(this.goalBox(save));
    const total = payTotal(r);
    if (pay.bonusReady) {
      const b = button('wide', `<i class="ic">${ICON.film}</i>Double: +${fmt(total)}`, 'Watch an ad to double your coins', () => this.a.bonus());
      b.id = 'bonus';
      b.style.setProperty('--c', '#d9c2f0');
      p.append(b);
    }
    const t = el('div', 'total', `<span>Payday</span><span class="num">${coin}+${fmt(total)}</span>`);
    p.append(t);
    return p;
  }

  private goalBox(save: Save): HTMLElement {
    const m = save.mountain;
    const best = save.best[m];
    let at = 0;
    const i = ZONES.findIndex((z) => { at += z.length; return best < at - 5; });
    if (i < 0) return el('div', 'goal', `Peak cleared ${fmt(save.cleared[m])}x. ${m < MOUNTAINS.length - 1 ? 'Try the next one in Peaks!' : 'Go for a size record!'}`);
    const pct = Math.min(100, (best / at) * 100);
    return el('div', 'goal', `Next goal: smash the ${ZONES[i].wallName} at ${m1(at)} m<div class="g"><i style="width:${pct}%"></i></div>`);
  }

  /** The doubled pay-out arrived: re-count and retire the button. */
  bonusPaid(save: Save, amount: number): void {
    document.getElementById('bonus')?.remove();
    this.root.querySelector('.slip .total .num')!.innerHTML = `${coin}+${fmt(amount * 2)}`;
    this.refresh();
    this.countTo(save.coins, 900);
  }

  tryBuy(id: UpgradeId): void {
    if (!this.shopEl || performance.now() - this.openedAt < 250) return;
    if (!this.a.buy(id)) return;
    const b = this.cards.get(id)!;
    b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit');
    this.refresh();
    this.countTo(this.m.save.coins, 250);
  }
  buyIndex(i: number): void { const u = UPGRADES[i]; if (u) this.tryBuy(u.id); }

  private refresh(): void {
    const s = this.m.save;
    const cost = (id: UpgradeId): number => upgradeCost(id, s.levels[id]);
    const afford = UPGRADES.filter((u) => s.levels[u.id] < u.max && cost(u.id) <= s.coins);
    let pick: UpgradeId | null = null;
    for (const id of PREFER[this.m.pay?.reason ?? 'melt']) if (afford.some((u) => u.id === id)) { pick = id; break; }
    if (!pick && afford.length) pick = afford.reduce((a, b) => (cost(a.id) <= cost(b.id) ? a : b)).id;
    for (const u of UPGRADES) {
      const b = this.cards.get(u.id)!;
      const l = s.levels[u.id];
      const max = l >= u.max;
      b.classList.toggle('max', max);
      b.classList.toggle('poor', !max && cost(u.id) > s.coins);
      b.classList.toggle('best', pick === u.id);
      b.querySelector('.eff')!.innerHTML = max ? `<b>${u.show(l)}</b>` : `${u.show(l)} → <b>${u.show(l + 1).replace('Size ', '')}</b>`;
      setText(b.querySelector('small')!, `Lv ${l}`);
      b.querySelector('.c')!.innerHTML = max ? 'MAX' : `${coin}${fmt(cost(u.id))}`;
    }
    document.getElementById('go')?.classList.toggle('pulse', afford.length === 0);
  }

  private countTo(v: number, ms: number): void {
    cancelAnimationFrame(this.raf);
    const from = this.shownCoins;
    const t0 = performance.now();
    const out = this.wallet?.querySelector('span');
    const tick = (): void => {
      const k = Math.min(1, (performance.now() - t0) / ms);
      this.shownCoins = from + (v - from) * (1 - (1 - k) ** 3);
      if (out) setText(out, fmt(k === 1 ? v : this.shownCoins));
      if (k < 1) this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  // ---------------------------------------------------------------- boards
  private board(title: string, small = false): { box: HTMLElement; body: HTMLElement } {
    this.closeModal();
    const s = el('div', 'screen');
    const box = el('div', `panel snow box${small ? ' small' : ''}`);
    if (!small) {
      const hd = el('div', 'hd', `<h2>${title}</h2>`);
      hd.append(button('sq', ICON.close, 'Close', () => { this.a.click(); this.closeModal(); }));
      box.append(hd);
    } else box.append(el('h2', '', title));
    s.append(box);
    this.root.append(s);
    this.modal = s;
    return { box, body: box };
  }

  closeModal(): void { this.modal?.remove(); this.modal = null; }
  closeAll(): void { this.closeModal(); cancelAnimationFrame(this.raf); this.shopEl?.remove(); this.shopEl = null; this.wallet = null; }

  riders(): void {
    const s = this.m.save;
    const { box } = this.board('Riders');
    const g = el('div', 'grid9');
    for (const r of RIDERS) {
      const own = s.riders.includes(r.id);
      const on = s.rider === r.id;
      const need = r.need?.type === 'clear' ? `Clear ${MOUNTAINS[r.need.mountain].name}` : r.need ? `Find ${r.need.count} snacks` : '';
      const tag = on ? 'RIDING' : own ? 'PICK' : r.need ? need : `${coin}${fmt(r.price)}`;
      const cls = on ? 'on' : own ? '' : r.need ? 'locked' : s.coins < r.price ? 'poor' : '';
      g.append(button(`card ${cls}`, `<img alt="" src="${this.a.riderImg(r.id)}"><h3>${r.name}</h3><p>${r.perk}</p><span class="tag">${tag}</span>`, r.name, () => { if (this.a.rider(r.id)) { this.riders(); this.refresh(); this.countTo(s.coins, 250); } }));
    }
    box.append(g);
  }

  book(tab = this.m.save.mountain): void {
    const s = this.m.save;
    const { box } = this.board(`Snack Book ${snackCount(s)}/${SNACK_TOTAL}`);
    const seg = el('div', 'seg3');
    MOUNTAINS.forEach((m, i) => seg.append(button(i === tab ? 'on' : '', m.name, m.name, () => { this.a.click(); this.book(i); })));
    const g = el('div', 'snacks');
    for (const id of SNACKS) {
      const n = s.snacks[snackKey(tab, id)] ?? 0;
      g.append(el('div', `snack${n ? '' : ' no'}`, `<img alt="" src="${this.a.propImg(id, tab)}"><span>${n ? propName(id, MOUNTAINS[tab].key) : `Size ${fmtSize(Math.max(1, PROPS[id].req) * MOUNTAINS[tab].scale)}`}</span><span>${n ? `x${fmt(n)}` : `+${fmt(snackReward(tab, id))}`}</span>`));
    }
    box.append(seg, g, el('p', 'credits', `Every first bite pays a bonus. Find 90 to unlock Golden Benny.`));
  }

  peaks(): void {
    const s = this.m.save;
    const { box } = this.board('Peaks');
    const g = el('div', 'peaks');
    const art = [['#8fccfb', '#ffffff', '#b6d5f2'], ['#ffb3cf', '#fff4fa', '#ff8ac0'], ['#7a2f6b', '#4a4260', '#ff5a12']];
    MOUNTAINS.forEach((m, i) => {
      const locked = i > s.unlocked;
      const [bg, a, b] = art[i];
      const pct = Math.min(100, Math.round((s.best[i] / MOUNTAIN_LENGTH) * 100));
      const info = locked ? `Reach the sea on ${MOUNTAINS[i - 1].name} to unlock` : s.cleared[i] ? `Cleared ${s.cleared[i]}x. Coins x${m.coinMult}` : `Best: ${m1(s.best[i])} m (${pct}%). Coins x${m.coinMult}`;
      g.append(button(`peak${i === s.mountain ? ' on' : ''}${locked ? ' locked' : ''}`, `<div class="art" style="--bg:${bg}"><svg viewBox="0 0 200 120" preserveAspectRatio="xMidYMax slice"><path d="M-20 120L60 34l34 40 26-26 100 72z" fill="${b}"/><path d="M20 120L104 20l96 100z" fill="${a}"/><path d="M104 20L78 52l14 8 12-9 14 12 14-12z" fill="${b}"/></svg>${locked ? `<i class="ic">${ICON.lock}</i>` : ''}</div><div class="inf"><h3>${m.name}</h3><p>${info}</p></div>`, m.name, () => { if (locked) return; this.a.mountain(i); this.closeModal(); }));
    });
    box.append(g);
  }

  settings(save: Save, onResume: () => void, onQuit: (() => void) | null): void {
    this.m.save = save;
    const { box } = this.board('Paused', true);
    const o = el('div', 'opts');
    const draw = (): void => {
      o.innerHTML = '';
      for (const [k, icon, name] of [['music', 'music', 'Music'], ['sfx', 'sound', 'Sounds'], ['shake', 'shake', 'Shake']] as const) o.append(button(`opt${save.settings[k] ? ' on' : ''}`, `<i class="ic">${ICON[icon]}</i>${name}<span>${save.settings[k] ? 'ON' : 'OFF'}</span>`, name, () => { this.a.setting(k); draw(); }));
    };
    draw();
    const b = el('div', 'btns');
    const go = button('go', 'KEEP SLIDING', 'Resume', onResume);
    go.style.flexBasis = '24rem';
    b.append(go);
    if (onQuit) { const q = button('wide', `${coin}Cash out`, 'End this run and collect', onQuit); b.append(q); }
    box.append(o, b, el('p', 'credits', 'Music: "crazy accordions loop" by LagMusics (CC0)'));
  }

  gift(title: string, lines: string, coins: number, days: number | null, onTake: () => void): void {
    const { box } = this.board(title, true);
    if (days !== null) {
      const d = el('div', 'days');
      DAILY.forEach((x, i) => d.append(el('div', i < days ? 'past' : i === days ? 'now' : '', `Day ${i + 1}<b>${i < days ? '✔' : `x${x}`}</b>`)));
      box.append(d);
    }
    box.append(el('p', '', lines), el('div', 'huge num', `${coin}+${fmt(coins)}`));
    const b = button('go', 'TAKE IT', 'Collect', () => { this.closeModal(); onTake(); });
    b.style.width = '26rem';
    b.style.flex = 'none';
    box.append(b);
  }

  /** Rewarded revive offer. Both choices look and weigh the same. */
  revive(size: string, onAd: () => void, onSkip: () => void): void {
    const { box } = this.board('Second wind?', true);
    box.append(el('p', '', `Get back up at size ${size} with a full SURGE and 3 seconds of ice armour.`));
    const b = el('div', 'btns');
    const a1 = button('wide', `<i class="ic">${ICON.film}</i>Watch ad`, 'Watch an ad to continue', onAd);
    const a2 = button('wide', `${coin}Payday`, 'Skip and collect', onSkip);
    for (const x of [a1, a2]) x.style.width = '16rem';
    b.append(a1, a2);
    box.append(b);
  }
}
const m1 = (n: number): string => Math.floor(n).toLocaleString('en-US');
const coin1 = (n: number): string => `+${fmt(n)}`;
