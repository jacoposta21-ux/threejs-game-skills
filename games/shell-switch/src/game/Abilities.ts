import * as THREE from 'three';
import type { Game } from './Game';
import type { HostKind } from '../characters/Archetypes';
import { costumeById } from './Costumes';

/** Timers for continuous abilities, reset on every level load. */
export const ABILITY_STATE = {
  performT: 0,
  performTick: 0,
  singT: 0,
  phaseT: 0,
  dashT: 0,
  congaT: 0,
  congaTick: 0,
  flaps: 0,
  sniffT: 0,
};

const tmpF = new THREE.Vector3();
const tmpA = new THREE.Vector3();

const pick = <T>(g: Game, list: T[]): T => list[Math.floor(g.rng() * list.length)];

const ANIMALS: HostKind[] = ['lion', 'dog', 'pigeon', 'guinea'];

export function isAnimal(id: string | undefined): boolean {
  return !!id && ANIMALS.includes(id as HostKind);
}

export function abilityLabel(g: Game): string {
  const ab = g.ab;
  switch (g.hostKind) {
    case 'alien':
      return 'Hop-dash';
    case 'strongman':
    case 'robot':
      return 'Flex';
    case 'police':
      return 'Whistle';
    case 'clown':
      return ab.performT > 0 ? 'Keep juggling' : 'Showtime!';
    case 'mascot':
      return ab.performT > 0 ? 'Keep dancing' : 'Hype dance!';
    case 'chef':
      return 'Taste test';
    case 'thief':
      return 'Swipe';
    case 'singer':
      return 'Sing';
    case 'ghost':
      return ab.phaseT > 0 ? 'Phasing…' : 'Phase & Boo';
    case 'scientist':
      return 'Zap';
    case 'mayor':
      return 'Proclaim!';
    case 'inspector':
      return 'Tickets, please!';
    case 'bride':
      return 'Toss the bouquet';
    case 'uncle':
      return ab.congaT > 0 ? 'Conga! (stop)' : 'Start a conga';
    case 'tamer':
      return 'Hup! Hup!';
    case 'lion':
      return 'ROAR';
    case 'nightguard':
      return 'Flashlight';
    case 'pigeon':
      return 'Flutter';
    case 'dog':
      return 'Sniff & bark';
    case 'gardener':
      return 'Hose';
    case 'director':
      return 'ACTION!';
    case 'stuntman':
      return 'Dive!';
    case 'referee':
      return 'Red card';
    case 'cashier':
      return 'Attention shoppers!';
    case 'brat':
      return 'Tantrum';
    case 'guinea':
      return 'Squeak';
    default:
      return g.controlled.host?.ability ?? 'Ability';
  }
}

/** F with nothing special in range: the host's own ability. */
export function useAbility(g: Game): void {
  const c = g.controlled;
  const ab = g.ab;
  const fwd = tmpF.set(Math.sin(c.yaw), 0, Math.cos(c.yaw));
  const kind = g.hostKind;
  switch (kind) {
    case 'alien':
    case 'stuntman': {
      if (ab.dashT > 0) return;
      const stunt = kind === 'stuntman';
      ab.dashT = stunt ? 1.1 : 0.7;
      const sp = stunt ? 14 : 13;
      c.vel.x = fwd.x * sp;
      c.vel.z = fwd.z * sp;
      if (stunt) {
        c.vel.y = 8.4;
        c.grounded = false;
        g.say(c, pick(g, ['GERONIMOOO!', 'Watch THIS!', 'Hold my helmet!']), true);
        g.audio.play('jump', { pos: c.pos, pitch: 0.8 });
        g.cam.punchFov(0.6);
        g.save.bump('dives');
      } else if (c.grounded) c.vel.y = 3.5;
      c.model.kick(2);
      g.audio.play('dash', { pos: c.pos });
      const trail = stunt ? '#ffe27a' : costumeById(g.save.costume).trail;
      g.vfx.burst('puff', c.pos.x, c.pos.y + 0.2, c.pos.z, { count: 10, color: trail, speed: 2, up: 0.5 });
      break;
    }
    case 'strongman':
    case 'robot': {
      if (g.carrying) {
        if (!g.carrying.place(g, c.running)) {
          g.audio.play('denied');
          g.say(c, 'No room here!', true);
        } else if (g.save.bump('throws') >= 10) g.achieve('heavy');
        g.chaos?.onThrow();
        return;
      }
      g.beginAction(1.0, kind === 'robot' ? 'Beep boop…' : 'Flexing…', 'flex', () => undefined);
      g.audio.play('flex', { pos: c.pos, pitch: kind === 'robot' ? 0.7 : 1 });
      for (const n of g.around(6)) {
        if (g.rng() < 0.6) g.say(n.ch, pick(g, kind === 'robot' ? ['Is it... dancing?', 'Cool robot!', 'Does it do taxes?'] : ['Whoa!', 'Do the other arm!', 'Is that legal?', '*swoon*']));
        n.ch.faceToward(c.pos.x, c.pos.z);
      }
      break;
    }
    case 'police':
    case 'referee': {
      const ref = kind === 'referee';
      g.beginAction(0.7, ref ? 'RED CARD!' : 'FWEEEET!', ref ? 'point' : 'whistle', () => undefined);
      g.audio.play('whistle', { pos: c.pos, pitch: ref ? 1.15 : 1 });
      g.vfx.burst('ring', c.pos.x + fwd.x, c.pos.y + 1.6, c.pos.z + fwd.z, { count: 3, color: ref ? '#e2473f' : '#ffffff', speed: 1, up: 0, size: 0.4, grow: 4, life: 0.5 });
      let any = false;
      for (const n of g.around(8, true)) {
        if (ref) {
          const sent = n.onOrder(g, 'order', c.pos, pick(g, ['What?! I didn\'t touch him!', 'Ref, are you BLIND?', 'Fine, fine...']));
          if (!sent && !n.spawn.guard) n.onWhistle(g, c.pos);
        } else n.onWhistle(g, c.pos);
        any = true;
        if (n.ch.host?.id === 'mayor') g.achieve('fashion');
      }
      if (ref) g.vfx.burst('confetti', c.pos.x + fwd.x * 0.6, c.pos.y + 2, c.pos.z + fwd.z * 0.6, { count: 6, color: '#e2473f', speed: 1, up: 1, gravity: 1, size: 0.4 });
      if (!any) g.say(c, ref ? 'Play on! ...Nobody?' : 'Move along! ...Nobody? Okay.', true);
      break;
    }
    case 'clown':
    case 'mascot': {
      if (ab.performT <= 0) {
        g.audio.play('honk', { pos: c.pos, pitch: kind === 'mascot' ? 0.8 : 1 });
        g.say(c, pick(g, kind === 'mascot' ? ['COCK-A-DOODLE-HYPE!', 'Make some NOISE!', 'Who\'s got spirit?!'] : ['Ta-daaa!', 'Behold! Noodle!', 'HONK HONK!']), true);
      }
      ab.performT = 9;
      break;
    }
    case 'chef': {
      const best = g.around(3)[0];
      g.beginAction(0.6, 'Here, try this!', 'cook', () => undefined);
      g.audio.play('serve', { pos: c.pos });
      if (best) {
        g.say(best.ch, pick(g, ['Mmm! Is that cinnamon?', 'Delicious!', 'More please!', 'Tastes like Tuesday!']));
        g.vfx.burst('heart', best.ch.pos.x, best.ch.pos.y + best.ch.model.height, best.ch.pos.z, { count: 5, color: '#ff6fb5', speed: 1.5, up: 1.5 });
      } else g.say(c, 'Needs more butter.', true);
      break;
    }
    case 'thief':
      g.say(c, 'Nothing worth swiping here...', true);
      break;
    case 'singer': {
      if (ab.singT > 0) {
        ab.singT = 0;
        g.audio.stopLoop('sing');
        return;
      }
      ab.singT = 12;
      g.audio.startLoop('sing', c.pos);
      break;
    }
    case 'ghost': {
      if (ab.phaseT > 0) return;
      ab.phaseT = 4.5;
      c.mover.phasing = true;
      c.model.setGhostOpacity(0.3);
      g.audio.play('boo', { pos: c.pos });
      g.audio.play('phase', { pos: c.pos });
      g.audio.startLoop('phaseLoop', c.pos);
      g.vfx.burst('puff', c.pos.x, c.pos.y + 1, c.pos.z, { count: 16, color: ['#9fdcff', '#d8ecff'], speed: 3, up: 1 });
      for (const n of g.around(6.5)) n.onScare(g, c.pos);
      g.chaos?.onScare(g.around(6.5).length);
      if (g.save.bump('scares') >= 10) g.achieve('boo10');
      break;
    }
    case 'scientist': {
      g.beginAction(0.6, 'Bzzzt!', 'zap', () => undefined);
      g.audio.play('zap', { pos: c.pos });
      const a = c.model.handWorld(new THREE.Vector3());
      const b = tmpA.set(c.pos.x + fwd.x * 2.5, c.pos.y + 1.2, c.pos.z + fwd.z * 2.5);
      g.vfx.arc(a, b);
      break;
    }
    case 'mayor':
      g.beginAction(1.2, 'Hear ye!', 'proclaim', () => undefined);
      g.proclaim();
      break;
    case 'inspector': {
      g.beginAction(0.8, 'Tickets, please!', 'point', () => undefined);
      g.audio.play('whistle', { pos: c.pos, pitch: 1.4, volume: 0.6 });
      g.say(c, pick(g, ['Tickets, please!', 'Ticket! Now!', 'No ticket, no ride!']), true);
      let n0 = 0;
      for (const n of g.around(7, true)) {
        if (n.spawn.guard) {
          if (!n.onOrder(g, 'intimidate', c.pos)) n.daze(g, 3);
        } else n.daze(g, 3.5, g.rng() < 0.5 ? pick(g, ['T-ticket? Uh...', 'It was here a minute ago!', 'I have a season pass!']) : undefined);
        n0 += 1;
      }
      g.vfx.burst('confetti', c.pos.x + fwd.x, c.pos.y + 1.4, c.pos.z + fwd.z, { count: 10, color: ['#fbf7ee', '#ffe27a'], speed: 3, up: 1.5, gravity: 4, size: 0.35 });
      if (!n0) g.say(c, 'Nobody to inspect. Tragic.', true);
      break;
    }
    case 'bride': {
      g.beginAction(0.7, 'Catch!', 'cheer', () => undefined);
      const land = new THREE.Vector3(c.pos.x + fwd.x * 6.5, 0, c.pos.z + fwd.z * 6.5);
      if (!g.col.lineOfSight(c.pos.x, c.pos.z, land.x, land.z, 1)) land.set(c.pos.x + fwd.x * 2.5, 0, c.pos.z + fwd.z * 2.5);
      g.audio.play('cheer', { pos: land });
      g.vfx.burst('confetti', land.x, 1.2, land.z, { count: 50, color: ['#ff8fc0', '#ffffff', '#ffe27a', '#4fb06a'], speed: 4, up: 4, gravity: 5, life: 2 });
      g.say(c, pick(g, ['Who\'s next?!', 'Catch, everyone!', 'Single ladies!']), true);
      let w = 0;
      for (const n of g.npcs) {
        if (n.ch.possessed || n.ch === c) continue;
        if (Math.hypot(n.ch.pos.x - land.x, n.ch.pos.z - land.z) < 12) {
          n.onShow(g, land, 7, 'distract');
          w += 1;
          if (g.rng() < 0.3) g.say(n.ch, pick(g, ['MINE!', 'Out of my way!', 'The bouquet!']));
        }
      }
      g.chaos?.onWatchers(w);
      break;
    }
    case 'uncle': {
      if (ab.congaT > 0) {
        ab.congaT = 0;
        g.say(c, 'Okay, okay, break time!', true);
        return;
      }
      ab.congaT = 14;
      g.audio.play('cheer', { pos: c.pos, pitch: 1.2 });
      g.say(c, pick(g, ['CONGA! Everybody!', 'Ba-da-da-da-da-HEY!', 'Follow Uncle Tano!']), true);
      break;
    }
    case 'tamer': {
      g.beginAction(0.6, 'Hup! Hup!', 'whistle', () => undefined);
      g.audio.play('whistle', { pos: c.pos, pitch: 0.8 });
      let animals = 0;
      for (const n of g.around(16)) {
        if (!(n.spawn.animal || isAnimal(n.ch.host?.id))) continue;
        if (n.onFollow(g, c, 'lure', 'trot', 16)) animals += 1;
      }
      g.say(c, animals ? pick(g, ['Hup! Follow Bruno!', 'Good kitty. HUP!', 'Heel!']) : 'Hup! ...No animals around.', true);
      break;
    }
    case 'lion': {
      g.beginAction(0.9, 'ROOAAAR!', 'proclaim', () => undefined);
      g.audio.play('thud', { pos: c.pos, pitch: 0.5, volume: 1.2 });
      g.audio.play('boo', { pos: c.pos, pitch: 0.45 });
      g.shake(0.7);
      g.vfx.burst('ring', c.pos.x + fwd.x, c.pos.y + 1, c.pos.z + fwd.z, { count: 4, color: '#ffe0a0', speed: 1, up: 0, size: 0.6, grow: 6, life: 0.6 });
      const scared = g.around(10);
      for (const n of scared) n.onScare(g, c.pos);
      g.chaos?.onScare(scared.length);
      if (g.save.bump('roars') >= 10) g.achieve('boo10');
      break;
    }
    case 'nightguard': {
      g.beginAction(0.6, 'Flash!', 'point', () => undefined);
      g.audio.play('zap', { pos: c.pos, volume: 0.4, pitch: 1.8 });
      g.vfx.burst('spark', c.pos.x + fwd.x * 1.2, c.pos.y + 1.3, c.pos.z + fwd.z * 1.2, { count: 18, color: ['#fff8c0', '#ffffff'], speed: 6, up: 0.4, size: 0.5 });
      for (const n of g.around(9, true)) n.daze(g, 3, g.rng() < 0.5 ? pick(g, ['My eyes!', 'Turn that off!', 'Who\'s there?!']) : undefined);
      break;
    }
    case 'pigeon': {
      if (c.grounded) {
        c.vel.y = 5.5;
        c.grounded = false;
      } else {
        if (ab.flaps >= 4) return;
        ab.flaps += 1;
        c.vel.y = Math.max(c.vel.y, 5.2);
      }
      c.model.kick(1.5);
      g.audio.play('jump', { pos: c.pos, pitch: 2.2, volume: 0.6 });
      g.vfx.burst('puff', c.pos.x, c.pos.y + 0.3, c.pos.z, { count: 4, color: '#c8ccd8', speed: 1.5, up: -0.5, size: 0.25 });
      break;
    }
    case 'dog': {
      g.beginAction(0.6, 'Woof! Sniff sniff…', 'point', () => undefined);
      g.audio.play('honk', { pos: c.pos, pitch: 0.6, volume: 0.7 });
      ab.sniffT = 6;
      for (const n of g.around(7)) {
        if (n.spawn.animal || n.personality === 'nervous') n.onScare(g, c.pos);
        else if (g.rng() < 0.4) g.say(n.ch, pick(g, ['Good boy!', 'Who\'s a loud doggy?', 'Shh, shh!']));
      }
      break;
    }
    case 'gardener': {
      g.beginAction(0.9, 'Psssssht!', 'point', () => undefined);
      g.audio.play('sizzle', { pos: c.pos, pitch: 1.6 });
      for (let i = 0; i < 3; i += 1) g.vfx.burst('puff', c.pos.x + fwd.x * (1 + i * 1.3), c.pos.y + 1.1 - i * 0.2, c.pos.z + fwd.z * (1 + i * 1.3), { count: 8, color: ['#9fd8ff', '#ffffff'], speed: 2, up: 0.5, size: 0.35 });
      const wet = g.around(6, true);
      for (const n of wet) {
        if (n.spawn.guard && !n.moved && n.spawn.guard.weak.includes('scare')) n.onScare(g, c.pos);
        else {
          n.flee(g, c.pos, 2.5);
          if (g.rng() < 0.5) g.say(n.ch, pick(g, ['My HAIR!', 'It\'s freezing!', 'Hey! I\'m not a petunia!']));
        }
      }
      g.chaos?.onScare(wet.length);
      break;
    }
    case 'director': {
      g.beginAction(1.0, 'ACTION!', 'proclaim', () => undefined);
      g.audio.play('clap', { pos: c.pos });
      g.audio.play('proclaim', { pos: c.pos, pitch: 1.3 });
      g.say(c, pick(g, ['And... ACTION!', 'Places! ACTION!', 'Rolling... ACTION!']), true);
      for (const n of g.around(15)) n.daze(g, 6, g.rng() < 0.3 ? pick(g, ['*dramatic pose*', '*holds very still*', 'Is this my good side?']) : undefined);
      break;
    }
    case 'cashier': {
      g.beginAction(0.8, 'Attention shoppers!', 'proclaim', () => undefined);
      g.audio.play('chime', { pos: c.pos });
      g.say(c, pick(g, ['Free samples at my till!', 'Two-for-one, checkout 3!', 'Attention shoppers!']), true);
      g.showAt(c.pos, 6, c, 12);
      break;
    }
    case 'brat': {
      g.beginAction(1.4, 'WAAAAAAH!', 'scared', () => undefined);
      g.audio.play('scream', { pos: c.pos, pitch: 1.6 });
      g.shake(0.2);
      let n0 = 0;
      for (const n of g.npcs) {
        if (n.ch.possessed || n.ch === c || n.spawn.animal) continue;
        if (Math.hypot(n.ch.pos.x - c.pos.x, n.ch.pos.z - c.pos.z) > 13) continue;
        n.onShow(g, c.pos, 7, 'lure');
        n0 += 1;
        if (g.rng() < 0.25) g.say(n.ch, pick(g, ['There, there!', 'Whose child is this?!', 'Shhh, it\'s okay!']));
      }
      g.chaos?.onWatchers(n0);
      break;
    }
    case 'guinea': {
      if (c.grounded) c.vel.y = 4;
      g.audio.play('jump', { pos: c.pos, pitch: 2.6, volume: 0.6 });
      g.say(c, pick(g, ['Wheek!', 'Wheek wheek!', 'Squeak!']), true);
      break;
    }
    default:
      break;
  }
}

/** Per-frame upkeep for abilities that last (shows, songs, phasing, conga, sniff trails). */
export function continuousAbilities(g: Game, dt: number): void {
  const c = g.controlled;
  const ab = g.ab;
  if (ab.performT > 0) {
    ab.performT -= dt;
    c.model.pose = g.hostKind === 'mascot' ? 'dance' : 'perform';
    c.model.emotion = 'happy';
    ab.performTick -= dt;
    if (ab.performTick <= 0) {
      ab.performTick = 0.3;
      g.showAt(c.pos, ab.performT + 3, c);
      if (g.rng() < 0.35) g.audio.play(g.hostKind === 'mascot' ? 'clap' : 'juggle', { pos: c.pos });
    }
    if (ab.performT <= 0) {
      g.audio.play('honk', { pos: c.pos });
      g.audio.play('clap', { pos: c.pos });
    }
  } else if (ab.singT > 0) {
    ab.singT -= dt;
    c.model.pose = 'sing';
    c.model.emotion = 'love';
    g.songAt(c, true);
    g.audio.setLoopPosition('sing', c.pos);
    if (ab.singT <= 0) g.audio.stopLoop('sing');
  } else if (ab.congaT > 0) {
    ab.congaT -= dt;
    if (!g.action) c.model.pose = 'dance';
    c.model.emotion = 'happy';
    ab.congaTick -= dt;
    if (ab.congaTick <= 0) {
      ab.congaTick = 0.35;
      let line = 0;
      for (const n of g.around(6.5)) {
        if (n.spawn.animal) continue;
        n.onFollow(g, c, 'lure', 'dance', 4, ['Conga!', 'Ba-da-da-da-HEY!', 'Wait for me!']);
      }
      for (const n of g.npcs) if (n.state === 'follow' && n.followStyle === 'dance') line += 1;
      g.chaos?.onConga(line);
      if (line >= 6) g.achieve('encore');
      if (g.rng() < 0.3) g.vfx.spawn('note', c.pos.x, c.pos.y + c.model.height + 0.3, c.pos.z, 0, 1.2, 0, ['#ffe27a', '#ff8fc0', '#5fe0b8'][Math.floor(g.rng() * 3)], 0.4, 1.2);
    }
  } else if (!g.action) {
    c.model.pose = g.carrying ? 'carry' : 'none';
    if (c !== g.glim) c.model.emotion = g.suspicionMax > 0.6 ? 'alarmed' : c.running ? 'happy' : 'neutral';
    else c.model.emotion = g.suspicionMax > 0.6 ? 'alarmed' : 'happy';
  }
  if (ab.phaseT > 0) {
    ab.phaseT -= dt;
    if (g.rng() < 0.4) g.vfx.spawn('puff', c.pos.x + (g.rng() - 0.5), c.pos.y + 0.8, c.pos.z + (g.rng() - 0.5), 0, 0.3, 0, '#bfe6ff', 0.4, 0.8);
    g.audio.setLoopPosition('phaseLoop', c.pos);
    if (ab.phaseT <= 0) {
      c.mover.phasing = false;
      if (g.col.overlapsSolid(c.pos.x, c.pos.y, c.pos.z, c.mover)) {
        c.mover.phasing = true;
        ab.phaseT = 0.3;
      } else g.endPhase(false);
    }
  }
  if (ab.sniffT > 0) {
    ab.sniffT -= dt;
    // A scent trail of sparkles toward the nearest dig spot.
    let best: THREE.Vector3 | null = null;
    let bd = 40;
    for (const o of g.objects) {
      if (!o.id.startsWith('dig') || o.done) continue;
      const d = o.distanceTo(c.pos);
      if (d < bd) {
        bd = d;
        best = o.pos;
      }
    }
    if (best && g.rng() < dt * 14) {
      const t = g.rng();
      g.vfx.spawn('spark', c.pos.x + (best.x - c.pos.x) * t, 0.35, c.pos.z + (best.z - c.pos.z) * t, 0, 0.5, 0, '#ffe27a', 0.3, 0.9);
    }
  }
}
