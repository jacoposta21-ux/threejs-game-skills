/**
 * Development/test-only hooks (window.__THREE_GAME_TEST_HOOKS__) for the canvas
 * inspector and Playwright. Loaded with a dynamic import only in dev builds, so
 * the CrazyGames build contains no way to edit progress from the console.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { ARTWORKS, artworkById, recipeUnits } from '../art/ArtworkDB';
import { UNIT } from '../core/Liquid';
import { DISPENSER_UNITS } from '../art/ArtworkTypes';
import { RestoreScreen } from '../ui/RestoreScreen';
import { Modal } from '../ui/Modal';

export function installTestHooks(app: any): void {
    const w = window as unknown as Record<string, unknown>;
    const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));
    /** Pour the recorded recipe (or a fraction of it) straight into the jar. */
    const pourRecipe = (fraction = 1) => {
      if (!app.art || app.group === null) return;
      const units = recipeUnits(app.art.groups[app.group].recipe);
      const pigs = app.pigmentsForMode();
      const jar = app.ctrl.state.tubes.length - 1;
      units.forEach((u, pg) => {
        const n = Math.round(u * fraction);
        for (let k = 0; k < n; k++) {
          const idx = pigs.indexOf(pg);
          if (idx < 0) continue;
          app.ctrl.state.pour(idx, jar);
          app.ctrl.state.tubes[idx].comp = app.ctrl.state.tubes[idx].comp.map((_v: number, i: number) => (i === pg ? DISPENSER_UNITS * UNIT : 0));
        }
      });
      app.ctrl.syncVisuals();
      app.onMixChanged();
    };
    w.__THREE_GAME_TEST_HOOKS__ = {
      seed: (_n: number) => true,
      setPausedForScreenshot: (p: boolean) => {
        app.scene.paused = p;
        app.restore.renderer.paused = p;
        if (!p) app.restore.renderer.invalidate();
        return true;
      },
      setState: async (name: string) => {
        app.scene.paused = false;
        app.restore.renderer.paused = false;
        // Named captures show the game itself, not the tail of the loading fade.
        document.getElementById('loading')?.remove();
        document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open'));
        Modal.openCount = 0;
        const open = async (id: string, mode: 'restore' | 'studio' = 'restore') => {
          await app.openArtwork(artworkById(id)!, mode);
          await settle(200);
        };
        const restoreSome = (id: string, n: number) => {
          const a = artworkById(id)!;
          const p = app.progressFor(a);
          for (let g = 0; g < n && g < a.groups.length; g++) p.groups[g] = 97 + (g % 3);
        };
        if (name === 'menu') app.go('menu');
        else if (name === 'museum') {
          for (const a of ARTWORKS.slice(0, 3)) restoreSome(a.id, 99);
          restoreSome(ARTWORKS[3].id, 2);
          app.go('museum');
        } else if (name === 'tutorial') {
          delete app.save.data.restoration[ARTWORKS[0].id];
          app.save.data.stats.tutorialSeen = false;
          await open(ARTWORKS[0].id);
        } else if (name === 'active-play' || name === 'restore') {
          const a = artworkById('starry-night')!;
          delete app.save.data.restoration[a.id];
          restoreSome(a.id, 3);
          app.progressFor(a).current = 3;
          await open(a.id);
          pourRecipe(0.6);
          await settle(200);
        } else if (name === 'portrait-work') {
          const a = artworkById('pearl-earring')!;
          delete app.save.data.restoration[a.id];
          restoreSome(a.id, 4);
          app.progressFor(a).current = 5;
          await open(a.id);
          pourRecipe(1);
          await settle(200);
        } else if (name === 'restoring') {
          const a = artworkById('the-kiss')!;
          delete app.save.data.restoration[a.id];
          restoreSome(a.id, 2);
          app.progressFor(a).current = 3;
          await open(a.id);
          pourRecipe(1);
          void app.restoreGroup();
          await settle(900);
        } else if (name === 'finale') {
          const a = artworkById('great-wave')!;
          delete app.save.data.restoration[a.id];
          restoreSome(a.id, a.groups.length - 1);
          app.progressFor(a).current = a.groups.length - 1;
          await open(a.id);
          pourRecipe(1);
          await app.restoreGroup();
          // Wait for the closing card (after the before/after sweep).
          for (let t = 0; t < 80 && !document.querySelector('.finale-card.on'); t++) await settle(100);
          await settle(400);
        } else if (name === 'studio') {
          for (const a of ARTWORKS.slice(0, 3)) restoreSome(a.id, 99);
          app.go('studio');
        } else if (name === 'studio-work') {
          restoreSome('starry-night', 99);
          await open('starry-night', 'studio');
          for (const [g, hex] of [[2, '#C8553D'], [4, '#E9C46A']] as const) {
            app.tints[g] = hex;
            app.restore.renderer.setTint(g, hexToRgb3(hex));
          }
          app.refreshWorkspace();
          await settle(200);
        } else if (name === 'paint' || name === 'paint-mobile') {
          localStorage.removeItem('perfect-hue.paint-slice');
          await app.openPaint(artworkById('starry-night')!);
          await settle(400);
        } else throw new Error(`Unknown state ${name}`);
        await settle();
        return { state: name };
      },
      /** New paint studio: tool positions, palette totals, coverage, completion. */
      paint: () => app.paint.debug(),
      paintPoint: (u: number, v: number) => app.paint.paintingPoint(u, v),
      regionPoint: (g: number) => app.paint.regionPoint(g),
      /** Difference between the painting on screen and the untouched original. */
      artDiff: () => app.restore.renderer.diffFromOriginal(),
      /** Read-only snapshot for e2e tests. */
      snapshot: () => ({
        screen: app.screen,
        art: app.art?.id ?? null,
        mode: app.mode,
        group: app.group,
        busy: app.ctrl.busy,
        selected: app.ctrl.selected,
        finale: app.restore.inFinale,
        tubes: app.screen === 'restore' ? app.ctrl.state.tubes.map((t: any, i: number) => ({ comp: t.comp.slice(), capacity: t.capacity, rect: app.scene.tubeScreenRect(i) })) : [],
        pigments: app.pigmentsForMode(),
        recipe: app.art && app.group !== null ? recipeUnits(app.art.groups[app.group].recipe) : null,
        progress: app.art ? app.save.data.restoration[app.art.id] ?? null : null,
        match: app.screen === 'restore' && app.art ? RestoreScreen.jarMatch(app.ctrl, app.mode === 'restore' ? app.art : null, app.group).accuracy : 0,
        pass: app.art?.pass ?? 0,
      }),
      app,
      db: { ARTWORKS, artworkById, recipeUnits },
    };
  }

function hexToRgb3(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
}
