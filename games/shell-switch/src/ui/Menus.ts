import type { Game, LevelResult } from '../game/Game';
import type { ChaosResult } from '../game/Chaos';
import { HOSTS, HOST_ORDER, type HostKind } from '../characters/Archetypes';
import { ACHIEVEMENTS } from '../gameplay/Achievements';
import { saveSettings } from '../gameplay/Progress';
import { LEVELS, levelById } from '../levels/registry';
import { COSTUMES, costumeById, glimSpec } from '../game/Costumes';
import { CHALLENGES, dailyChallenge, medalFor } from '../game/ChaosDefs';
import { renderPortrait } from './Portraits';
import { ICON } from './Icons';

const root = () => document.querySelector<HTMLElement>('#menus')!;

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function fmtTime(t: number): string {
  if (!t) return '--:--';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

const STAR_ON = '<svg viewBox="0 0 24 24" class="star on"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
const STAR_OFF = '<svg viewBox="0 0 24 24" class="star off"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z"/></svg>';
const COIN = '<i class="coin"></i>';
const stars = (s: boolean[]) => s.map((x) => (x ? STAR_ON : STAR_OFF)).join('');
const STAR_NAMES = ['Find the saucer part', 'Never get caught', 'Find the secret star'];

export type Screen = 'none' | 'title' | 'map' | 'pause' | 'results' | 'chaosResults' | 'wardrobe' | 'collection' | 'settings' | 'discover' | 'ending' | 'confirm';

export class Menus {
  screen: Screen = 'none';
  private back: Screen = 'title';
  private collectionTab: 'hosts' | 'trophies' | 'postcards' = 'hosts';
  private onClose: (() => void) | null = null;
  private mapFocus: string | null = null;
  private readonly costumeImg = new Map<string, string>();

  constructor(private readonly g: Game) {
    root().addEventListener('pointerover', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('.btn,.tab,.toggle,.map-node,.costume')) this.g.audio.play('uiHover', { volume: 0.4 });
    });
  }

  private set(html: string, dim = true, cls = ''): HTMLElement {
    const r = root();
    r.innerHTML = `<div class="screen${dim ? ' dim' : ''} ${cls}">${html}</div>`;
    return r.firstElementChild as HTMLElement;
  }

  private bind(el: HTMLElement, sel: string, fn: (b: HTMLElement) => void): void {
    el.querySelectorAll<HTMLElement>(sel).forEach((b) =>
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.g.audio.unlock();
        this.g.audio.play('uiClick');
        fn(b);
      }),
    );
  }

  close(): void {
    this.screen = 'none';
    root().innerHTML = '';
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }

  private goBack(): void {
    if (this.back === 'pause') this.pause();
    else if (this.back === 'map') this.map(this.mapFocus ?? undefined);
    else if (this.back === 'title') this.title();
    else this.close();
  }

  private coinsChip(): string {
    return `<div class="chip coins">${COIN}<b>${this.g.save.coins}</b></div>`;
  }

  // ------------------------------------------------------------- title
  title(): void {
    this.screen = 'title';
    const s = this.g.save;
    const has = s.hasProgress;
    const el = this.set(
      `<div class="title-wrap">
        <div class="logo"><span class="l1">SHELL</span><span class="l2">SWITCH</span><span class="tag">A tiny alien. A whole town of bodies.</span></div>
        <div class="btn-col">
          <button class="btn primary big" data-a="play">${has ? 'Continue' : 'Play'}</button>
          ${has ? '<button class="btn" data-a="wardrobe">Wardrobe</button>' : ''}
          <button class="btn" data-a="collection">Collection</button>
          <button class="btn" data-a="settings">Settings</button>
        </div>
        ${has ? `<div class="title-stats"><span>${STAR_ON}<b>${s.starCount()}</b>/${LEVELS.length * 3}</span><span>${COIN}<b>${s.coins}</b></span></div>` : ''}
      </div>
      <button class="icon-btn sticker title-mute" data-a="mute" aria-label="Mute sound">${this.g.settings.muted ? 'Sound off' : 'Sound on'}</button>
      <div class="menu-foot">WASD move · Mouse look · E possess / use · F ability · Q hop out · Space jump · H hint · P pause</div>`,
      false,
    );
    this.bind(el, '[data-a=play]', () => this.g.play());
    this.bind(el, '[data-a=wardrobe]', () => this.wardrobe('title'));
    this.bind(el, '[data-a=collection]', () => this.collection('title'));
    this.bind(el, '[data-a=settings]', () => this.settings('title'));
    this.bind(el, '[data-a=mute]', () => {
      this.g.toggleMute();
      this.title();
    });
    el.querySelector<HTMLElement>('.btn')?.focus();
  }

  confirm(text: string, yesLabel: string, yes: () => void, no: () => void): void {
    this.screen = 'confirm';
    const el = this.set(`<div class="panel" style="width:min(420px,100%)"><header><h2>Are you sure?</h2></header><div class="body"><p style="font-weight:800">${esc(text)}</p><div class="btn-col" style="width:100%"><button class="btn danger" data-a="y">${esc(yesLabel)}</button><button class="btn" data-a="n">Cancel</button></div></div></div>`);
    this.bind(el, '[data-a=y]', yes);
    this.bind(el, '[data-a=n]', no);
  }

  // ------------------------------------------------------------- world map
  map(focus?: string): void {
    this.screen = 'map';
    const g = this.g;
    const s = g.save;
    if (focus) this.mapFocus = focus;
    if (!this.mapFocus || (!g.isUnlocked(this.mapFocus) && this.mapFocus !== 'chaos')) {
      // Default focus: the first unfinished unlocked level.
      this.mapFocus = (LEVELS.find((l) => g.isUnlocked(l.id) && !s.level(l.id).done) ?? LEVELS[LEVELS.length - 1]).id;
    }
    const pts = LEVELS.map((l) => l.map);
    const path = pts.map((p) => `${p[0]},${p[1]}`).join(' ');
    let doneIdx = -1;
    LEVELS.forEach((l, i) => {
      if (s.level(l.id).done) doneIdx = i;
    });
    const donePath = pts.slice(0, Math.max(1, doneIdx + 2)).map((p) => `${p[0]},${p[1]}`).join(' ');
    const nodes = LEVELS.map((l) => {
      const rec = s.level(l.id);
      const open = g.isUnlocked(l.id);
      const cls = `map-node${open ? '' : ' locked'}${rec.done ? ' done' : ''}${this.mapFocus === l.id ? ' sel' : ''}${open && !rec.done ? ' next' : ''}`;
      return `<button class="${cls}" data-l="${l.id}" style="left:${l.map[0]}%;top:${l.map[1]}%;--c:${l.color}" aria-label="Level ${l.num}: ${esc(l.name)}">
        <span class="num">${open ? l.num : ICON.lock}</span>
        <span class="nstars">${open ? stars(rec.stars) : ''}</span>
      </button>`;
    }).join('');
    const chaosOpen = g.chaosUnlocked;
    const chaosNode = `<button class="map-node chaos${chaosOpen ? '' : ' locked'}${this.mapFocus === 'chaos' ? ' sel' : ''}" data-l="chaos" style="left:50%;top:44%;--c:#ff6fb5" aria-label="Chaos mode"><span class="num">${chaosOpen ? '!' : ICON.lock}</span><span class="nlabel">CHAOS</span></button>`;
    const card = this.mapFocus === 'chaos' ? this.chaosCard() : this.levelCard(this.mapFocus);
    const el = this.set(
      `<div class="map-screen">
        <div class="map-top">
          <h2>Fizzwick</h2>
          <div class="chip">${STAR_ON}<b>${s.starCount()}</b>/${LEVELS.length * 3}</div>
          ${this.coinsChip()}
          <span class="grow"></span>
          <button class="btn small" data-a="wardrobe">Wardrobe</button>
          <button class="btn small" data-a="collection">Collection</button>
          <button class="btn small" data-a="settings">Settings</button>
          <button class="btn small" data-a="title">Title</button>
        </div>
        <div class="map-body">
          <div class="map-board">
            ${MAP_ART}
            <svg class="map-path" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline points="${path}" class="todo"/><polyline points="${donePath}" class="done"/></svg>
            ${chaosNode}${nodes}
          </div>
          <div class="map-card">${card}</div>
        </div>
      </div>`,
      false,
      'map-wrap',
    );
    el.querySelectorAll<HTMLElement>('.map-node').forEach((n) =>
      n.addEventListener('click', () => {
        const id = n.dataset.l!;
        if (id === 'chaos' ? !chaosOpen : !g.isUnlocked(id)) {
          g.audio.play('denied');
          g.hud.toast(id === 'chaos' ? 'Chaos mode unlocks after level 3.' : 'Finish the previous level first.', 'pink', 2.2);
          return;
        }
        g.audio.play('uiClick');
        if (this.mapFocus === id && id !== 'chaos') {
          g.startLevel(id);
          return;
        }
        this.mapFocus = id;
        this.map();
      }),
    );
    this.bind(el, '[data-a=play]', () => g.startLevel(this.mapFocus!));
    this.bind(el, '[data-chaos]', (b) => g.startChaos(b.dataset.chaos!));
    this.bind(el, '[data-a=wardrobe]', () => this.wardrobe('map'));
    this.bind(el, '[data-a=collection]', () => this.collection('map'));
    this.bind(el, '[data-a=settings]', () => this.settings('map'));
    this.bind(el, '[data-a=title]', () => g.quitToTitle());
    el.querySelector<HTMLElement>('[data-a=play]')?.focus();
  }

  private levelCard(id: string): string {
    const l = levelById(id)!;
    const rec = this.g.save.level(id);
    const faces = l.hosts.map((h) => `<img src="${this.g.portraits[h] ?? ''}" alt="${esc(HOSTS[h].name)}" title="${esc(HOSTS[h].name)}" />`).join('');
    const sol = l.solutions
      .map((s) => (rec.solutions.includes(s.id) ? `<li class="got">${ICON.check}<b>${esc(s.name)}</b></li>` : `<li>${ICON.open}<span>${esc(s.teaser)}</span></li>`))
      .join('');
    const goals = STAR_NAMES.map((n, i) => `<li class="${rec.stars[i] ? 'got' : ''}">${rec.stars[i] ? STAR_ON : STAR_OFF}<span>${i === 2 && !rec.stars[2] && rec.done ? esc(l.secretHint) : n}</span></li>`).join('');
    return `<div class="lvl-card" style="--c:${l.color}">
      <div class="lvl-head"><span class="lvl-num">${l.num}</span><div><h3>${esc(l.name)}</h3><small>${esc(l.tagline)}</small></div></div>
      <p class="story">${esc(l.story)}</p>
      <div class="faces">${faces}</div>
      <ul class="goals">${goals}</ul>
      <div class="sol-title">Solutions ${rec.solutions.length}/${l.solutions.length}</div>
      <ul class="sols">${sol}</ul>
      <div class="lvl-foot"><span>Best ${fmtTime(rec.best)}</span><span>${rec.postcards.length}${rec.pcTotal ? '/' + rec.pcTotal : ''} postcards</span>${rec.costume ? `<span>${ICON.check} costume</span>` : '<span>costume: ???</span>'}</div>
      <button class="btn primary big" data-a="play">${rec.done ? 'Replay' : 'Play'}</button>
    </div>`;
  }

  private chaosCard(): string {
    const s = this.g.save;
    const daily = dailyChallenge();
    const today = new Date().toISOString().slice(0, 10);
    const rows = CHALLENGES.map((c) => {
      const best = s.chaosBest[c.id] ?? 0;
      const medal = medalFor(c, best);
      const reward = costumeById(c.reward);
      return `<button class="chaos-row" data-chaos="${c.id}"><span class="medal m-${medal}"></span><div><b>${esc(c.name)}</b><small>${esc(c.desc)}</small><small>Best ${best} · gold ${c.gold}${s.costumes.has(reward.id) ? '' : ` · gold unlocks <i>${esc(reward.name)}</i>`}</small></div></button>`;
    }).join('');
    const dailyDone = s.daily.date === today && s.daily.done;
    return `<div class="lvl-card" style="--c:#ff6fb5">
      <div class="lvl-head"><span class="lvl-num">!</span><div><h3>Chaos Mode</h3><small>Fizzwick Square · possess anyone</small></div></div>
      <p class="story">No guards, no rules. Possess anybody in town and cause as much harmless mayhem as you can before the clock runs out.</p>
      <button class="chaos-row daily" data-chaos="daily:${daily.id}"><span class="medal m-${dailyDone ? 'gold' : 'none'}"></span><div><b>Daily: ${esc(daily.name)}</b><small>${dailyDone ? 'Done today!' : 'Double coins once per day'} · streak ${s.daily.streak}</small></div></button>
      ${rows}
    </div>`;
  }

  // ------------------------------------------------------------- pause
  pause(): void {
    this.screen = 'pause';
    const g = this.g;
    const l = g.level;
    const chaos = g.mode === 'chaos';
    const caught = g.progress.stat('caught');
    const el = this.set(
      `<div class="panel" style="width:min(440px,100%)">
        <header><h2>Paused</h2><span style="font-weight:800">${l && !chaos ? `${l.num}. ${esc(l.name)}` : 'Chaos'}</span></header>
        <div class="body">
          ${
            l && !chaos
              ? `<ul class="goals">
            <li class="${g.flag('part') ? 'got' : ''}">${g.flag('part') ? STAR_ON : STAR_OFF}<span>${STAR_NAMES[0]}</span></li>
            <li class="${caught === 0 ? 'got' : ''}">${caught === 0 ? STAR_ON : STAR_OFF}<span>${caught === 0 ? 'Not caught yet!' : `Caught ${caught}× this attempt (restart to try again)`}</span></li>
            <li class="${g.flag('secret') ? 'got' : ''}">${g.flag('secret') ? STAR_ON : STAR_OFF}<span>${g.flag('secret') ? 'Secret star found' : STAR_NAMES[2]}</span></li>
          </ul>`
              : ''
          }
          <div class="btn-col" style="width:100%">
            <button class="btn primary" data-a="resume">Resume</button>
            <button class="btn" data-a="restart">Restart ${chaos ? 'challenge' : 'level'}</button>
            <button class="btn" data-a="settings">Settings</button>
            <button class="btn" data-a="unstuck">I'm stuck! (back to checkpoint)</button>
            <button class="btn danger" data-a="quit">Quit to map</button>
          </div>
        </div>
      </div>`,
    );
    this.bind(el, '[data-a=resume]', () => g.resume());
    this.bind(el, '[data-a=restart]', () => {
      this.close();
      g.restartLevel();
    });
    this.bind(el, '[data-a=settings]', () => this.settings('pause'));
    this.bind(el, '[data-a=unstuck]', () => {
      g.resume();
      g.unstuck();
    });
    this.bind(el, '[data-a=quit]', () => g.quitToMap());
  }

  // ------------------------------------------------------------- results
  results(r: LevelResult): void {
    this.screen = 'results';
    const g = this.g;
    const l = r.level;
    const next = LEVELS[l.num];
    const goals = STAR_NAMES.map(
      (n, i) => `<li class="${r.stars[i] ? 'got' : ''}${r.newStars[i] ? ' new' : ''}" style="--d:${0.25 + i * 0.35}s">${r.stars[i] ? STAR_ON : STAR_OFF}<span>${i === 2 && !r.stars[2] ? `${n} <small>${esc(l.secretHint)}</small>` : n}${r.newStars[i] ? ' <em>NEW</em>' : ''}</span></li>`,
    ).join('');
    const sols = r.solutions
      .map((s) => (s.found ? `<li class="got">${ICON.check}<b>${esc(s.name)}</b>${s.now ? ' <em>NEW +30</em>' : ''}</li>` : `<li>${ICON.open}<span>${esc(s.teaser)}</span></li>`))
      .join('');
    const el = this.set(
      `<div class="panel results" style="--c:${l.color}">
        <header><h2>Part recovered!</h2><span style="font-weight:800">${l.num}. ${esc(l.name)}</span></header>
        <div class="body">
          <div class="big-stars">${r.stars.map((x, i) => `<span class="${x ? 'on' : ''}${r.newStars[i] ? ' pop' : ''}" style="--d:${0.25 + i * 0.35}s">${x ? STAR_ON : STAR_OFF}</span>`).join('')}</div>
          <ul class="goals">${goals}</ul>
          <div class="stats-row">
            <div class="stat">Time <b>${fmtTime(r.time)}</b>${r.best ? '<em>BEST</em>' : ''}</div>
            <div class="stat">Star Bits <b>${r.bits[0]}/${r.bits[1]}</b></div>
            <div class="stat">Postcards <b>${r.postcards[0]}/${r.postcards[1]}</b></div>
            <div class="stat">Coins <b class="coin-count" data-to="${r.coins}">+0</b></div>
          </div>
          ${r.costume ? '<div class="unlock">New costume unlocked! Try it on in the Wardrobe.</div>' : ''}
          <div class="sol-title">Solutions found ${r.solutions.filter((s) => s.found).length}/${r.solutions.length}${r.solutions.some((s) => !s.found) ? ' · replay to find the others!' : ''}</div>
          <ul class="sols">${sols}</ul>
          <div class="btn-row">
            ${next ? '<button class="btn primary big" data-a="next">Next level</button>' : '<button class="btn primary big" data-a="map">Back to the map</button>'}
            <button class="btn" data-a="replay">Replay</button>
            ${next ? '<button class="btn" data-a="map">Map</button>' : ''}
          </div>
        </div>
      </div>`,
    );
    // Coin count-up.
    const cc = el.querySelector<HTMLElement>('.coin-count');
    if (cc) {
      const to = r.coins;
      const t0 = performance.now() + 700;
      const tick = () => {
        if (!cc.isConnected) return;
        const k = Math.min(1, Math.max(0, (performance.now() - t0) / 900));
        cc.textContent = `+${Math.round(to * k)}`;
        if (k < 1) requestAnimationFrame(tick);
        else g.audio.play('collect', { volume: 0.6 });
      };
      requestAnimationFrame(tick);
    }
    r.stars.forEach((on, i) => {
      if (on) window.setTimeout(() => g.audio.play('chime', { volume: 0.7, pitch: 1 + i * 0.12 }), 250 + i * 350);
    });
    this.bind(el, '[data-a=next]', () => g.nextLevel());
    this.bind(el, '[data-a=replay]', () => g.startLevel(l.id));
    this.bind(el, '[data-a=map]', () => g.openMap(next?.id ?? l.id));
    el.querySelector<HTMLElement>('.btn.primary')?.focus();
  }

  chaosResults(r: ChaosResult): void {
    this.screen = 'chaosResults';
    const g = this.g;
    const medalName = { none: 'No medal', bronze: 'Bronze!', silver: 'Silver!', gold: 'GOLD!' }[r.medal];
    const reward = r.reward ? costumeById(r.reward) : null;
    const el = this.set(
      `<div class="panel results" style="--c:#ff6fb5">
        <header><h2>Time's up!</h2><span style="font-weight:800">${r.daily ? 'Daily · ' : ''}${esc(r.def.name)}</span></header>
        <div class="body" style="text-align:center">
          <div class="medal-big m-${r.medal}"></div>
          <h1 class="medal-name">${medalName}</h1>
          <div class="stats-row" style="justify-content:center">
            <div class="stat">Score <b>${r.score} ${esc(r.def.unit)}</b>${r.newBest ? '<em>BEST</em>' : ''}</div>
            <div class="stat">Best <b>${r.best}</b></div>
            <div class="stat">Medals <b>${r.def.bronze} / ${r.def.silver} / ${r.def.gold}</b></div>
            <div class="stat">Coins <b>+${r.coins}</b>${r.daily ? '<em>x2</em>' : ''}</div>
          </div>
          ${reward ? `<div class="unlock">Costume unlocked: <b>${esc(reward.name)}</b>!</div>` : ''}
          <div class="btn-row">
            <button class="btn primary big" data-a="again">Try again</button>
            <button class="btn" data-a="map">Map</button>
          </div>
        </div>
      </div>`,
    );
    this.bind(el, '[data-a=again]', () => g.startChaos(r.def.id));
    this.bind(el, '[data-a=map]', () => g.openMap('chaos'));
    el.querySelector<HTMLElement>('.btn.primary')?.focus();
  }

  // ------------------------------------------------------------- wardrobe
  private costumePortrait(id: string): string {
    let u = this.costumeImg.get(id);
    if (!u) {
      u = renderPortrait(this.g.renderer, this.g.mats, glimSpec(id), costumeById(id).trail);
      this.costumeImg.set(id, u);
    }
    return u;
  }

  wardrobe(back: Screen): void {
    this.screen = 'wardrobe';
    this.back = back;
    const g = this.g;
    const s = g.save;
    const cards = COSTUMES.map((c) => {
      const own = s.costumes.has(c.id);
      const on = s.costume === c.id;
      let foot = '';
      if (on) foot = '<span class="tag on">Wearing</span>';
      else if (own) foot = '<span class="tag">Wear</span>';
      else if (c.source === 'shop') foot = `<span class="tag buy${s.coins >= (c.price ?? 0) ? '' : ' poor'}">${COIN}${c.price}</span>`;
      else if (c.source === 'level') foot = `<span class="tag lock">Hidden in level ${levelById(c.from!)?.num ?? '?'}</span>`;
      else foot = `<span class="tag lock">${c.from === 'daily' ? '3-day daily streak' : `Chaos gold: ${esc(CHALLENGES.find((x) => x.id === c.from)?.name ?? '')}`}</span>`;
      const img = own || c.source === 'shop' ? `<img src="${this.costumePortrait(c.id)}" alt="" />` : '<div class="silhouette">?</div>';
      return `<button class="costume${own ? ' own' : ''}${on ? ' on' : ''}" data-c="${c.id}">${img}<b>${own || c.source === 'shop' ? esc(c.name) : '???'}</b>${foot}</button>`;
    }).join('');
    const el = this.set(
      `<div class="panel wide"><header><h2>Wardrobe</h2>${this.coinsChip()}<button class="btn" data-a="back">Back</button></header>
      <div class="body"><p class="lead">Glim's disguises: ${s.costumes.size}/${COSTUMES.length}. Earn coins by finishing levels, stars and new solutions.</p><div class="grid-costumes">${cards}</div></div></div>`,
    );
    this.bind(el, '[data-a=back]', () => this.goBack());
    el.querySelectorAll<HTMLElement>('.costume').forEach((b) =>
      b.addEventListener('click', () => {
        const c = costumeById(b.dataset.c!);
        if (s.costumes.has(c.id)) {
          s.costume = c.id;
          s.touch();
          g.audio.play('uiClick');
          g.applyCostume();
        } else if (c.source === 'shop' && s.coins >= (c.price ?? 0)) {
          s.coins -= c.price ?? 0;
          s.costumes.add(c.id);
          s.costume = c.id;
          s.touch();
          g.audio.play('chime');
          g.applyCostume();
          if (s.costumes.size >= 10) g.achieve('fashion');
        } else {
          g.audio.play('denied');
          return;
        }
        this.wardrobe(back);
      }),
    );
  }

  // ------------------------------------------------------------- collection
  collection(back: Screen): void {
    this.screen = 'collection';
    this.back = back;
    const g = this.g;
    const s = g.save;
    let body = '';
    if (this.collectionTab === 'hosts') {
      body = `<div class="grid-hosts">${HOST_ORDER.map((id) => this.hostCard(id, s.discovered.has(id))).join('')}</div>`;
    } else if (this.collectionTab === 'trophies') {
      body = ACHIEVEMENTS.map((a) => {
        const got = s.achievements.has(a.id);
        const name = got || !a.hidden ? a.name : '???';
        const desc = got || !a.hidden ? a.desc : 'Hidden trophy: keep experimenting!';
        return `<div class="ach-row${got ? ' got' : ''}"><div class="medal"></div><div><b>${esc(name)}</b><span>${esc(desc)}</span></div></div>`;
      }).join('');
    } else {
      body = LEVELS.map((l) => {
        const rec = s.level(l.id);
        const total = rec.pcTotal ?? 3;
        const stamps = Array.from({ length: total }, (_, i) => `<span class="stamp${i < rec.postcards.length ? ' got' : ''}" style="--c:${l.color}"></span>`).join('');
        return `<div class="pc-row"><b>${l.num}. ${esc(l.name)}</b><div class="stamps">${stamps}</div><small>${rec.postcards.length}/${total}</small></div>`;
      }).join('');
    }
    const pcGot = LEVELS.reduce((n, l) => n + s.level(l.id).postcards.length, 0);
    const el = this.set(
      `<div class="panel wide"><header><h2>Collection</h2><button class="btn" data-a="back">Back</button></header>
      <div class="body">
        <div class="stats-row">
          <div class="stat">Hosts <b>${HOST_ORDER.filter((h) => s.discovered.has(h)).length}/${HOST_ORDER.length}</b></div>
          <div class="stat">Stars <b>${s.starCount()}/${LEVELS.length * 3}</b></div>
          <div class="stat">Postcards <b>${pcGot}</b></div>
          <div class="stat">Costumes <b>${s.costumes.size}/${COSTUMES.length}</b></div>
          <div class="stat">Trophies <b>${s.achievements.size}/${ACHIEVEMENTS.length}</b></div>
        </div>
        <div class="tabs" style="margin-bottom:12px">
          <button class="tab ${this.collectionTab === 'hosts' ? 'on' : ''}" data-t="hosts">Hosts</button>
          <button class="tab ${this.collectionTab === 'trophies' ? 'on' : ''}" data-t="trophies">Trophies</button>
          <button class="tab ${this.collectionTab === 'postcards' ? 'on' : ''}" data-t="postcards">Postcards</button>
        </div>
        ${body}
      </div></div>`,
    );
    this.bind(el, '[data-a=back]', () => this.goBack());
    el.querySelectorAll<HTMLElement>('[data-t]').forEach((t) =>
      t.addEventListener('click', () => {
        g.audio.play('uiClick');
        this.collectionTab = t.dataset.t as typeof this.collectionTab;
        this.collection(back);
      }),
    );
  }

  private hostCard(id: HostKind, known: boolean): string {
    const h = HOSTS[id];
    const img = this.g.portraits[id] ?? '';
    if (!known) return `<div class="host-card locked"><img src="${img}" alt="" /><h3>???</h3><p>Not yet possessed.</p></div>`;
    return `<div class="host-card"><img src="${img}" alt="${esc(h.name)}" /><h3>${esc(h.name)}</h3><div style="font-size:11px;opacity:.8">${esc(h.title)}</div><span class="ab" style="background:${h.color === '#2a2238' ? '#b79cf0' : h.color}">F · ${esc(h.ability)}</span><p>${esc(h.abilityHint)}</p><p style="opacity:.7">${esc(h.bio)}</p></div>`;
  }

  // ------------------------------------------------------------- settings
  settings(back: Screen): void {
    this.screen = 'settings';
    this.back = back;
    const s = this.g.settings;
    const el = this.set(
      `<div class="panel" style="width:min(560px,100%)"><header><h2>Settings</h2><button class="btn" data-a="back">Back</button></header>
      <div class="body">
        <div class="setting">Sound<button class="toggle ${s.muted ? '' : 'on'}" data-b="muted">${s.muted ? 'Off' : 'On'}</button></div>
        <label class="setting">Music volume<input type="range" min="0" max="1" step="0.05" value="${s.music}" data-k="music" /></label>
        <label class="setting">Sound effects<input type="range" min="0" max="1" step="0.05" value="${s.sfx}" data-k="sfx" /></label>
        <label class="setting">Camera sensitivity<input type="range" min="0.3" max="2.5" step="0.05" value="${s.sensitivity}" data-k="sensitivity" /></label>
        <div class="setting">Invert camera Y<button class="toggle ${s.invertY ? 'on' : ''}" data-b="invertY">${s.invertY ? 'On' : 'Off'}</button></div>
        <div class="setting">Graphics quality<button class="toggle ${s.quality === 'high' ? 'on' : ''}" data-b="quality">${s.quality === 'high' ? 'High' : 'Low'}</button></div>
        <div class="setting">Reduce motion &amp; shake<button class="toggle ${s.reducedMotion ? 'on' : ''}" data-b="reducedMotion">${s.reducedMotion ? 'On' : 'Off'}</button></div>
        <div class="setting">Objective marker<button class="toggle ${s.showHints ? 'on' : ''}" data-b="showHints">${s.showHints ? 'On' : 'Off'}</button></div>
        <div class="controls-help">
          <div><kbd>WASD</kbd>Move</div><div><kbd>Shift</kbd>Run</div><div><kbd>Space</kbd>Jump</div>
          <div><kbd>E</kbd>Possess / use / talk</div><div><kbd>F</kbd>Host ability</div><div><kbd>Q</kbd>Hop out of host</div>
          <div><kbd>Mouse</kbd>Camera (click to lock)</div><div><kbd>H</kbd>Hint</div><div><kbd>P</kbd>Pause</div>
        </div>
        ${back === 'title' ? '<button class="btn danger" data-a="wipe" style="margin-top:12px">Erase saved progress</button>' : ''}
      </div></div>`,
    );
    el.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((inp) =>
      inp.addEventListener('input', () => {
        const k = inp.dataset.k as 'music' | 'sfx' | 'sensitivity';
        s[k] = Number(inp.value);
        this.g.applySettings();
        saveSettings(s);
      }),
    );
    el.querySelectorAll<HTMLButtonElement>('[data-b]').forEach((b) =>
      b.addEventListener('click', () => {
        const k = b.dataset.b!;
        if (k === 'quality') s.quality = s.quality === 'high' ? 'low' : 'high';
        else if (k === 'invertY' || k === 'reducedMotion' || k === 'showHints' || k === 'muted') s[k] = !s[k];
        this.g.audio.play('uiClick');
        this.g.applySettings();
        saveSettings(s);
        this.settings(back);
      }),
    );
    this.bind(el, '[data-a=back]', () => this.goBack());
    this.bind(el, '[data-a=wipe]', () =>
      this.confirm('Erase all stars, coins and costumes?', 'Yes, erase everything', () => {
        this.g.wipeSave();
        this.title();
      }, () => this.settings(back)),
    );
  }

  // ------------------------------------------------------------- discovery card
  discover(id: HostKind, onClose: () => void): void {
    this.screen = 'discover';
    const h = HOSTS[id];
    this.onClose = onClose;
    const el = this.set(
      `<div class="panel discover"><img src="${this.g.portraits[id]}" alt="" style="background:${h.color}" />
        <div class="sub" style="color:${h.color === '#2a2238' ? '#b79cf0' : h.color};margin-top:8px">NEW HOST DISCOVERED</div>
        <h2>${esc(h.name)}</h2><div class="sub">${esc(h.title)}</div>
        <p><kbd>F</kbd> <b>${esc(h.ability)}</b> — ${esc(h.abilityHint)}</p>
        <p style="opacity:.8">${esc(h.bio)}</p>
        <button class="btn primary" data-a="ok" style="width:100%">Let's go!</button></div>`,
    );
    this.bind(el, '[data-a=ok]', () => this.close());
    el.querySelector<HTMLElement>('[data-a=ok]')?.focus();
  }

  // ------------------------------------------------------------- ending
  ending(cb: () => void): void {
    this.screen = 'ending';
    const s = this.g.save;
    const el = this.set(
      `<div class="panel ending" style="width:min(580px,100%)"><div class="body" style="text-align:center">
        <h1>HOME, SWEET ORBIT</h1>
        <p style="font-weight:800;font-size:16px">With ten parts back in place, Glim's saucer hiccups into the sky. Down in Fizzwick, a porter, a bride, a lion, a night watchman, a pigeon, a film director, a referee, a cashier, a robot and a mayor all wake up with the same strange craving for space jelly.</p>
        <p style="font-weight:700;opacity:.85">THE END ... for now. Chaos mode, hidden stars, secret solutions and ${COSTUMES.length - s.costumes.size} costumes are still waiting in Fizzwick.</p>
        <div class="credits"><b>SHELL SWITCH</b><span>Design, code, art, music and sound: made from scratch, procedurally.</span><span>Thank you for playing!</span></div>
        <button class="btn primary big" data-a="ok">Continue</button>
      </div></div>`,
    );
    this.bind(el, '[data-a=ok]', () => cb());
  }
}

/** Illustrated, hand-drawn style town map (inline SVG, no images). */
const MAP_ART = `<svg class="map-art" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
  <defs>
    <pattern id="mapdots" width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".35" fill="#6bb35c"/></pattern>
  </defs>
  <rect width="100" height="100" fill="#8fd17a"/>
  <rect width="100" height="100" fill="url(#mapdots)" opacity=".5"/>
  <path d="M-2 30 C 20 26, 30 40, 48 36 S 80 20, 102 26 L102 34 C 80 28, 64 44, 48 44 S 18 34, -2 38 Z" fill="#6ec3f0" stroke="#4a8fe0" stroke-width=".4"/>
  <path d="M0 88 L100 80 L100 100 L0 100 Z" fill="#e5d5ba"/>
  <g fill="#f3e9d6" stroke="#c8b896" stroke-width=".3">
    <path d="M8 60 h22 v-3 h-22z"/><path d="M40 70 h26 v-3 h-26z"/><path d="M58 52 h30 v-3 h-30z"/>
    <path d="M30 22 h30 v-3 h-30z"/><path d="M66 12 h22 v-3 h-22z"/>
  </g>
  <g stroke="#2a2238" stroke-width=".3">
    <rect x="11" y="74" width="12" height="7" fill="#d8775a"/><rect x="13" y="71" width="8" height="3" fill="#e2473f"/>
    <rect x="25" y="56" width="8" height="6" fill="#fbf7ee"/><path d="M25 56 l4 -3 l4 3z" fill="#ff8fc0"/>
    <circle cx="40" cy="62" r="5" fill="#f39a3d"/><path d="M35 62 l5 -7 l5 7z" fill="#e2473f"/>
    <rect x="56" y="64" width="11" height="6" fill="#f4f0e8"/><path d="M55 64 l6.5 -4 l6.5 4z" fill="#3bb3a8"/>
    <rect x="74" y="58" width="7" height="5" fill="#7d5130"/>
    <rect x="80" y="40" width="12" height="7" fill="#9fd8ff"/>
    <ellipse cx="66" cy="22" rx="8" ry="4" fill="#4fb06a"/>
    <rect x="44" y="12" width="12" height="6" fill="#ffe27a"/>
    <rect x="22" y="12" width="10" height="7" fill="#c8ccd8"/>
    <rect x="73" y="2" width="14" height="8" fill="#e8d8c0"/><path d="M72 2 l8 -2 l8 2z" fill="#d8a830"/>
  </g>
  <g fill="#5aa652">
    <circle cx="4" cy="8" r="3"/><circle cx="9" cy="5" r="2.4"/><circle cx="94" cy="70" r="3"/><circle cx="90" cy="92" r="2.4"/>
    <circle cx="60" cy="27" r="2"/><circle cx="72" cy="26" r="2"/><circle cx="36" cy="88" r="2"/><circle cx="48" cy="90" r="2.4"/>
  </g>
  <g fill="#ffffff" opacity=".8"><ellipse cx="18" cy="44" rx="6" ry="1.6"/><ellipse cx="84" cy="30" rx="5" ry="1.3"/></g>
</svg>`;
