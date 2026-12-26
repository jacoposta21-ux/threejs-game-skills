import './styles.css';
import { Game } from './game/Game';
import { Ui } from './ui/Ui';
import { initSdk } from './core/sdk';
import { initLang } from './core/i18n';
import { setMute } from './core/audio';

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
  if (!canvas) throw new Error('Missing #game-canvas element.');
  await initSdk((m) => setMute({ portal: m }));
  initLang();
  const ui = new Ui(), game = new Game(canvas, ui);
  ui.bind(game); game.start();
}
void boot();
