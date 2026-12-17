export type UpgradeId =
  | 'autoTimers' | 'smartSensors' | 'greenWave' | 'emergencyPriority'
  | 'pedSignals' | 'trafficCameras' | 'rapidTow' | 'rightTurnLanes';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  icon: string;
  desc: string;
  effect: string;
  cost: number;
  requires?: UpgradeId;
  unlockLevel: number; // career level that must be completed before it can be bought
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'autoTimers', name: 'Auto Timers', icon: '⏱', cost: 120, unlockLevel: 1,
    desc: 'Junctions can cycle their lights on a fixed timer.',
    effect: 'Unlocks AUTO mode for any signal (tap a light, then the mode chip).',
  },
  {
    id: 'rightTurnLanes', name: 'Right-Turn Lanes', icon: '↱', cost: 150, unlockLevel: 1,
    desc: 'Drivers may turn right on red after a full stop.',
    effect: 'Right turns keep flowing while their light is red.',
  },
  {
    id: 'pedSignals', name: 'Pedestrian Signals', icon: '🚶', cost: 180, unlockLevel: 2,
    desc: 'Countdown walk signals keep crowds moving.',
    effect: 'Pedestrians cross 25% faster and jaywalk far less.',
  },
  {
    id: 'trafficCameras', name: 'Traffic Cameras', icon: '📷', cost: 240, unlockLevel: 2,
    desc: 'Red-light cameras make reckless drivers think twice.',
    effect: 'Red-light running drops by 75%.',
  },
  {
    id: 'rapidTow', name: 'Rapid Tow Crews', icon: '🛻', cost: 260, unlockLevel: 3,
    desc: 'Tow trucks on standby across the city.',
    effect: 'Accidents are cleared almost twice as fast.',
  },
  {
    id: 'smartSensors', name: 'Smart Sensors', icon: '📡', cost: 380, unlockLevel: 3, requires: 'autoTimers',
    desc: 'Inductive loops measure queues at every approach.',
    effect: 'Unlocks SMART mode: lights adapt to live demand.',
  },
  {
    id: 'emergencyPriority', name: 'Emergency Priority', icon: '🚑', cost: 320, unlockLevel: 4,
    desc: 'Transponders let sirens request a green light.',
    effect: 'Emergency vehicles automatically pre-empt signals ahead of them.',
  },
  {
    id: 'greenWave', name: 'Green Wave', icon: '〰', cost: 420, unlockLevel: 4, requires: 'autoTimers',
    desc: 'Neighbouring timers are offset so platoons hit green after green.',
    effect: 'AUTO junctions coordinate their cycles along shared corridors.',
  },
];

export const upgradeById = (id: UpgradeId) => UPGRADES.find((u) => u.id === id)!;
