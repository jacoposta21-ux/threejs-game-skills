import { HOSTS } from '../characters/Archetypes';
import type { CharacterSpec, Extra, HairType, HatType } from '../characters/CharacterModel';

export interface Costume {
  id: string;
  name: string;
  /** Where it comes from: start, a level's hidden box, the shop, or a Chaos challenge. */
  source: 'start' | 'level' | 'shop' | 'chaos';
  /** Level id (source 'level') or challenge id (source 'chaos'). */
  from?: string;
  price?: number;
  body: string;
  dark: string;
  iris?: string;
  pattern?: { color2: string; kind: 'stripes' | 'dots' };
  hat?: { type: HatType; color: string; color2?: string };
  hair?: { type: HairType; color: string };
  extras?: Extra[];
  extraColor?: string;
  extraColor2?: string;
  trail: string;
}

export const COSTUMES: Costume[] = [
  { id: 'classic', name: 'Classic Glim', source: 'start', body: '#5fe0b8', dark: '#2fae88', trail: '#9ff0cf' },
  // Hidden in levels (one each).
  { id: 'conductor', name: 'Train Conductor', source: 'level', from: 'L1', body: '#5fe0b8', dark: '#2fae88', hat: { type: 'guardcap', color: '#2d3a6b' }, extras: ['tie'], extraColor: '#e2473f', trail: '#ffe27a' },
  { id: 'groom', name: 'Dapper Groom', source: 'level', from: 'L2', body: '#5fe0b8', dark: '#2fae88', hat: { type: 'tophat', color: '#1a1426', color2: '#ff8fc0' }, extras: ['bowtie'], extraColor: '#1a1426', trail: '#ff8fc0' },
  { id: 'ringmaster', name: 'Little Ringmaster', source: 'level', from: 'L3', body: '#ff8a6a', dark: '#c85a40', hat: { type: 'ringmaster', color: '#c8243a', color2: '#f2c14e' }, trail: '#f39a3d' },
  { id: 'mummy', name: 'Museum Mummy', source: 'level', from: 'L4', body: '#f4ecd8', dark: '#c8b896', pattern: { color2: '#d8cdb0', kind: 'stripes' }, iris: '#3bb3a8', trail: '#f4ecd8' },
  { id: 'sprout', name: 'Garden Sprout', source: 'level', from: 'L5', body: '#8fd17a', dark: '#4f9a5a', hat: { type: 'sunhat', color: '#f2d8a0', color2: '#ff6fb5' }, trail: '#8fd17a' },
  { id: 'starlet', name: 'Movie Starlet', source: 'level', from: 'L6', body: '#ffd0e0', dark: '#d890b0', hat: { type: 'beret', color: '#1a1426' }, extras: ['sunglasses'], trail: '#ffffff' },
  { id: 'superfan', name: 'Super Fan', source: 'level', from: 'L7', body: '#5fe0b8', dark: '#2fae88', hat: { type: 'cap', color: '#4a8fe0', color2: '#ffe27a' }, extras: ['scarf'], extraColor: '#4a8fe0', extraColor2: '#ffe27a', trail: '#4a8fe0' },
  { id: 'shopper', name: 'Bargain Hunter', source: 'level', from: 'L8', body: '#ffe27a', dark: '#d0a830', hat: { type: 'beanie', color: '#e2473f', color2: '#fbf7ee' }, extras: ['glasses'], trail: '#e2473f' },
  { id: 'labrat', name: 'Lab Rat', source: 'level', from: 'L9', body: '#c8ccd8', dark: '#8a8fa8', extras: ['goggles'], extraColor: '#3bb3a8', iris: '#e2473f', trail: '#5fe0b8' },
  { id: 'mayorette', name: 'Mini Mayor', source: 'level', from: 'L10', body: '#5fe0b8', dark: '#2fae88', hat: { type: 'tophat', color: '#1a1426', color2: '#e2473f' }, extras: ['monocle', 'sash'], extraColor: '#e2473f', extraColor2: '#f2c14e', trail: '#f2c14e' },
  // Shop.
  { id: 'ruby', name: 'Ruby Glim', source: 'shop', price: 120, body: '#ff6a6a', dark: '#c83a3a', trail: '#ff9a9a' },
  { id: 'sunny', name: 'Sunny Glim', source: 'shop', price: 120, body: '#ffd84a', dark: '#d0a020', trail: '#fff0a0' },
  { id: 'grape', name: 'Grape Glim', source: 'shop', price: 120, body: '#b48cf0', dark: '#7d4fc9', trail: '#d8c0ff' },
  { id: 'sky', name: 'Sky Glim', source: 'shop', price: 120, body: '#7ac8ff', dark: '#3a88d0', trail: '#c0e8ff' },
  { id: 'bubblegum', name: 'Bubblegum', source: 'shop', price: 180, body: '#ff9ad0', dark: '#e060a0', pattern: { color2: '#ffffff', kind: 'dots' }, trail: '#ff9ad0' },
  { id: 'midnight', name: 'Midnight', source: 'shop', price: 220, body: '#3a3a6a', dark: '#1a1a3a', iris: '#ffe27a', trail: '#7a7af0' },
  { id: 'chef', name: 'Petit Chef', source: 'shop', price: 260, body: '#5fe0b8', dark: '#2fae88', hat: { type: 'toque', color: '#ffffff' }, extras: ['scarf'], extraColor: '#e2473f', trail: '#ffffff' },
  { id: 'cop', name: 'Deputy Glim', source: 'shop', price: 260, body: '#5fe0b8', dark: '#2fae88', hat: { type: 'police', color: '#22336b', color2: '#111a38' }, extras: ['badge'], extraColor2: '#f2c14e', trail: '#4a8fe0' },
  { id: 'clowny', name: 'Clowny', source: 'shop', price: 300, body: '#fff3ea', dark: '#e0c8b8', hair: { type: 'clownPuffs', color: '#f39a3d' }, extras: ['ruffle'], extraColor: '#ff8fc0', trail: '#ffe27a' },
  { id: 'punk', name: 'Punk Rocker', source: 'shop', price: 320, body: '#5fe0b8', dark: '#2fae88', hair: { type: 'mohawk', color: '#ff3a8a' }, extras: ['sunglasses', 'chain'], extraColor: '#c0c4d0', trail: '#ff3a8a' },
  { id: 'disco', name: 'Disco Fever', source: 'shop', price: 360, body: '#ffb0f0', dark: '#d070c0', hair: { type: 'frizz', color: '#7d4fc9' }, extras: ['necklace'], extraColor2: '#f2c14e', trail: '#7d4fc9' },
  { id: 'prof', name: 'Professor', source: 'shop', price: 400, body: '#5fe0b8', dark: '#2fae88', hair: { type: 'frizz', color: '#f4f4f4' }, extras: ['glasses', 'bowtie'], extraColor: '#e2473f', trail: '#3bb3a8' },
  { id: 'beatnik', name: 'Beatnik Poet', source: 'shop', price: 420, body: '#d8c8b0', dark: '#a89070', hat: { type: 'beret', color: '#1a1426' }, extras: ['glasses', 'scarf'], extraColor: '#2a2238', trail: '#a89070' },
  { id: 'gangster', name: 'Smooth Operator', source: 'shop', price: 480, body: '#5fe0b8', dark: '#2fae88', hat: { type: 'bowler', color: '#2a2238' }, extras: ['tie', 'sunglasses'], extraColor: '#e2473f', trail: '#c0c4d0' },
  { id: 'royal', name: 'Royal Highness', source: 'shop', price: 600, body: '#f2c14e', dark: '#b88a20', extras: ['monocle', 'necklace', 'sash'], extraColor: '#7d4fc9', extraColor2: '#ffffff', trail: '#f2c14e' },
  // Chaos challenge rewards.
  { id: 'golden', name: 'Solid Gold', source: 'chaos', from: 'scare', body: '#ffd64a', dark: '#c89a10', iris: '#7a4a10', trail: '#ffd64a' },
  { id: 'zebra', name: 'Zebra', source: 'chaos', from: 'conga', body: '#fbf7ee', dark: '#1a1426', pattern: { color2: '#1a1426', kind: 'stripes' }, trail: '#ffffff' },
  { id: 'inferno', name: 'Inferno', source: 'chaos', from: 'crowd', body: '#ff7a3a', dark: '#c83a10', iris: '#ffe27a', trail: '#ff3a10' },
  { id: 'cosmic', name: 'Cosmic', source: 'chaos', from: 'throws', body: '#2a2a5a', dark: '#5a3aa0', pattern: { color2: '#ffe27a', kind: 'dots' }, iris: '#5fe0b8', trail: '#b48cf0' },
  { id: 'ghosty', name: 'Ghost Glim', source: 'chaos', from: 'daily', body: '#e6f3ff', dark: '#9fbcd8', iris: '#3a5aa0', hat: { type: 'bonnet', color: '#b79cf0', color2: '#8a6ad0' }, trail: '#d8ecff' },
];

export function costumeById(id: string): Costume {
  return COSTUMES.find((c) => c.id === id) ?? COSTUMES[0];
}

/** Glim's body spec dressed in a costume. */
export function glimSpec(id: string): CharacterSpec {
  const c = costumeById(id);
  const s = structuredClone(HOSTS.alien.spec) as CharacterSpec;
  s.torso.color = c.body;
  if (c.pattern) {
    s.torso.pattern = c.pattern.kind;
    s.torso.color2 = c.pattern.color2;
    s.torso.bands = 4;
  }
  s.head.skin = c.body;
  if (s.legs) {
    s.legs.color = c.dark;
    s.legs.shoe = c.dark;
  }
  s.arms.sleeve = c.body;
  s.arms.hand = c.dark;
  if (c.iris) s.eyes.iris = c.iris;
  if (c.hat) s.hat = { ...c.hat };
  if (c.hair) s.hair = { ...c.hair };
  s.extras = ['antennae', ...(c.extras ?? [])];
  if (c.extraColor) s.extraColor = c.extraColor;
  if (c.extraColor2) s.extraColor2 = c.extraColor2;
  return s;
}
