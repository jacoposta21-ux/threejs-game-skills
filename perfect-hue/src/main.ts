import '@fontsource-variable/fraunces/wght.css';
import '@fontsource-variable/fraunces/wght-italic.css';
import '@fontsource-variable/nunito/wght.css';
import './styles/main.css';
import { createAtelier } from './ui/Atelier';
import { installKit } from './ui/kit';
import { App } from './App';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
if (!canvas) throw new Error('Missing #game-canvas');
installKit();
canvas.before(createAtelier());

const bar = document.querySelector<HTMLSpanElement>('#load-bar');
const setProgress = (p: number) => bar && (bar.style.width = `${Math.round(p * 100)}%`);

async function boot(): Promise<void> {
  setProgress(0.2);
  const app = new App(canvas!);
  setProgress(0.5);
  // Recorded now, delivered to CrazyGames as soon as its SDK is initialised.
  app.cg.loadingStart();
  // The SDK (when on CrazyGames) and the authoritative save must be ready before
  // the player can touch anything. Off CrazyGames this resolves immediately.
  // A first visit also opens the first painting here: the bar keeps moving meanwhile.
  if (bar) bar.style.transition = 'width 5s cubic-bezier(0.1, 0.7, 0.3, 1)';
  setProgress(0.92);
  await app.initPlatform();
  if (bar) bar.style.transition = '';
  setProgress(1);
  if (import.meta.env.DEV || __TEST_HOOKS__) await import('./testing/TestHooks').then((m) => m.installTestHooks(app));
  await new Promise((r) => setTimeout(r, 200));
  app.cg.loadingStop();
  app.ready();
  document.getElementById('loading')?.classList.add('done');
  setTimeout(() => document.getElementById('loading')?.remove(), 700);
}

boot().catch((e) => {
  console.error(e);
  const l = document.getElementById('loading');
  if (l) l.innerHTML = '<p style="color:#fff;font-weight:800;text-align:center;padding:24px">Perfect Hue could not start.<br>Please reload the page.</p>';
});
