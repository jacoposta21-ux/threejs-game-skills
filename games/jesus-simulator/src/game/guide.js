/**
 * Player guidance: the first-time tutorial, how to use each miracle, and which
 * miracle a mission still needs. Pure data/helpers; GameSession owns the state
 * (`flags.tut`) and the HUD.
 */
import { MIRACLES, MIRACLE_REVEALS } from './miracles.js';
import { LANDMARKS } from '../world/layout.js';

/** How to aim each miracle (shared by desktop and touch hints). */
const AIM = {
  'miracle.divine-push': 'face the crates, the chickens or a person',
  'miracle.multiplication': 'aim at bread or fish on a stall (hold to repeat)',
  'miracle.water-to-wine': 'aim at the well, a trough or a stone jar',
  'miracle.walk-on-water': 'use it at the lake shore, then walk out',
  'miracle.healing-touch': 'aim at someone who is hurt or limping',
  'miracle.holy-levitation': 'aim at a person or an object (hold to lift and steer)',
};

/** One-line how-to for a miracle, worded for the current input. */
export function howToUse(miracleId, touch) {
  const m = MIRACLES.find((x) => x.id === miracleId);
  if (!m) return '';
  const aim = AIM[miracleId] || 'aim with the crosshair';
  return touch
    ? `Tap its icon in the hotbar, ${aim}, then tap the gold button.`
    : `Press <kbd>${m.key}</kbd>, ${aim}, then click (or press <kbd>Q</kbd>).`;
}

/** The landmark that reveals a miracle. */
export function revealPlace(miracleId) {
  const landmarkId = Object.keys(MIRACLE_REVEALS).find((k) => MIRACLE_REVEALS[k] === miracleId);
  return LANDMARKS.find((l) => l.id === landmarkId) || null;
}

/** The first miracle a mission needs from its current step on (or null). */
export function missionNeeds(def, stepIndex) {
  for (let i = stepIndex; i < def.steps.length; i += 1) {
    const st = def.steps[i];
    const need = st.needs || (st.kind === 'miracle' ? st.miracle : null);
    if (need) return need;
  }
  return null;
}

/** Tutorial steps (flags.tut). 0 / missing = finished or not a new game. */
export const TUTORIAL = {
  WORKSHOP: 1, // walk to the family workshop (reveals Divine Push)
  PUSH: 2, // use Divine Push once
  MARY: 3, // talk to Mary and accept The Wedding Wine
};

export function moveHint(touch) {
  return touch ? 'Move with your left thumb · drag anywhere else to look around.' : 'Move with <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> · look around with the mouse.';
}

export function talkHint(touch) {
  return touch ? 'Walk up to her and tap the glowing speech button, then pick ★ The Wedding Wine.' : 'Walk up to her and press <kbd>E</kbd>, then pick ★ The Wedding Wine.';
}
