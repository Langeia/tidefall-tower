import './styles/main.css';
import { GameController, type TidefallDebugHandle } from './game/GameController';

declare global {
  interface Window {
    __TIDEFALL__?: TidefallDebugHandle;
  }
}

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
const hudRoot = document.getElementById('hud-root') as HTMLElement | null;

if (!canvas || !hudRoot) {
  throw new Error('Failed to initialize Tidefall Tower DOM containers.');
}

const controller = new GameController(canvas, hudRoot);
window.__TIDEFALL__ = controller.getDebugHandle();

window.addEventListener('beforeunload', () => {
  controller.dispose();
});
