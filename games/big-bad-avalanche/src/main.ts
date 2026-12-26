import '@fontsource/titan-one/latin.css';
import '@fontsource-variable/baloo-2/wght.css';
import './ui/style.css';
import { Game } from './game';
import { Platform } from './platform/crazygames';

async function boot(): Promise<void> {
  const platform = new Platform();
  const fonts = Promise.race([Promise.all([document.fonts.load('40px "Titan One"'), document.fonts.load('700 20px "Baloo 2 Variable"')]), new Promise((r) => { setTimeout(r, 2500); })]);
  await Promise.all([platform.init(), fonts]);
  const game = new Game(document.getElementById('game-canvas') as HTMLCanvasElement, document.getElementById('ui')!, platform);
  game.start();
  const b = document.getElementById('boot');
  if (b) { b.style.opacity = '0'; setTimeout(() => b.remove(), 400); }
}
void boot().catch((e: unknown) => {
  console.error(e);
  const b = document.getElementById('boot');
  if (b) b.innerHTML = '<span>This game needs WebGL. Try another browser or update your graphics driver.</span>';
});
