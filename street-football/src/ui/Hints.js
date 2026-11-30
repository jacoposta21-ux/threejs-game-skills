// First-time contextual hints: each one appears once, at the moment it is useful, and is
// remembered in saved progress. Text adapts to keyboard or touch controls.

const HINTS = [
  {
    id: 'move',
    when: (s) => s.phase === 'lobby' && s.idle > 2.5,
    key: 'WASD',
    touch: 'STICK',
    text: 'Move with W A S D',
    touchText: 'Drag anywhere on the left to move',
    done: (s) => s.moved > 3,
  },
  {
    id: 'sprint',
    when: (s) => s.hasBall && s.runningWithBall > 2 && !s.sprinting,
    key: 'SHIFT',
    touch: 'EDGE',
    text: 'Hold SHIFT to sprint with the ball',
    touchText: 'Push the stick to the edge to sprint',
    done: (s) => s.sprinting,
  },
  {
    id: 'skill',
    when: (s) => s.hasBall && (s.defenderAhead || (s.phase === 'lobby' && s.ballTime > 6)),
    key: 'L',
    touch: 'SKILL',
    text: 'Press L for a skill move to beat your man',
    touchText: 'Tap SKILL to beat your man',
    done: (s) => s.tricks > 0,
  },
  {
    id: 'shoot',
    when: (s) => s.hasBall && s.goalDist < 12,
    key: 'J',
    touch: 'SHOOT',
    text: 'Hold J to power up, release to shoot',
    touchText: 'Hold SHOOT to power up, release to shoot',
    done: (s) => s.shots > 0,
  },
  {
    id: 'flair',
    when: (s) => s.hasBall && s.tricks > 0 && s.flair === 0 && s.sinceTrick > 1.5,
    key: 'I',
    touch: 'FLAIR',
    text: 'Press I for flair moves: elastico, sombrero, drag-back',
    touchText: 'Tap FLAIR for an elastico; add a direction for more',
    done: (s) => s.flair > 0,
  },
  {
    id: 'pass',
    when: (s) => s.phase === 'playing' && s.hasBall && s.pressed,
    key: 'K',
    touch: 'PASS',
    text: 'Under pressure? Press K to pass',
    touchText: 'Under pressure? Tap PASS',
    done: (s) => s.passes > 0,
  },
  {
    id: 'tackle',
    when: (s) => s.phase === 'playing' && s.theyHaveIt && s.carrierDist < 4,
    key: 'U',
    touch: 'TACKLE',
    text: 'Press U to tackle (with SHIFT: slide)',
    touchText: 'Tap TACKLE to win it back',
    done: (s) => s.tackles > 0,
  },
  {
    id: 'switch',
    when: (s) => s.phase === 'playing' && s.theyHaveIt && s.carrierDist > 11,
    key: 'O',
    touch: 'SWITCH',
    text: 'Press O to switch to the player nearest the ball',
    touchText: 'Tap SWITCH to control the player nearest the ball',
    done: (s) => s.switches > 0,
  },
  {
    id: 'gamebreaker',
    when: (s) => s.phase === 'playing' && s.gbReady,
    key: 'H',
    touch: 'GB',
    text: 'Gamebreaker ready: press H for 10 s of unstoppable shots',
    touchText: 'Gamebreaker ready: tap GB',
    done: (s) => !s.gbReady,
  },
];

export class Hints {
  constructor(progress) {
    this.progress = progress;
    this.el = document.getElementById('hint');
    this.keyEl = document.getElementById('hint-key');
    this.textEl = document.getElementById('hint-text');
    this.current = null;
    this.gap = 1.5; // seconds before the next hint may show
  }

  get seen() {
    return this.progress.data.hints ?? (this.progress.data.hints = []);
  }

  /** s: a snapshot of the situation (see Game.hintState). */
  update(dt, s, touch) {
    if (!this.el) return;
    if (this.current) {
      this.current.t += dt;
      // Gone once the player does it, or after a while.
      if (this.current.def.done(s) || this.current.t > 7 || s.blocked) this.hide();
      return;
    }
    this.gap -= dt;
    if (this.gap > 0 || s.blocked) return;
    const seen = this.seen;
    const def = HINTS.find((h) => !seen.includes(h.id) && h.when(s) && !h.done(s));
    if (!def) return;
    this.current = { def, t: 0 };
    this.progress.update((d) => {
      d.hints = [...(d.hints ?? []), def.id];
    });
    this.keyEl.textContent = touch ? def.touch : def.key;
    this.textEl.textContent = touch ? def.touchText : def.text;
    this.el.classList.remove('hidden', 'out');
    this.el.classList.remove('in');
    void this.el.offsetWidth;
    this.el.classList.add('in');
  }

  hide() {
    this.current = null;
    this.gap = 4;
    this.el.classList.add('out');
    setTimeout(() => {
      if (!this.current) this.el.classList.add('hidden');
    }, 350);
  }

  reset() {
    if (this.current) this.hide();
  }
}
