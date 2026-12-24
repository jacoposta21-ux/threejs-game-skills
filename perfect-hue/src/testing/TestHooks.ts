/**
 * Development/test-only hooks (window.__THREE_GAME_TEST_HOOKS__) for the canvas
 * inspector and Playwright. Loaded with a dynamic import only in dev builds, so
 * the CrazyGames build contains no way to edit progress from the console.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ARTWORKS, artworkById, recipeUnits } from '../art/ArtworkDB';
import { recordCanvas, restoredPercent, artStatus } from '../art/Progression';
import { mixPigments } from '../colors/PigmentMixer';
import { rgbToHex } from '../colors/ColorMath';
import { Modal } from '../ui/Modal';

export function installTestHooks(app: any): void {
  const w = window as unknown as Record<string, unknown>;
  const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));
  /** Colours for the first n regions of a work: the originals, or a reinterpretation. */
  const tintsFor = (id: string, n: number, free = false) => {
    const a = artworkById(id)!;
    const wild = ['#C8553D', '#2A6F77', '#E9C46A', '#6B4E8C', '#A9C27A', '#D98BA0'];
    return Object.fromEntries(a.groups.slice(0, n).map((g, i) => [String(i), free ? wild[i % wild.length] : g.target]));
  };
  const put = (id: string, n: number, free = false) => recordCanvas(artworkById(id)!, app.progressFor(artworkById(id)), tintsFor(id, n, free));


  w.__THREE_GAME_TEST_HOOKS__ = {
    seed: (_n: number) => true,
    setPausedForScreenshot: () => true,
    setState: async (name: string) => {
      // Named captures show the game itself, not the tail of the loading fade.
      document.getElementById('loading')?.remove();
      document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open'));
      Modal.openCount = 0;
      const table = async (id: string, tutorial = false) => {
        delete app.save.data.restoration[id].version;
        app.save.data.stats.tutorialSeen = !tutorial;
        await app.openArtwork(artworkById(id));
        app.paint.adaptive = false;
        await settle(300);
      };
      /** Paint laid and half mixed with the knife, as in the middle of play. */
      const mixing = () => {
        const s = app.paint.scene, sim = s.sim, K = s.pigments;
        const at = (p: number) => Math.max(0, K.indexOf(p));
        const blob = (p: number, x: number, y: number, u: number) => { for (let k = 0; k < 40; k++) sim.deposit(at(p), x + Math.cos(k / 3) * k * 0.13, y + Math.sin(k / 3) * k * 0.12, u / 40, 3.1); };
        blob(4, 70, 84, 2.6); blob(0, 104, 88, 3); blob(2, 140, 80, 2.4); blob(3, 160, 56, 1.8);
        blob(4, 88, 46, 1.6); blob(0, 110, 44, 2);
        sim.bladeDown(80, 46);
        for (let k = 0; k < 120; k++) sim.bladeMove(99 + Math.cos(k / 7) * 19, 45 + Math.sin(k / 7) * 9);
        sim.bladeUp();
        s.invalidate();
        app.paint.look(99, 40);
      };
      if (name === 'menu') app.go('menu');
      else if (name === 'returning') {
        // Second day: one painting finished yesterday, today's still to do.
        put(ARTWORKS[0].id, 99, true);
        app.save.data.days = ['2026-01-01'];
        app.go('menu');
      } else if (name === 'museum') {
        ARTWORKS.slice(0, 3).forEach((a, i) => put(a.id, 99, i === 1));
        put(ARTWORKS[3].id, 2);
        app.go('museum');
      } else if (name === 'versions') {
        for (const [i, a] of ARTWORKS.slice(0, 4).entries()) {
          put(a.id, 99, i % 2 === 0);
          app.saveVersion(a, app.save.data.restoration[a.id].tints, true);
        }
        app.go('versions');
      } else if (name === 'tutorial') {
        delete app.save.data.restoration[ARTWORKS[0].id];
        app.progressFor(ARTWORKS[0]);
        await table(ARTWORKS[0].id, true);
      } else if (name === 'active-play' || name === 'paint' || name === 'portrait-work' || name === 'painting') {
        const id = name === 'portrait-work' ? 'pearl-earring' : 'starry-night';
        delete app.save.data.restoration[id];
        app.progressFor(artworkById(id));
        if (name !== 'paint') put(id, 3, name === 'painting');
        await table(id);
        app.paint.stash = null;
        app.paint.scene.sim.clear();
        if (name !== 'paint') mixing();
        if (name === 'painting') {
          app.paint.select('brush');
          app.paint.dip(99, 40, true);
          app.paint.scene.setFocus('paint');
          app.paint.syncButtons();
          const p = app.paint.regionPoint(3);
          app.paint.layer.beginStroke(p.u - 0.12, p.v, app.paint.brush.rgb, true, 0.03);
          for (let k = 0; k <= 24; k++) app.paint.layer.strokeTo(p.u - 0.12 + k * 0.01, p.v + Math.sin(k / 3) * 0.03, 0.03, 1);
          app.paint.layer.endStroke();
          app.paint.scene.setHand('brush', app.paint.scene.paintingToWorld(p.u + 0.12, p.v));
        }
        await settle(700);
      } else if (name === 'finale') {
        put('great-wave', 99, true);
        await table('great-wave');
        app.paint.showFinale();
        await settle(400);
      } else throw new Error(`Unknown state ${name}`);
      await settle();
      return { state: name };
    },
    /** Tool positions, palette totals, coverage, completion. */
    paint: () => app.paint?.debug() ?? { ready: false },
    paintPoint: (u: number, v: number) => app.paint.paintingPoint(u, v),
    regionPoint: (g: number) => app.paint.regionPoint(g),
    recipeHex: (a: string, g: number) => rgbToHex(mixPigments(recipeUnits(artworkById(a)!.groups[g].recipe)).rgb),
    /** Read-only snapshot for e2e tests. */
    snapshot: () => ({
      screen: app.screen,
      art: app.art?.id ?? null,
      progress: app.art ? app.save.data.restoration[app.art.id] ?? null : null,
      percent: app.art ? restoredPercent(app.art, app.save.data.restoration[app.art.id]) : 0,
      status: app.art ? artStatus(app.art, ARTWORKS, app.save.data.restoration) : null,
      creations: app.save.data.creations.length,
    }),
    put,
    app,
    db: { ARTWORKS, artworkById, recipeUnits },
  };
}
