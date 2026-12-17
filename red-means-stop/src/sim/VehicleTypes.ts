export type VehicleKind =
  | 'compact' | 'sedan' | 'suv' | 'sports' | 'van' | 'pickup' | 'bus' | 'schoolbus' | 'motorcycle'
  | 'truck' | 'police' | 'ambulance' | 'firetruck' | 'taxi' | 'tuktuk' | 'tow';

export interface VehicleSpec {
  kind: VehicleKind;
  label: string;
  length: number;
  width: number;
  height: number;
  maxSpeed: number; // m/s
  accel: number; // m/s^2 comfortable max
  decel: number; // comfortable braking m/s^2
  maxDecel: number; // emergency braking
  turnSlow: number; // fraction of speed kept through tight turns (lower = slower turning radius)
  mass: number;
  reward: number; // base $ on delivery
  emergency?: boolean;
  paints: string[];
}

const CIV = ['#d8463b', '#2f7f8f', '#e0b13a', '#efe9dc', '#2c3e63', '#7f9c6b', '#7fb6d8', '#3a3a40', '#b9bec4', '#c8734a', '#8a5a9e'];

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  compact: { kind: 'compact', label: 'Compact', length: 3.7, width: 1.75, height: 1.5, maxSpeed: 13, accel: 2.2, decel: 3.2, maxDecel: 8, turnSlow: 0.75, mass: 1000, reward: 8, paints: CIV },
  sedan: { kind: 'sedan', label: 'Sedan', length: 4.5, width: 1.85, height: 1.45, maxSpeed: 14, accel: 2.4, decel: 3.4, maxDecel: 8.5, turnSlow: 0.72, mass: 1400, reward: 10, paints: CIV },
  suv: { kind: 'suv', label: 'SUV', length: 4.8, width: 2.0, height: 1.85, maxSpeed: 13.5, accel: 2.1, decel: 3.0, maxDecel: 7.5, turnSlow: 0.68, mass: 2000, reward: 11, paints: CIV },
  sports: { kind: 'sports', label: 'Sports car', length: 4.4, width: 1.95, height: 1.2, maxSpeed: 17, accel: 3.8, decel: 4.2, maxDecel: 9.5, turnSlow: 0.8, mass: 1300, reward: 14, paints: ['#d8263b', '#f2c230', '#2f6fd8', '#f07a2a', '#1d1d22', '#3fbf7f'] },
  van: { kind: 'van', label: 'Delivery van', length: 5.4, width: 2.05, height: 2.4, maxSpeed: 12, accel: 1.7, decel: 2.8, maxDecel: 7, turnSlow: 0.62, mass: 2600, reward: 16, paints: ['#efe9dc', '#d8463b', '#2c5e8f', '#e0b13a', '#5d8a54'] },
  pickup: { kind: 'pickup', label: 'Pickup truck', length: 5.3, width: 2.0, height: 1.9, maxSpeed: 13, accel: 2.0, decel: 3.0, maxDecel: 7.5, turnSlow: 0.66, mass: 2200, reward: 12, paints: CIV },
  bus: { kind: 'bus', label: 'City bus', length: 11, width: 2.55, height: 3.1, maxSpeed: 11, accel: 1.1, decel: 2.2, maxDecel: 6, turnSlow: 0.45, mass: 11000, reward: 30, paints: ['#2f7f8f', '#d8463b', '#3f8f5a'] },
  schoolbus: { kind: 'schoolbus', label: 'School bus', length: 10, width: 2.5, height: 3.0, maxSpeed: 10, accel: 1.0, decel: 2.2, maxDecel: 6, turnSlow: 0.45, mass: 10000, reward: 32, paints: ['#f2b820'] },
  motorcycle: { kind: 'motorcycle', label: 'Motorcycle', length: 2.1, width: 0.8, height: 1.4, maxSpeed: 15, accel: 3.6, decel: 4.5, maxDecel: 8, turnSlow: 0.85, mass: 250, reward: 6, paints: ['#d8263b', '#1d1d22', '#2f6fd8', '#efe9dc', '#e0b13a', '#3fbf7f'] },
  truck: { kind: 'truck', label: 'Heavy truck', length: 9.5, width: 2.55, height: 3.5, maxSpeed: 10.5, accel: 0.85, decel: 2.0, maxDecel: 5.5, turnSlow: 0.4, mass: 16000, reward: 26, paints: ['#d8463b', '#2c5e8f', '#efe9dc', '#e0b13a', '#5d8a54', '#3a3a40'] },
  police: { kind: 'police', label: 'Police car', length: 4.7, width: 1.9, height: 1.6, maxSpeed: 17, accel: 3.2, decel: 4.2, maxDecel: 9, turnSlow: 0.75, mass: 1600, reward: 40, emergency: true, paints: ['#f4f4f0'] },
  ambulance: { kind: 'ambulance', label: 'Ambulance', length: 6.0, width: 2.2, height: 2.7, maxSpeed: 16, accel: 2.4, decel: 3.6, maxDecel: 8, turnSlow: 0.6, mass: 3500, reward: 50, emergency: true, paints: ['#f4f4f0'] },
  firetruck: { kind: 'firetruck', label: 'Fire truck', length: 9.0, width: 2.5, height: 3.2, maxSpeed: 14, accel: 1.6, decel: 3.0, maxDecel: 7, turnSlow: 0.45, mass: 14000, reward: 55, emergency: true, paints: ['#d62a2a'] },
  taxi: { kind: 'taxi', label: 'Taxi', length: 4.6, width: 1.85, height: 1.6, maxSpeed: 14.5, accel: 2.7, decel: 3.6, maxDecel: 8.5, turnSlow: 0.75, mass: 1450, reward: 13, paints: ['#f2c230'] },
  tuktuk: { kind: 'tuktuk', label: 'Tuk-tuk', length: 2.8, width: 1.4, height: 1.8, maxSpeed: 10, accel: 2.0, decel: 3.0, maxDecel: 6.5, turnSlow: 0.8, mass: 450, reward: 9, paints: ['#2f9f6f', '#d8463b', '#2f6fd8', '#f2c230'] },
  tow: { kind: 'tow', label: 'Tow truck', length: 6.2, width: 2.2, height: 2.4, maxSpeed: 15, accel: 2.3, decel: 3.6, maxDecel: 8, turnSlow: 0.6, mass: 4000, reward: 0, paints: ['#f29a20'] },
};

export const VEHICLE_KINDS = Object.keys(VEHICLE_SPECS) as VehicleKind[];
