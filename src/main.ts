import './styles/main.css';
import { GameController, type TidefallDebugHandle } from './game/GameController';
import { installGlobalErrorHandlers, showErrorBanner } from './ui/ErrorBanner';

declare global {
  interface Window {
    __TIDEFALL__?: TidefallDebugHandle;
  }
}

installGlobalErrorHandlers();

try {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const hudRoot = document.getElementById('hud-root') as HTMLElement | null;

  if (!canvas || !hudRoot) {
    throw new Error('缺少必需的 DOM 容器 (#game-canvas 或 #hud-root)');
  }

  const controller = new GameController(canvas, hudRoot);
  window.__TIDEFALL__ = controller.getDebugHandle();

  window.addEventListener('beforeunload', () => {
    controller.dispose();
  });
} catch (err) {
  const detail = err instanceof Error ? err.message : String(err);
  console.error('Tidefall Tower startup error:', err);
  showErrorBanner('游戏启动失败，请刷新或检查 WebGL 支持', detail);
}
