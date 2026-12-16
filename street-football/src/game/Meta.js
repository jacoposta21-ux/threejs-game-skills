// Meta progression: player level (XP from matches), level-locked cosmetics, and a daily challenge with a streak.

/** XP needed to go from level n to n + 1. */
const stepFor = (n) => 3000 + (n - 1) * 1500;

/** Level and progress inside it for a total XP. */
export function levelFor(xp) {
  let level = 1;
  let rest = Math.max(0, xp);
  while (rest >= stepFor(level) && level < 99) {
    rest -= stepFor(level);
    level += 1;
  }
  return { level, into: rest, need: stepFor(level) };
}

/** Boots for your side and the celebration your players do: unlocked by level. */
export const BOOTS = [
  { id: 'team', label: 'TEAM', color: null, level: 1 },
  { id: 'gold', label: 'GOLD', color: '#f6c915', level: 2 },
  { id: 'neon', label: 'NEON', color: '#4bff8a', level: 4 },
  { id: 'black', label: 'STEALTH', color: '#141414', level: 6 },
  { id: 'pink', label: 'FLAMINGO', color: '#ff4fa8', level: 8 },
  { id: 'ice', label: 'ICE', color: '#bfeaff', level: 10 },
];

export const CELEBRATIONS = [
  { id: 'random', label: 'MIX', level: 1 },
  { id: 'airplane', label: 'AIRPLANE', level: 1 },
  { id: 'slide', label: 'KNEE SLIDE', level: 3 },
  { id: 'fist', label: 'FIST PUMP', level: 5 },
  { id: 'dance', label: 'DANCE', level: 7 },
  { id: 'jump', label: 'JUMPS', level: 9 },
];

/** Reward for the daily challenge, in XP. */
export const DAILY_XP = 2000;

/** Bonus for the first win of each day, in XP. */
export const FIRST_WIN_XP = 1000;

/**
 * Daily challenges. `metric` reads the match log; `per: 'match'` needs it in a single match,
 * otherwise progress adds up over the day. `court` / `mode` limit where it counts.
 */
const DAILIES = [
  { id: 'goals3', text: 'Score 3 goals in one match', metric: 'goals', target: 3, per: 'match' },
  { id: 'tricks10', text: 'Land 10 skill moves', metric: 'tricks', target: 10 },
  { id: 'aerial', text: 'Score with a volley or a bicycle kick', metric: 'aerialGoals', target: 1 },
  { id: 'combo4', text: 'Reach a x4 combo', metric: 'maxCombo', target: 4, per: 'match' },
  { id: 'nutmeg2', text: 'Nutmeg 2 defenders', metric: 'nutmegs', target: 2 },
  { id: 'slide3', text: 'Win the ball with 3 slide tackles', metric: 'slideWins', target: 3 },
  { id: 'style6k', text: 'Score 6,000 style in one match', metric: 'style', target: 6000, per: 'match' },
  { id: 'gbgoal', text: 'Score during a Gamebreaker', metric: 'gbGoals', target: 1 },
  { id: 'win2', text: 'Win 2 matches', metric: 'wins', target: 2 },
  { id: 'cleansheet', text: 'Win without conceding', metric: 'cleanWins', target: 1 },
  { id: 'tokyo', text: 'Win a match in Tokyo', metric: 'wins', target: 1, court: 'tokyo' },
  { id: 'london', text: 'Win a match in London', metric: 'wins', target: 1, court: 'london' },
  { id: 'newyork', text: 'Score 2 goals in New York', metric: 'goals', target: 2, court: 'newyork' },
  { id: 'barca', text: 'Land 6 skill moves in Barcelona', metric: 'tricks', target: 6, court: 'barcelona' },
  { id: 'onevone', text: 'Win a 1 v 1 match', metric: 'wins', target: 1, mode: 'oneVone' },
  { id: 'flair5', text: 'Land 5 flair moves (elastico, sombrero, drag-back)', metric: 'flair', target: 5 },
];

const COURT_NAMES = { brazil: 'Brazil', newyork: 'New York', london: 'London', tokyo: 'Tokyo', barcelona: 'Barcelona' };

/** Local calendar day as YYYY-MM-DD (the challenge changes at the player's midnight). */
export function today(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

function dayIndex(day) {
  const [y, m, d] = day.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

/** The same challenge for everyone on a given day. */
export function challengeFor(day) {
  const n = dayIndex(day);
  // A cheap integer hash so consecutive days do not walk the list in order.
  const h = Math.abs((n * 2654435761) >>> 0);
  return DAILIES[h % DAILIES.length];
}

export function challengeWhere(c) {
  if (c.court) return `Court: ${COURT_NAMES[c.court]} (pick it in SELECT COURT)`;
  if (c.mode === 'oneVone') return 'Mode: 1 V 1';
  return 'Any mode, any court';
}

/** Defaults merged into saved progress. */
export const META_DEFAULTS = {
  xp: 0,
  boots: 'team',
  celebration: 'random',
  daily: null, // { day, id, progress, done }
  streak: 0,
  lastDailyDone: null,
  hints: [],
  autoLevel: 'easy', // AI level used while the setting is AUTO
  autoForm: 0, // recent results: + good, - bad; two either way moves the level
  firstWinDay: null, // day the first-win-of-the-day bonus was last paid
};

/** Today's challenge state, rolled over if the saved one is from another day. */
export function dailyState(data, day = today()) {
  const c = challengeFor(day);
  if (!data.daily || data.daily.day !== day || data.daily.id !== c.id) data.daily = { day, id: c.id, progress: 0, done: false };
  // The streak breaks if yesterday's challenge was not done.
  if (data.lastDailyDone && dayIndex(day) - dayIndex(data.lastDailyDone) > 1) data.streak = 0;
  return { challenge: c, state: data.daily };
}

/**
 * Apply a match log to today's challenge. Returns true if it was completed by this call.
 * log: { goals, aerialGoals, tricks, flair, nutmegs, slideWins, maxCombo, style, gbGoals, wins, cleanWins, court, mode }
 */
export function applyDaily(data, log, day = today()) {
  const { challenge: c, state } = dailyState(data, day);
  if (state.done) return false;
  if (c.court && log.court !== c.court) return false;
  if (c.mode && log.mode !== c.mode) return false;
  const v = log[c.metric] ?? 0;
  state.progress = c.per === 'match' ? Math.max(state.progress, v) : state.progress + v;
  if (state.progress < c.target) return false;
  state.progress = c.target;
  state.done = true;
  const yesterday = dayIndex(day) - 1;
  data.streak = data.lastDailyDone && dayIndex(data.lastDailyDone) === yesterday ? data.streak + 1 : 1;
  data.lastDailyDone = day;
  data.xp += DAILY_XP;
  return true;
}

/** XP a match is worth: its style points, plus a bonus for winning. */
export function matchXp(log) {
  return Math.round(log.style + (log.wins ? 1000 : 0));
}

/** The first level-locked item still ahead of a level (boots or celebration), or null. */
export function nextUnlock(level) {
  const items = [...BOOTS.map((b) => ({ ...b, kind: 'boots' })), ...CELEBRATIONS.map((c) => ({ ...c, kind: 'celebration' }))];
  return items.filter((it) => it.level > level).sort((a, b) => a.level - b.level)[0] ?? null;
}

/** Milliseconds until the player's local midnight (when the next challenge starts). */
export function timeToTomorrow(date = new Date()) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  return next - date;
}

const AUTO_LEVELS = ['easy', 'normal', 'hard'];

/**
 * AUTO AI level after a match: winning by two or more is a good result (a big win counts double),
 * losing by two or more a bad one. Two net results either way move the level one step.
 * Returns the new level if it changed, else null.
 */
export function applyAutoLevel(data, goalDiff) {
  const delta = goalDiff >= 4 ? 2 : goalDiff >= 2 ? 1 : goalDiff <= -2 ? -1 : 0;
  data.autoForm = (data.autoForm ?? 0) + delta;
  const i = AUTO_LEVELS.indexOf(data.autoLevel ?? 'easy');
  let next = i;
  if (data.autoForm >= 2 && i < AUTO_LEVELS.length - 1) next = i + 1;
  else if (data.autoForm <= -2 && i > 0) next = i - 1;
  if (data.autoForm >= 2 || data.autoForm <= -2) data.autoForm = 0;
  if (next === i) return null;
  data.autoLevel = AUTO_LEVELS[next];
  return data.autoLevel;
}
