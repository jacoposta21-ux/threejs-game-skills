export type PersonalityId = 'calm' | 'aggressive' | 'distracted' | 'impatient' | 'inexperienced' | 'professional';

export interface Personality {
  id: PersonalityId;
  label: string;
  icon: string;
  speedFactor: number; // multiplies desired speed
  accelFactor: number;
  headway: number; // IDM time headway T (s)
  minGap: number; // IDM s0 (m)
  reaction: number; // perception update interval (s)
  patience: number; // seconds of waiting before patience reaches 0
  gapAccept: number; // seconds of critical gap when yielding
  yellowRisk: number; // 0..1 tendency to run late yellows
  redRisk: number; // 0..1 tendency to run red after patience depleted
  missSignalChance: number; // chance per decision to fail to notice a change
  honkRate: number; // honks per minute when frustrated
  hesitation: number; // extra seconds before entering an intersection
  turnFactor: number; // multiplies turning speed
  congestionAware: boolean;
  laneChangeEager: number; // 0..1
}

export const PERSONALITIES: Record<PersonalityId, Personality> = {
  calm: {
    id: 'calm', label: 'Calm', icon: '😌', speedFactor: 0.95, accelFactor: 0.85, headway: 1.6, minGap: 2.4, reaction: 0.55,
    patience: 75, gapAccept: 4.0, yellowRisk: 0.05, redRisk: 0, missSignalChance: 0, honkRate: 0.3, hesitation: 0.2, turnFactor: 0.95,
    congestionAware: false, laneChangeEager: 0.2,
  },
  aggressive: {
    id: 'aggressive', label: 'Aggressive', icon: '😠', speedFactor: 1.15, accelFactor: 1.45, headway: 0.9, minGap: 1.4, reaction: 0.4,
    patience: 28, gapAccept: 2.4, yellowRisk: 0.75, redRisk: 0.35, missSignalChance: 0, honkRate: 4, hesitation: 0, turnFactor: 1.15,
    congestionAware: true, laneChangeEager: 0.9,
  },
  distracted: {
    id: 'distracted', label: 'Distracted', icon: '📱', speedFactor: 0.97, accelFactor: 0.9, headway: 1.4, minGap: 2.0, reaction: 1.25,
    patience: 55, gapAccept: 3.2, yellowRisk: 0.3, redRisk: 0.05, missSignalChance: 0.12, honkRate: 0.5, hesitation: 0.8, turnFactor: 1,
    congestionAware: false, laneChangeEager: 0.15,
  },
  impatient: {
    id: 'impatient', label: 'Impatient', icon: '😤', speedFactor: 1.08, accelFactor: 1.25, headway: 1.1, minGap: 1.8, reaction: 0.5,
    patience: 20, gapAccept: 2.8, yellowRisk: 0.5, redRisk: 0.6, missSignalChance: 0, honkRate: 3, hesitation: 0, turnFactor: 1.05,
    congestionAware: true, laneChangeEager: 1,
  },
  inexperienced: {
    id: 'inexperienced', label: 'Inexperienced', icon: '🔰', speedFactor: 0.8, accelFactor: 0.7, headway: 2.0, minGap: 3.0, reaction: 0.85,
    patience: 60, gapAccept: 4.2, yellowRisk: 0.1, redRisk: 0, missSignalChance: 0.03, honkRate: 0.2, hesitation: 1.6, turnFactor: 0.7,
    congestionAware: false, laneChangeEager: 0.05,
  },
  professional: {
    id: 'professional', label: 'Professional', icon: '🧢', speedFactor: 1.02, accelFactor: 1.1, headway: 1.2, minGap: 2.0, reaction: 0.3,
    patience: 50, gapAccept: 3.0, yellowRisk: 0.15, redRisk: 0, missSignalChance: 0, honkRate: 0.4, hesitation: 0, turnFactor: 1.05,
    congestionAware: true, laneChangeEager: 0.5,
  },
};

export const PERSONALITY_IDS = Object.keys(PERSONALITIES) as PersonalityId[];

export const STATUS_QUIPS: Record<PersonalityId, string[]> = {
  calm: ['Enjoying the podcast.', 'In no particular hurry.', 'Waving pedestrians through.', 'Just wants to go home.'],
  aggressive: ['Late for work.', 'Has been honking for 30 seconds.', 'Tailgating professionally.', 'Thinks yellow means faster.'],
  distracted: ['Texting. Again.', 'Looking for a parking spot.', 'Singing along to the radio.', 'Definitely saw the red light.'],
  impatient: ['Regretting every life decision.', 'Counting the seconds.', 'Considering a career as a pilot.', 'Late for a very important date.'],
  inexperienced: ['Got the licence last Tuesday.', 'Hands at ten and two.', 'Mirror, signal, panic.', 'Hoping nobody honks.'],
  professional: ['On schedule.', 'Delivering on time, as always.', 'Has driven this route 4,000 times.', 'Calculating optimal lane.'],
};
