// On-screen commentary: one short line at the big moments, naming the players and
// reading the match situation (lead, equaliser, late drama, hat-trick...).
// Lines never pile up: a new one waits for a gap unless it matters more.

const LINES = {
  golden: ['GOLDEN GOAL! {n} WINS IT', '{n} ENDS IT — GOLDEN GOAL!'],
  ownGoal: ['OWN GOAL — {n} WILL WANT TO FORGET THAT', 'OFF {n} AND IN. UNLUCKY'],
  hattrick: ['HAT-TRICK FOR {n}!', 'THREE FOR {n} — TAKE A BOW'],
  bicycle: ['BICYCLE KICK! {n} HAS DONE IT', 'UPSIDE DOWN AND IN — {n}!'],
  late: ['LATE DRAMA FROM {n}!', '{n} RIGHT AT THE DEATH!', 'WITH SECONDS LEFT — {n}!'],
  distance: ['{n} FROM DISTANCE — UNSTOPPABLE', 'WHAT A HIT FROM {n}!', '{n} LETS FLY... AND IT FLIES IN'],
  volley: ['{n} STRAIGHT OUT OF THE SKY', 'FIRST TIME ON THE VOLLEY — {n}!'],
  lead: ['{n} PUTS {t} IN FRONT', '{t} TAKE THE LEAD', 'AND {t} ARE AHEAD — {n}!'],
  level: ['ALL SQUARE AGAIN', '{n} PULLS IT LEVEL', '{t} ARE BACK IN IT'],
  extend: ['{n} MAKES IT {s}', '{t} PULLING AWAY', '{n} AGAIN — {t} IN CONTROL'],
  pullBack: ['{n} GIVES {t} HOPE', 'ONE BACK FOR {t}', 'GAME ON — {n} SCORES'],
  opener: ['{n} BREAKS THE DEADLOCK', 'FIRST BLOOD TO {t}', '{n} OPENS THE SCORING'],
  save: ['{k} SAYS NO!', 'BIG HANDS FROM {k}', '{k} WAS EQUAL TO IT'],
  parry: ['{k} TIPS IT AWAY', 'FINGERTIPS FROM {k}!', '{k} GETS A GLOVE ON IT'],
  post: ['OFF THE WOODWORK!', 'THE POST SAVES {t}', 'INCHES FROM A GOAL'],
  nutmeg: ['THROUGH THE LEGS OF {v}!', '{v} GETS NUTMEGGED', '{n} PUTS IT THROUGH {v}'],
  lift: ['OVER THE HEAD OF {v}!', '{n} LIFTS IT OVER {v}', '{v} NEVER SAW IT COMING'],
  skins: ['{n} LEAVES {v} FOR DEAD', '{v} IS ON THE FLOOR', '{n} IS DANCING NOW', 'TOO MUCH FOR {v}'],
  slide: ['PERFECT SLIDE FROM {n}', '{n} TIMES IT PERFECTLY', 'CLEAN AS YOU LIKE — {n}'],
  minute: ['ONE MINUTE TO GO — {s}', 'SIXTY SECONDS LEFT', 'LAST MINUTE — {s}'],
};

export class Commentary {
  constructor(rng) {
    this.rng = rng;
    this.el = document.getElementById('commentary');
    this.textEl = document.getElementById('commentary-text');
    this.t = 0; // time the current line has left
    this.gap = 0; // quiet time before the next line
    this.priority = 0;
    this.pending = null;
    this.lastLine = new Map();
  }

  /** kind: a LINES key; vars: {n, v, k, t, s}; delay seconds; priority: higher interrupts lower. */
  say(kind, vars = {}, { priority = 1, delay = 0 } = {}) {
    const lines = LINES[kind];
    if (!this.el || !lines) return;
    if (this.pending && this.pending.priority > priority) return;
    if (!this.pending && this.t > 0 && priority <= this.priority) return;
    if (!this.pending && this.gap > 0 && priority <= 1) return;
    // Avoid saying the same line twice in a row for a kind.
    let i = Math.floor(this.rng() * lines.length);
    if (lines.length > 1 && i === this.lastLine.get(kind)) i = (i + 1) % lines.length;
    this.lastLine.set(kind, i);
    const text = lines[i].replace(/\{(\w)\}/g, (_, k) => vars[k] ?? '');
    this.pending = { text, priority, delay };
  }

  update(dt) {
    if (!this.el) return;
    if (this.pending) {
      this.pending.delay -= dt;
      if (this.pending.delay <= 0) this.show(this.pending);
    }
    if (this.t > 0) {
      this.t -= dt;
      if (this.t <= 0) {
        this.el.classList.add('out');
        this.gap = 2.5;
        this.priority = 0;
      }
    } else if (this.gap > 0) this.gap -= dt;
  }

  show({ text, priority }) {
    this.pending = null;
    this.textEl.textContent = text;
    this.el.classList.remove('hidden', 'out', 'in');
    void this.el.offsetWidth; // restart the slide-in
    this.el.classList.add('in');
    this.t = 2.8;
    this.priority = priority;
  }

  reset() {
    this.pending = null;
    this.t = 0;
    this.gap = 0;
    this.priority = 0;
    this.el?.classList.add('hidden');
  }
}
