import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PaintAtlas, RESTORED_THRESHOLD } from '../../src/paint/PaintAtlas';
import { PaintBuilder } from '../../src/world/Builder';
import { box } from '../../src/world/shapes';
import { createSurfaceMaterial } from '../../src/paint/PaintMaterial';
import { rleDecode, rleEncode } from '../../src/save/Save';
import { TOOLS, UPGRADES, ECONOMY } from '../../src/config/economy';
import { migrate, newState } from '../../src/game/State';

function wallWorld() {
  const atlas = new PaintAtlas();
  const b = new PaintBuilder(atlas);
  const obj = b.object('Test house', 'house', 'village', new THREE.Vector3(0, 2, 0));
  const walls = b.surface(obj, 'walls', { density: 8 });
  const roof = b.surface(obj, 'roof', { density: 8 });
  b.add(walls, box(4, 4, 4), null, '#ff0000', { collide: true });
  b.add(roof, box(5, 0.5, 5), new THREE.Matrix4().makeTranslation(0, 4, 0), '#0000ff');
  const mats = Object.fromEntries(['village', 'farm', 'forest', 'harbor', 'city', 'industry', 'mountain'].map((d) => [d, createSurfaceMaterial({ value: 0 })])) as never;
  const out = b.finalize(mats, createSurfaceMaterial({ value: 0 }));
  return { atlas, walls, roof, out };
}

describe('paint atlas & unwrapping', () => {
  it('unwraps a box into planar charts with exact texel totals', () => {
    const { walls } = wallWorld();
    // 4 side faces + top (no bottom); each 4x4 m at 8 px/m ≈ 32x32 texels (+ conservative edge)
    expect(walls.charts.length).toBe(5);
    const area = walls.totalTexels * walls.texelArea;
    expect(area).toBeGreaterThan(80 * 0.95);
    expect(area).toBeLessThan(80 * 1.25);
  });

  it('paints locally: a small stamp restores only a small fraction of a wall', () => {
    const { atlas, walls } = wallWorld();
    const r = atlas.stamp(walls, 0, 2, 2, 0.5, 255, new THREE.Vector3(0, 0, -1));
    expect(r.newTexels).toBeGreaterThan(0);
    const frac = walls.paintedTexels / walls.totalTexels;
    expect(frac).toBeGreaterThan(0);
    expect(frac).toBeLessThan(0.02);
  });

  it('never rewards the same texel twice', () => {
    const { atlas, walls } = wallWorld();
    atlas.stamp(walls, 0, 2, 2, 0.6, 255, null);
    const first = walls.paintedTexels;
    atlas.stamp(walls, 0, 2, 2, 0.3, 255, null); // fully inside the already-restored core
    expect(first).toBeGreaterThan(0);
    expect(walls.paintedTexels).toBe(first);
  });

  it('respects orientation: painting from behind a face does nothing to it', () => {
    const { atlas, walls } = wallWorld();
    // point on the +z face, paint direction +z (looking away from the face's front)
    const r = atlas.stamp(walls, 0, 2, 2, 0.4, 255, new THREE.Vector3(0, 0, 1));
    expect(r.newTexels).toBe(0);
  });

  it('wraps around corners (world-space sphere covers two faces)', () => {
    const { atlas, walls } = wallWorld();
    atlas.stamp(walls, 2, 2, 2, 0.8, 255, null);
    let touched = 0;
    for (const c of walls.charts) {
      let n = 0;
      for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) if (atlas.data[(c.y + y) * 4096 + c.x + x] >= RESTORED_THRESHOLD) n++;
      if (n > 0) touched++;
    }
    expect(touched).toBeGreaterThanOrEqual(2);
  });

  it('does not leak paint into other surfaces', () => {
    const { atlas, walls, roof } = wallWorld();
    atlas.stamp(walls, 0, 2, 2, 1.0, 255, null);
    expect(roof.paintedTexels).toBe(0);
  });

  it('fillSurface completes a surface and recount agrees', () => {
    const { atlas, walls } = wallWorld();
    atlas.fillSurface(walls);
    expect(walls.paintedTexels).toBe(walls.totalTexels);
    const before = walls.paintedTexels;
    atlas.recount();
    expect(walls.paintedTexels).toBe(before);
  });

  it('builds BVH meshes that map triangles back to surfaces', () => {
    const { out, walls, roof } = wallWorld();
    const ids = new Set(out.meshes.flatMap((m) => Array.from(m.triSurface)));
    expect(ids.has(walls.id)).toBe(true);
    expect(ids.has(roof.id)).toBe(true);
    expect(out.colliders.length).toBeGreaterThan(0);
  });
});

describe('save codec', () => {
  it('round-trips run-length encoded masks', () => {
    const data = new Uint8Array(200000);
    data.fill(255, 1000, 90000);
    for (let i = 120000; i < 121000; i++) data[i] = i % 256;
    const enc = rleEncode(data);
    expect(enc.length).toBeLessThan(data.length / 20);
    expect(rleDecode(enc, data.length)).toEqual(data);
  });

  it('migrates partial / old saves to the current shape', () => {
    const s = migrate({ coins: 42, tools: ['brush', 'roller', 'bogus' as never] } as never);
    expect(s.coins).toBe(42);
    expect(s.tools).toEqual(['brush', 'roller']);
    expect(s.upgrades.capacity).toBe(0);
    expect(s.settings.fov).toBeGreaterThan(0);
  });
});

describe('economy config', () => {
  it('tools are priced in strictly increasing order and paced by island %', () => {
    for (let i = 1; i < TOOLS.length; i++) {
      expect(TOOLS[i].price).toBeGreaterThan(TOOLS[i - 1].price);
      expect(TOOLS[i].requiresIsland).toBeGreaterThanOrEqual(TOOLS[i - 1].requiresIsland);
    }
  });
  it('every upgrade has one price per level step and increasing prices', () => {
    for (const u of UPGRADES) {
      expect(u.prices.length).toBe(u.levels.length - 1);
      for (let i = 1; i < u.prices.length; i++) expect(u.prices[i]).toBeGreaterThan(u.prices[i - 1]);
    }
  });
  it('first upgrade is affordable quickly', () => {
    const cheapest = Math.min(...UPGRADES.map((u) => u.prices[0]));
    expect(cheapest).toBeLessThanOrEqual(100);
    expect(ECONOMY.coinsPerM2).toBeGreaterThan(0);
    expect(newState().paint).toBe(UPGRADES[0].levels[0]);
  });
});
