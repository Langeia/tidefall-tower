let bannerEl: HTMLElement | null = null;
let installed = false;

export function showErrorBanner(message: string, detail?: string): void {
  if (typeof document === 'undefined') return;

  if (!bannerEl) {
    bannerEl = document.createElement('div');
    bannerEl.id = 'runtime-error-banner';
    bannerEl.className = 'runtime-error-banner';
    bannerEl.setAttribute('role', 'alert');
    bannerEl.setAttribute('aria-live', 'assertive');

    const textWrap = document.createElement('div');
    textWrap.className = 'runtime-error-text';

    const titleEl = document.createElement('strong');
    titleEl.className = 'runtime-error-title';
    textWrap.appendChild(titleEl);

    const detailEl = document.createElement('span');
    detailEl.className = 'runtime-error-detail';
    textWrap.appendChild(detailEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'runtime-error-close';
    closeBtn.setAttribute('aria-label', '关闭错误提示');
    closeBtn.textContent = '✕';
    closeBtn.addEventListener('click', () => hideErrorBanner());

    bannerEl.appendChild(textWrap);
    bannerEl.appendChild(closeBtn);
    document.body.appendChild(bannerEl);
  }

  const titleEl = bannerEl.querySelector('.runtime-error-title');
  const detailEl = bannerEl.querySelector('.runtime-error-detail');
  if (titleEl) titleEl.textContent = message;
  if (detailEl) {
    if (detail) {
      detailEl.textContent = detail.slice(0, 220);
      (detailEl as HTMLElement).hidden = false;
    } else {
      detailEl.textContent = '';
      (detailEl as HTMLElement).hidden = true;
    }
  }
  bannerEl.hidden = false;
}

export function hideErrorBanner(): void {
  if (bannerEl) {
    bannerEl.hidden = true;
  }
}

export function installGlobalErrorHandlers(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('error', (event) => {
    const detail = event.error instanceof Error ? event.error.message : event.message;
    showErrorBanner('运行遇到异常，已尝试保持界面可用', detail || '未知运行时错误');
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const detail =
      reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : 'Promise 异常';
    showErrorBanner('异步任务异常', detail);
  });
}
