import './styles/main.css';
import { App } from './App';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
if (!canvas) throw new Error('Missing #game-canvas');

const bar = document.querySelector<HTMLSpanElement>('#load-bar');
const setProgress = (p: number) => bar && (bar.style.width = `${Math.round(p * 100)}%`);

async function boot(): Promise<void> {
  setProgress(0.2);
  const app = new App(canvas!);
  setProgress(0.6);
  app.cg.loadingStart();
  // Platform init runs in the background; the game is fully playable without it.
  const platform = app.initPlatform().finally(() => app.cg.loadingStop());
  app.installTestHooks();
  setProgress(1);
  await new Promise((r) => setTimeout(r, 250));
  document.getElementById('loading')?.classList.add('done');
  setTimeout(() => document.getElementById('loading')?.remove(), 700);
  await platform;
}

boot().catch((e) => {
  console.error(e);
  const l = document.getElementById('loading');
  if (l) l.innerHTML = '<p style="color:#fff;font-weight:800;text-align:center;padding:24px">Perfect Hue could not start.<br>Please reload the page.</p>';
});
