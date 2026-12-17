import './styles.css';
import { Game } from './game/Game';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
const ui = document.querySelector<HTMLElement>('#ui');

if (!canvas || !ui) {
  throw new Error('Missing #game-canvas or #ui element.');
}

const game = new Game(canvas, ui);
void game.boot();

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    game.dispose();
  });
}
