// Deterministic hand-authored layout of Chromatic Island.
// X: west → east, Z: north → south. Island centre (0,0). Coasts at roughly ±190.
import type { Vec2 } from '../util/math';

export type DistrictId = 'village' | 'farm' | 'forest' | 'harbor' | 'city' | 'industry' | 'mountain';

export interface DistrictDef {
  id: DistrictId;
  name: string;
  center: Vec2;
  radius: number;
  /** plateau height the terrain is flattened toward */
  height: number;
  /** 0..1 strength of terrain flattening */
  flatten: number;
  /** contribution to island progress (sums to 1) */
  weight: number;
  /** UI accent colour */
  color: string;
  tower: Vec2;
}

export const DISTRICTS: DistrictDef[] = [
  { id: 'village', name: 'Central Village', center: { x: 0, z: 20 }, radius: 50, height: 6, flatten: 0.92, weight: 0.1, color: '#f2a65a', tower: { x: 14, z: 40 } },
  { id: 'farm', name: 'Golden Fields', center: { x: 105, z: -85 }, radius: 58, height: 9, flatten: 0.85, weight: 0.12, color: '#e8c547', tower: { x: 88, z: -60 } },
  { id: 'forest', name: 'Whispering Forest', center: { x: -105, z: -65 }, radius: 58, height: 12, flatten: 0.35, weight: 0.15, color: '#5fb36a', tower: { x: -118, z: -88 } },
  { id: 'harbor', name: 'Sunset Harbor', center: { x: 95, z: 140 }, radius: 46, height: 2.4, flatten: 0.9, weight: 0.13, color: '#3fb7c9', tower: { x: 70, z: 128 } },
  { id: 'city', name: 'Spectrum City', center: { x: -100, z: 100 }, radius: 55, height: 5, flatten: 0.97, weight: 0.25, color: '#b07de8', tower: { x: -140, z: 86 } },
  { id: 'industry', name: 'Ironworks', center: { x: 130, z: 25 }, radius: 46, height: 4, flatten: 0.96, weight: 0.15, color: '#e46d4f', tower: { x: 148, z: 6 } },
  { id: 'mountain', name: 'Mount Prism', center: { x: 0, z: -145 }, radius: 52, height: 0, flatten: 0, weight: 0.1, color: '#8fb4ff', tower: { x: 0, z: -150 } },
];

export const DISTRICT_BY_ID = Object.fromEntries(DISTRICTS.map((d) => [d.id, d])) as Record<DistrictId, DistrictDef>;

export function districtAt(x: number, z: number): DistrictDef {
  let best = DISTRICTS[0];
  let bestScore = Infinity;
  for (const d of DISTRICTS) {
    const score = Math.hypot(x - d.center.x, z - d.center.z) / d.radius;
    if (score < bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

export const MOUNTAIN_PEAK = { x: 0, z: -150, height: 60 };
export const LAKE = { x: -58, z: -42, radius: 17 };

/** River from Mount Prism through the forest lake, past the village, to the south coast. */
export const RIVER_UPPER: Vec2[] = [
  { x: 14, z: -116 },
  { x: -2, z: -100 },
  { x: -22, z: -84 },
  { x: -36, z: -66 },
  { x: -50, z: -54 },
];
export const RIVER_LOWER: Vec2[] = [
  { x: -54, z: -28 },
  { x: -44, z: -8 },
  { x: -34, z: 14 },
  { x: -30, z: 38 },
  { x: -14, z: 66 },
  { x: 4, z: 100 },
  { x: 20, z: 140 },
  { x: 30, z: 175 },
  { x: 36, z: 215 },
];

export interface RoadDef {
  id: string;
  width: number;
  kind: 'asphalt' | 'dirt' | 'cobble' | 'path';
  points: Vec2[];
}

export const ROADS: RoadDef[] = [
  { id: 'village-farm', width: 6, kind: 'asphalt', points: [{ x: 22, z: 4 }, { x: 40, z: -14 }, { x: 58, z: -40 }, { x: 78, z: -60 }, { x: 96, z: -72 }] },
  { id: 'village-forest', width: 5, kind: 'dirt', points: [{ x: -22, z: 10 }, { x: -46, z: 2 }, { x: -66, z: -14 }, { x: -82, z: -38 }, { x: -96, z: -58 }] },
  { id: 'village-harbor', width: 6, kind: 'asphalt', points: [{ x: 16, z: 42 }, { x: 34, z: 66 }, { x: 52, z: 92 }, { x: 70, z: 112 }, { x: 86, z: 126 }] },
  { id: 'village-city', width: 6, kind: 'asphalt', points: [{ x: -18, z: 36 }, { x: -40, z: 52 }, { x: -60, z: 70 }, { x: -76, z: 84 }] },
  { id: 'village-industry', width: 7, kind: 'asphalt', points: [{ x: 26, z: 22 }, { x: 54, z: 26 }, { x: 82, z: 22 }, { x: 106, z: 24 }] },
  {
    id: 'mountain-road',
    width: 5,
    kind: 'dirt',
    points: [
      { x: 6, z: -8 }, { x: 18, z: -36 }, { x: 36, z: -62 }, { x: 46, z: -94 }, { x: 38, z: -124 }, { x: 20, z: -168 },
      { x: -10, z: -182 }, { x: -36, z: -168 }, { x: -40, z: -140 }, { x: -26, z: -122 }, { x: -12, z: -136 }, { x: -4, z: -146 },
    ],
  },
  { id: 'city-forest', width: 5, kind: 'dirt', points: [{ x: -118, z: 62 }, { x: -134, z: 28 }, { x: -128, z: -8 }, { x: -116, z: -36 }] },
  { id: 'industry-harbor', width: 6, kind: 'asphalt', points: [{ x: 124, z: 52 }, { x: 128, z: 84 }, { x: 116, z: 114 }, { x: 104, z: 124 }] },
  { id: 'farm-industry', width: 5, kind: 'dirt', points: [{ x: 116, z: -52 }, { x: 132, z: -26 }, { x: 134, z: 0 }] },
  { id: 'promenade', width: 5, kind: 'cobble', points: [{ x: 58, z: 150 }, { x: 80, z: 160 }, { x: 104, z: 164 }, { x: 126, z: 156 }, { x: 140, z: 140 }] },
];

/** Narrow hiking trails (not flattened as hard, rendered as dirt paths). */
export const TRAILS: RoadDef[] = [
  { id: 'forest-trail-a', width: 2.2, kind: 'path', points: [{ x: -96, z: -58 }, { x: -110, z: -76 }, { x: -126, z: -86 }, { x: -142, z: -78 }, { x: -150, z: -58 }] },
  { id: 'forest-trail-b', width: 2.2, kind: 'path', points: [{ x: -96, z: -58 }, { x: -86, z: -80 }, { x: -76, z: -98 }, { x: -62, z: -110 }] },
  { id: 'mountain-trail', width: 2.2, kind: 'path', points: [{ x: -26, z: -122 }, { x: -18, z: -104 }, { x: 0, z: -98 }, { x: 14, z: -110 }] },
  { id: 'lake-trail', width: 2.2, kind: 'path', points: [{ x: -66, z: -14 }, { x: -72, z: -30 }, { x: -76, z: -44 }] },
];

export interface StationDef {
  id: string;
  kind: 'refill' | 'workshop';
  pos: Vec2;
  district: DistrictId;
}

export const STATIONS: StationDef[] = [
  { id: 'refill-village', kind: 'refill', pos: { x: 10, z: 8 }, district: 'village' },
  { id: 'workshop-village', kind: 'workshop', pos: { x: -10, z: 8 }, district: 'village' },
  { id: 'refill-village-s', kind: 'refill', pos: { x: 4, z: 46 }, district: 'village' },
  { id: 'refill-farm', kind: 'refill', pos: { x: 96, z: -76 }, district: 'farm' },
  { id: 'refill-forest', kind: 'refill', pos: { x: -94, z: -52 }, district: 'forest' },
  { id: 'refill-harbor', kind: 'refill', pos: { x: 88, z: 132 }, district: 'harbor' },
  { id: 'refill-city', kind: 'refill', pos: { x: -84, z: 88 }, district: 'city' },
  { id: 'workshop-city', kind: 'workshop', pos: { x: -112, z: 82 }, district: 'city' },
  { id: 'refill-industry', kind: 'refill', pos: { x: 112, z: 28 }, district: 'industry' },
  { id: 'workshop-industry', kind: 'workshop', pos: { x: 120, z: 38 }, district: 'industry' },
  { id: 'refill-mountain', kind: 'refill', pos: { x: -8, z: -138 }, district: 'mountain' },
  { id: 'refill-mountain-low', kind: 'refill', pos: { x: 40, z: -100 }, district: 'mountain' },
];

export const DRONE_PADS: { district: DistrictId; pos: Vec2 }[] = [
  { district: 'village', pos: { x: -16, z: 2 } },
  { district: 'industry', pos: { x: 116, z: 44 } },
  { district: 'city', pos: { x: -118, z: 88 } },
];

export const SPAWN = { x: 1.0, z: 24.4, yaw: 0.2 };

/** 30 hidden Color Crystals: x, z, optional y offset above ground (rooftops etc.), hint. */
export const CRYSTALS: { x: number; z: number; y?: number; hint: string }[] = [
  { x: 23, z: 8, y: 9.5, hint: 'Clock tower balcony' },
  { x: -26, z: 30, hint: 'Riverbank behind the houses' },
  { x: 30, z: 46, hint: 'Behind the bakery' },
  { x: -6, z: -2, hint: 'Village north garden' },
  { x: 128, z: -112, hint: 'Far corner of the orchard' },
  { x: 92, z: -100, y: 7, hint: 'Barn hayloft' },
  { x: 122, z: -72, y: 21, hint: 'Water tower' },
  { x: -64, z: -62, hint: 'Forest waterfall' },
  { x: -150, z: -58, hint: 'End of the forest trail' },
  { x: -126, z: -86, hint: 'Forest clearing' },
  { x: -140, z: -40, hint: 'Hidden cave' },
  { x: -62, z: -110, hint: 'Observation platform' },
  { x: -112, z: -50, hint: 'Campsite' },
  { x: 140, z: 140, hint: 'End of the promenade' },
  { x: 128, z: 172, hint: 'Tip of the long dock' },
  { x: 62, z: 168, hint: 'Rock pools' },
  { x: 108, z: 120, y: 15, hint: 'Lighthouse gallery' },
  { x: -110, z: 120, y: 33, hint: 'Skyscraper rooftop' },
  { x: -84, z: 118, y: 13, hint: 'Rooftop garden' },
  { x: -132, z: 104, hint: 'Basketball court' },
  { x: -70, z: 128, hint: 'City park sculpture' },
  { x: 150, z: 46, y: 9, hint: 'Container stack' },
  { x: 156, z: 2, hint: 'Behind the reactor' },
  { x: 108, z: 6, hint: 'Rail yard' },
  { x: 14, z: -116, hint: 'Waterfall source' },
  { x: -36, z: -168, hint: 'Mountain switchback' },
  { x: 12, z: -160, y: 6, hint: 'Observatory dome' },
  { x: -20, z: -132, hint: 'Mountain shelter' },
  { x: 30, z: -142, hint: 'Cliff-edge viewpoint' },
  { x: -170, z: 20, hint: 'West coast cove' },
];

export const LANDMARKS: { id: string; name: string; pos: Vec2 }[] = [
  { id: 'fountain', name: 'Village Fountain', pos: { x: 0, z: 20 } },
  { id: 'clock', name: 'Clock Tower', pos: { x: 22, z: 8 } },
  { id: 'windmill', name: 'Windmill', pos: { x: 120, z: -96 } },
  { id: 'waterfall', name: 'Forest Waterfall', pos: { x: -62, z: -58 } },
  { id: 'cabin', name: 'Forest Cabin', pos: { x: -130, z: -66 } },
  { id: 'lighthouse', name: 'Lighthouse', pos: { x: 108, z: 120 } },
  { id: 'skyscraper', name: 'Prism Spire', pos: { x: -110, z: 120 } },
  { id: 'reactor', name: 'Reactor', pos: { x: 148, z: 6 } },
  { id: 'observatory', name: 'Observatory', pos: { x: 10, z: -160 } },
  { id: 'lake', name: 'Mirror Lake', pos: { x: -58, z: -42 } },
];
