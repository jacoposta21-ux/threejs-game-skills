import { WORLD_HALF, PLAY_HALF, LANDMARKS, REGIONS, CHECKPOINT, OUTPOST } from '../world/layout.js';

const EXTENT = 212; // metres from origin covered by the map image (all of Galilee)
const BASE = 1280;
const PX_PER_M = BASE / (EXTENT * 2);
const toBase = (v) => (v + EXTENT) * PX_PER_M;

/** Builds a crisp top-down map of the valley from the terrain splat + building footprints. */
export function buildMapBase(splatCanvas, footprints) {
  const c = document.createElement('canvas');
  c.width = c.height = BASE;
  const g = c.getContext('2d');
  const splatPxPerM = splatCanvas.width / (WORLD_HALF * 2);
  const sx = (WORLD_HALF - EXTENT) * splatPxPerM;
  const ss = EXTENT * 2 * splatPxPerM;
  g.imageSmoothingEnabled = true;
  g.drawImage(splatCanvas, sx, sx, ss, ss, 0, 0, BASE, BASE);
  // parchment wash so the map reads as a map, not a photo
  g.fillStyle = 'rgba(247, 230, 190, 0.28)';
  g.fillRect(0, 0, BASE, BASE);

  for (const f of footprints) {
    g.save();
    g.translate(toBase(f.x), toBase(f.z));
    g.rotate(-f.ry);
    const w = f.w * PX_PER_M;
    const d = f.d * PX_PER_M;
    g.fillStyle = f.kind === 'synagogue' ? '#fff6e2' : f.kind === 'workshop' ? '#d9a86a' : f.kind === 'roman' ? 'rgba(176, 70, 48, 0.32)' : f.kind === 'roman-tower' ? '#a3241c'
      : f.kind === 'tent' ? '#c4567a' : f.kind === 'farmyard' ? 'rgba(170, 130, 70, 0.25)' : f.kind === 'circus' ? 'rgba(160, 110, 60, 0.2)' : f.kind === 'water' ? '#4f9fb5' : '#f3e6c8';
    g.strokeStyle = 'rgba(90, 60, 30, 0.85)';
    g.lineWidth = 2;
    if (f.round) {
      g.beginPath();
      g.arc(0, 0, w / 2, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    } else {
      g.fillRect(-w / 2, -d / 2, w, d);
      g.strokeRect(-w / 2, -d / 2, w, d);
    }
    g.restore();
  }
  // edge of the playable land
  g.strokeStyle = 'rgba(140, 60, 30, 0.55)';
  g.setLineDash([10, 8]);
  g.lineWidth = 3;
  g.strokeRect(toBase(-PLAY_HALF), toBase(-PLAY_HALF), PLAY_HALF * 2 * PX_PER_M, PLAY_HALF * 2 * PX_PER_M);
  g.setLineDash([]);
  // region names, lightly lettered into the parchment
  g.font = 'italic 700 30px Palatino Linotype, Georgia, serif';
  g.textAlign = 'center';
  g.fillStyle = 'rgba(74, 44, 22, 0.42)';
  for (const r of REGIONS) {
    if (r.id === 'nazareth') continue;
    g.fillText(r.name.toUpperCase(), toBase(r.x), toBase(r.z));
  }
  return c;
}

function landmarkPin(g, x, y, discovered, highlight, scale = 1) {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  if (highlight) {
    g.fillStyle = 'rgba(255, 210, 90, 0.35)';
    g.beginPath();
    g.arc(0, 0, 13, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = discovered ? '#f2c14e' : '#fff8ea';
  g.strokeStyle = '#4a2c16';
  g.lineWidth = 2.5;
  g.beginPath();
  g.arc(0, 0, 8, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.fillStyle = '#4a2c16';
  g.font = '800 11px Trebuchet MS, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(discovered ? '✓' : '?', 0, 0.5);
  g.restore();
}

function playerArrow(g, angle, size = 11) {
  g.save();
  g.rotate(angle);
  g.fillStyle = '#b8262b';
  g.strokeStyle = '#fff';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(0, -size);
  g.lineTo(size * 0.75, size * 0.8);
  g.lineTo(0, size * 0.4);
  g.lineTo(-size * 0.75, size * 0.8);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

export class Minimap {
  constructor(canvas, base) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.base = base;
    this.radiusM = 48;
  }

  draw(pos, playerYaw, cameraYaw, discovered, nextId, time, dots) {
    const g = this.g;
    const size = this.canvas.width;
    const half = size / 2;
    const scale = half / this.radiusM / PX_PER_M;
    g.clearRect(0, 0, size, size);
    g.save();
    g.beginPath();
    g.arc(half, half, half, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#c9b27e';
    g.fillRect(0, 0, size, size);
    g.translate(half, half);
    g.rotate(cameraYaw);
    g.scale(scale, scale);
    g.drawImage(this.base, -toBase(pos.x), -toBase(pos.z));
    g.setTransform(1, 0, 0, 1, 0, 0);

    // landmarks (clamped to the rim when off-map)
    const c = Math.cos(cameraYaw);
    const s = Math.sin(cameraYaw);
    // villagers
    for (const n of dots || []) {
      const dx = (n.x - pos.x) * PX_PER_M * scale;
      const dz = (n.z - pos.z) * PX_PER_M * scale;
      const x = dx * c - dz * s;
      const y = dx * s + dz * c;
      if (Math.hypot(x, y) > half - 6) continue;
      if (n.kind === 'mission' || n.kind === 'giver') continue; // drawn on top, below
      if (n.kind === 'vehicle') {
        g.fillStyle = n.color;
        g.strokeStyle = '#fff';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(half + x, half + y - 4.5);
        g.lineTo(half + x + 4, half + y + 3.5);
        g.lineTo(half + x - 4, half + y + 3.5);
        g.closePath();
        g.fill();
        g.stroke();
        continue;
      }
      if (n.soldier) {
        // view cone (shows where a legionary is looking), red dot that pulses when hunting
        const a = n.yaw - cameraYaw;
        const fwd = Math.atan2(Math.cos(a), Math.sin(a));
        const r = n.range * PX_PER_M * scale;
        g.fillStyle = n.alert ? 'rgba(220, 40, 30, 0.28)' : 'rgba(200, 60, 40, 0.14)';
        g.beginPath();
        g.moveTo(half + x, half + y);
        g.arc(half + x, half + y, r, fwd - n.fov, fwd + n.fov);
        g.closePath();
        g.fill();
        g.fillStyle = n.alert && Math.sin(time * 10) > 0 ? '#ff5a3c' : '#b3261e';
        g.strokeStyle = '#fff';
        g.lineWidth = 1.5;
        g.beginPath();
        g.rect(half + x - 3.4, half + y - 3.4, 6.8, 6.8);
        g.fill();
        g.stroke();
        continue;
      }
      g.fillStyle = n.follower ? '#f2b632' : n.named ? '#2f6fb0' : '#5f7f9a';
      g.strokeStyle = '#fff';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(half + x, half + y, n.named ? 3.6 : 2.8, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    for (const l of LANDMARKS) {
      const dx = (l.x - pos.x) * PX_PER_M * scale;
      const dz = (l.z - pos.z) * PX_PER_M * scale;
      let x = dx * c - dz * s;
      let y = dx * s + dz * c;
      const r = Math.hypot(x, y);
      const max = half - 12;
      if (r > max) {
        x = (x / r) * max;
        y = (y / r) * max;
      }
      const isNext = l.id === nextId;
      landmarkPin(g, half + x, half + y, discovered.has(l.id), isNext && Math.sin(time * 5) > -0.3, 0.9);
    }
    // mission step (gold star, clamped to the rim) and people offering missions (gold "!")
    for (const n of dots || []) {
      if (n.kind !== 'mission' && n.kind !== 'giver') continue;
      const dx = (n.x - pos.x) * PX_PER_M * scale;
      const dz = (n.z - pos.z) * PX_PER_M * scale;
      let x = dx * c - dz * s;
      let y = dx * s + dz * c;
      const r = Math.hypot(x, y);
      const max = half - 11;
      if (r > max) {
        if (n.kind === 'giver') continue;
        x = (x / r) * max;
        y = (y / r) * max;
      }
      questMark(g, half + x, half + y, n.kind, n.tracked && Math.sin(time * 6) > -0.2);
    }
    g.translate(half, half);
    playerArrow(g, Math.PI - playerYaw + cameraYaw, 10);
    g.restore();
  }
}

function questMark(g, x, y, kind, glow, scale = 1) {
  g.save();
  g.translate(x, y);
  g.scale(scale, scale);
  if (glow) {
    g.fillStyle = 'rgba(255, 210, 90, 0.4)';
    g.beginPath();
    g.arc(0, 0, 13, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#f2b632';
  g.strokeStyle = '#4a2c16';
  g.lineWidth = 2;
  g.beginPath();
  if (kind === 'mission') {
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const rr = i % 2 ? 4 : 9;
      g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    g.closePath();
    g.fill();
    g.stroke();
  } else {
    g.arc(0, 0, 7, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = '#4a2c16';
    g.font = '900 11px Trebuchet MS, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('!', 0, 0.5);
  }
  g.restore();
}

/** Full-screen valley map used by TAB and the pause menu. */
export function drawWorldMap(canvas, base, pos, playerYaw, discovered, nextId, markers = []) {
  // draw at the size the map is actually shown (sharp, and text stays ~14 CSS px on any screen)
  const css = canvas.clientWidth || canvas.width;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const want = Math.max(240, Math.round(css * dpr));
  if (canvas.width !== want) { canvas.width = want; canvas.height = want; }
  const u = canvas.width / css; // canvas px per CSS px
  const g = canvas.getContext('2d');
  const size = canvas.width;
  const k = size / BASE;
  g.clearRect(0, 0, size, size);
  g.drawImage(base, 0, 0, size, size);
  const toMap = (v) => toBase(v) * k;
  const placed = [];
  const free = (r) => r.x >= 2 && r.y >= 2 && r.x + r.w <= size - 2 && r.y + r.h <= size - 2
    && !placed.some((o) => r.x < o.x + o.w && o.x < r.x + r.w && r.y < o.y + o.h && o.y < r.y + r.h);
  /** A label pill next to a point: below, above, right or left, whichever is free (below if none is). */
  const label = (x, y, text, { bg, fg, font = 14, gap = 12 } = {}) => {
    g.font = `700 ${font * u}px Trebuchet MS, sans-serif`;
    const w = g.measureText(text).width + 12 * u;
    const h = (font + 8) * u;
    const cands = [
      { x: x - w / 2, y: y + gap * u },
      { x: x - w / 2, y: y - gap * u - h },
      { x: x + gap * u, y: y - h / 2 },
      { x: x - gap * u - w, y: y - h / 2 },
    ].map((c) => ({ ...c, w, h }));
    const r = cands.find(free) || cands[0];
    placed.push(r);
    g.fillStyle = bg;
    g.beginPath();
    g.roundRect(r.x, r.y, r.w, r.h, 7 * u);
    g.fill();
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, r.x + r.w / 2, r.y + r.h / 2 + 0.5 * u);
  };

  const pins = LANDMARKS.map((l) => ({ l, x: toMap(l.x), y: toMap(l.z), found: discovered.has(l.id) }));
  for (const p of pins) placed.push({ x: p.x - 12 * u, y: p.y - 12 * u, w: 24 * u, h: 24 * u }); // labels never cover pins
  for (const p of pins) landmarkPin(g, p.x, p.y, p.found, p.l.id === nextId, 1.5 * u);

  for (const poi of [{ ...CHECKPOINT, label: 'Roman Checkpoint' }, { x: OUTPOST.x, z: OUTPOST.z + 22, label: 'Roman Fort' }]) {
    // Roman points of interest (not landmarks)
    const x = toMap(poi.x);
    const y = toMap(poi.z);
    g.fillStyle = '#a3241c';
    g.strokeStyle = '#fff3d6';
    g.lineWidth = 2.5 * u;
    g.beginPath();
    g.moveTo(x, y - 11 * u); g.lineTo(x + 9 * u, y); g.lineTo(x, y + 11 * u); g.lineTo(x - 9 * u, y); g.closePath();
    g.fill();
    g.stroke();
    label(x, y, poi.label, { bg: 'rgba(120, 28, 20, 0.88)', fg: '#fff3d6' });
  }
  // discovered places first (they matter most when space is tight); undiscovered ones show "?"
  for (const p of [...pins].sort((a, b) => Number(b.found) - Number(a.found))) {
    label(p.x, p.y, p.found ? p.l.name : '?', { bg: 'rgba(255, 248, 234, 0.92)', fg: '#4a2c16' });
  }
  for (const m of markers) questMark(g, toMap(m.x), toMap(m.z), m.kind, m.tracked, 1.5 * u);
  g.save();
  g.translate(toMap(pos.x), toMap(pos.z));
  playerArrow(g, Math.PI - playerYaw, 15 * u);
  g.restore();
}
