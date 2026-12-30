import { BUILD_ORDER, BUILDING_SPECS } from '../config/buildings';
import { MAX_FLOOR, MIN_FLOOR } from '../config/constants';
import type {
  PendingPreview,
  ResourcePool,
  ScreenProjection,
  StressLevel,
  TideState,
  ToolType,
} from '../types/game';
import { ICONS } from './icons';

export interface HudCallbacks {
  onSelectFloor: (floor: number) => void;
  onSelectTool: (tool: ToolType) => void;
  onToggleStressView: () => void;
  onResetCamera: () => void;
  onConfirmPreview: () => void;
  onCancelPreview: () => void;
}

export interface OverloadBadgeItem {
  key: string;
  proj: ScreenProjection;
  remaining: number;
  stressPct: number;
}

export interface StressPillItem {
  key: string;
  proj: ScreenProjection;
  level: StressLevel;
  stressPct: number;
}

const WEATHER_LABELS = {
  storm: '暴雨',
  rain: '阵雨',
  mist: '海雾',
} as const;

export class HudController {
  private readonly resWood: HTMLElement;
  private readonly resScrap: HTMLElement;
  private readonly resFood: HTMLElement;
  private readonly resWater: HTMLElement;
  private readonly dayBadge: HTMLElement;
  private readonly tideFill: HTMLElement;
  private readonly tideLabel: HTMLElement;
  private readonly floodBanner: HTMLElement;
  private readonly floorButtons = new Map<number, HTMLButtonElement>();
  private readonly toolButtons = new Map<ToolType, HTMLButtonElement>();
  private readonly toolTitle: HTMLElement;
  private readonly toolCost: HTMLElement;
  private readonly toolTip: HTMLElement;
  private readonly stressToggleBtn: HTMLButtonElement;
  private readonly overlayLayer: HTMLElement;
  private readonly previewPopover: HTMLElement;
  private readonly previewLabel: HTMLElement;
  private readonly previewConfirmBtn: HTMLButtonElement;
  private readonly toastEl: HTMLElement;

  private readonly overloadPool = new Map<string, HTMLElement>();
  private readonly stressPool = new Map<string, HTMLElement>();
  private toastTimer = 0;

  constructor(root: HTMLElement, private readonly callbacks: HudCallbacks) {
    root.innerHTML = `
      <header class="hud-top" aria-label="生存状态栏">
        <div class="hud-top-row">
          <div class="res-strip" role="group" aria-label="资源数值">
            <span class="res-item res-wood" title="木材">${ICONS.wood}<strong data-res="wood">60</strong></span>
            <span class="res-item res-scrap" title="废铁">${ICONS.scrap}<strong data-res="scrap">45</strong></span>
            <span class="res-item res-food" title="食物">${ICONS.food}<strong data-res="food">30</strong></span>
            <span class="res-item res-water" title="淡水">${ICONS.water}<strong data-res="water">25</strong></span>
          </div>
          <div class="day-badge" id="day-badge" aria-live="polite">${ICONS.storm}<span>D1 暴雨</span></div>
        </div>
        <div class="tide-row">
          <span class="tide-title">${ICONS.tide}<span>潮位</span></span>
          <div class="tide-track" role="meter" aria-label="潮汐水位" aria-valuemin="0" aria-valuemax="100">
            <div class="tide-danger-zone" aria-hidden="true"></div>
            <div class="tide-fill" id="tide-fill"></div>
          </div>
          <span class="tide-label" id="tide-label">低潮 ↗</span>
        </div>
        <div class="flood-banner" id="flood-banner" role="alert" hidden>
          ${ICONS.warning}
          <span>涨潮警告：F1 边缘被淹，受影响建筑暂停产出</span>
        </div>
      </header>

      <aside class="floor-rail" aria-label="楼层选择 F1 到 F6">
        ${Array.from({ length: MAX_FLOOR - MIN_FLOOR + 1 }, (_, i) => MAX_FLOOR - i)
          .map(
            (f) => `
          <button
            type="button"
            class="floor-btn"
            data-floor="${f}"
            aria-label="切换到 F${f} 层"
            aria-pressed="false"
          >
            <span class="floor-code">F${f}</span>
            <span class="floor-alert-dot" aria-hidden="true"></span>
          </button>`
          )
          .join('')}
      </aside>

      <div class="overlay-layer" id="overlay-layer" aria-hidden="false">
        <div class="preview-popover" id="preview-popover" hidden>
          <div class="preview-label" id="preview-label">结构稳定</div>
          <div class="preview-actions">
            <button type="button" class="preview-btn confirm" id="preview-confirm" aria-label="确认放置">${ICONS.check}</button>
            <button type="button" class="preview-btn cancel" id="preview-cancel" aria-label="取消预览">${ICONS.cancel}</button>
          </div>
        </div>
      </div>

      <div class="hud-toast" id="hud-toast" role="status" aria-live="polite" hidden></div>

      <footer class="hud-bottom" aria-label="建造与工具栏">
        <div class="utility-strip">
          <div class="tool-meta">
            <div class="tool-meta-top">
              <strong id="tool-title">木质平台</strong>
              <span id="tool-cost" class="tool-cost"></span>
            </div>
            <p id="tool-tip" class="tool-tip">扩展落脚面，悬挑1格警戒/2格过载</p>
          </div>
          <div class="utility-actions">
            <button type="button" class="util-btn" id="btn-stress" aria-pressed="false" aria-label="受力热力图">
              ${ICONS.stress}<span>受力图</span>
            </button>
            <button type="button" class="util-btn" id="btn-reset" aria-label="复位视角">
              ${ICONS.reset}<span>复位</span>
            </button>
          </div>
        </div>
        <nav class="build-dock" aria-label="建筑模块">
          ${BUILD_ORDER.map((type) => {
            const spec = BUILDING_SPECS[type];
            return `
              <button
                type="button"
                class="tool-btn"
                data-tool="${type}"
                aria-label="${spec.label}"
                aria-pressed="false"
                style="--tool-accent: ${spec.accentColor}"
              >
                <span class="tool-icon">${ICONS[type]}</span>
                <span class="tool-name">${spec.shortLabel}</span>
              </button>`;
          }).join('')}
          <button
            type="button"
            class="tool-btn tool-demolish"
            data-tool="demolish"
            aria-label="拆除建筑"
            aria-pressed="false"
            style="--tool-accent: #ff5b69"
          >
            <span class="tool-icon">${ICONS.demolish}</span>
            <span class="tool-name">拆除</span>
          </button>
        </nav>
      </footer>
    `;

    this.resWood = root.querySelector('[data-res="wood"]')!;
    this.resScrap = root.querySelector('[data-res="scrap"]')!;
    this.resFood = root.querySelector('[data-res="food"]')!;
    this.resWater = root.querySelector('[data-res="water"]')!;
    this.dayBadge = root.querySelector('#day-badge')!;
    this.tideFill = root.querySelector('#tide-fill')!;
    this.tideLabel = root.querySelector('#tide-label')!;
    this.floodBanner = root.querySelector('#flood-banner')!;
    this.toolTitle = root.querySelector('#tool-title')!;
    this.toolCost = root.querySelector('#tool-cost')!;
    this.toolTip = root.querySelector('#tool-tip')!;
    this.stressToggleBtn = root.querySelector('#btn-stress')!;
    this.overlayLayer = root.querySelector('#overlay-layer')!;
    this.previewPopover = root.querySelector('#preview-popover')!;
    this.previewLabel = root.querySelector('#preview-label')!;
    this.previewConfirmBtn = root.querySelector('#preview-confirm')!;
    this.toastEl = root.querySelector('#hud-toast')!;

    root.querySelectorAll<HTMLButtonElement>('.floor-btn').forEach((btn) => {
      const f = Number(btn.dataset.floor);
      this.floorButtons.set(f, btn);
      btn.addEventListener('click', () => this.callbacks.onSelectFloor(f));
    });

    root.querySelectorAll<HTMLButtonElement>('.tool-btn').forEach((btn) => {
      const tool = btn.dataset.tool as ToolType;
      this.toolButtons.set(tool, btn);
      btn.addEventListener('click', () => this.callbacks.onSelectTool(tool));
    });

    this.stressToggleBtn.addEventListener('click', () => this.callbacks.onToggleStressView());
    root.querySelector('#btn-reset')!.addEventListener('click', () => this.callbacks.onResetCamera());
    this.previewConfirmBtn.addEventListener('click', () => this.callbacks.onConfirmPreview());
    root.querySelector('#preview-cancel')!.addEventListener('click', () => this.callbacks.onCancelPreview());
  }

  public updateResources(res: ResourcePool): void {
    this.resWood.textContent = String(res.wood);
    this.resScrap.textContent = String(res.scrap);
    this.resFood.textContent = String(res.food);
    this.resWater.textContent = String(res.water);
  }

  public updateTide(tide: TideState): void {
    const icon = ICONS[tide.weather];
    this.dayBadge.innerHTML = `${icon}<span>D${tide.day} ${WEATHER_LABELS[tide.weather]}</span>`;

    const pct = Math.round(tide.normalized * 100);
    this.tideFill.style.width = `${pct}%`;
    this.tideFill.classList.toggle('danger', tide.isFloodingF1);

    const arrow = tide.trend === 'rising' ? '↗' : '↘';
    const state = tide.isFloodingF1 ? '高潮' : tide.normalized > 0.45 ? '涨潮' : '低潮';
    this.tideLabel.textContent = `${state} ${arrow}`;
    this.tideLabel.classList.toggle('danger', tide.isFloodingF1);

    this.floodBanner.hidden = !tide.isFloodingF1;
  }

  public updateFloorSelection(activeFloor: number, overloadedFloors: Set<number>): void {
    for (const [f, btn] of this.floorButtons.entries()) {
      const active = f === activeFloor;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('has-alert', overloadedFloors.has(f));
    }
  }

  public updateToolSelection(tool: ToolType): void {
    for (const [t, btn] of this.toolButtons.entries()) {
      const active = t === tool;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    if (tool === 'demolish') {
      this.toolTitle.textContent = '拆除模式';
      this.toolCost.textContent = '返还50%材料';
      this.toolTip.textContent = '点击建筑选中，再次点击或按✓确认拆除';
      return;
    }

    const spec = BUILDING_SPECS[tool];
    this.toolTitle.textContent = spec.label;
    const costParts: string[] = [];
    if (spec.cost.wood) costParts.push(`木${spec.cost.wood}`);
    if (spec.cost.scrap) costParts.push(`铁${spec.cost.scrap}`);
    if (spec.cost.food) costParts.push(`粮${spec.cost.food}`);
    if (spec.cost.water) costParts.push(`水${spec.cost.water}`);
    this.toolCost.textContent = costParts.join(' · ');
    this.toolTip.textContent = spec.tip;
  }

  public updateStressToggle(on: boolean): void {
    this.stressToggleBtn.classList.toggle('active', on);
    this.stressToggleBtn.setAttribute('aria-pressed', String(on));
  }

  public showToast(message: string, tone: 'info' | 'warn' | 'good' = 'info'): void {
    this.toastEl.textContent = message;
    this.toastEl.className = `hud-toast tone-${tone}`;
    this.toastEl.hidden = false;
    this.toastTimer = 2.6;
  }

  public tickToast(dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.hidden = true;
      }
    }
  }

  public updatePreviewPopover(
    preview: PendingPreview | null,
    proj: ScreenProjection | null
  ): void {
    if (!preview || !proj || !proj.visible) {
      this.previewPopover.hidden = true;
      return;
    }

    this.previewPopover.hidden = false;
    const clampedX = Math.max(92, Math.min(window.innerWidth - 118, proj.x));
    const clampedY = Math.max(122, Math.min(window.innerHeight - 196, proj.y - 34));
    this.previewPopover.style.transform = `translate(${clampedX}px, ${clampedY}px) translate(-50%, -100%)`;

    if (preview.tool === 'demolish') {
      this.previewLabel.textContent = '确认拆除？（上方悬空将坍塌）';
      this.previewLabel.className = 'preview-label tone-red';
      this.previewConfirmBtn.disabled = false;
      return;
    }

    const ev = preview.evaluation;
    if (!ev) {
      this.previewPopover.hidden = true;
      return;
    }
    this.previewLabel.textContent = ev.reason;
    this.previewLabel.className = `preview-label tone-${ev.previewTone}`;
    this.previewConfirmBtn.disabled = !ev.canPlace || ev.affordable === false;
  }

  public updateFloatingBadges(
    overloads: OverloadBadgeItem[],
    stressPills: StressPillItem[],
    stressViewOn: boolean
  ): void {
    // Overload badges (always shown when overloaded)
    const activeOverloadKeys = new Set<string>();
    for (const item of overloads) {
      if (!item.proj.visible) continue;
      activeOverloadKeys.add(item.key);
      let el = this.overloadPool.get(item.key);
      if (!el) {
        el = document.createElement('div');
        el.className = 'overload-badge';
        this.overlayLayer.appendChild(el);
        this.overloadPool.set(item.key, el);
      }
      const x = Math.max(92, Math.min(window.innerWidth - 146, item.proj.x));
      const y = Math.max(114, Math.min(window.innerHeight - 178, item.proj.y - 26));
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      el.textContent = `结构过载：需加斜撑 · ${Math.max(0, item.remaining).toFixed(1)}s`;
    }
    for (const [key, el] of this.overloadPool.entries()) {
      if (!activeOverloadKeys.has(key)) {
        el.remove();
        this.overloadPool.delete(key);
      }
    }

    // Stress % pills (shown only when Stress View is ON)
    const activeStressKeys = new Set<string>();
    if (stressViewOn) {
      for (const item of stressPills) {
        if (!item.proj.visible || item.level === 'overload') continue;
        activeStressKeys.add(item.key);
        let el = this.stressPool.get(item.key);
        if (!el) {
          el = document.createElement('div');
          this.overlayLayer.appendChild(el);
          this.stressPool.set(item.key, el);
        }
        el.className = `stress-pill level-${item.level}`;
        const x = Math.max(36, Math.min(window.innerWidth - 96, item.proj.x));
        const y = Math.max(108, Math.min(window.innerHeight - 168, item.proj.y - 8));
        el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
        el.textContent = `${item.stressPct}%`;
      }
    }
    for (const [key, el] of this.stressPool.entries()) {
      if (!activeStressKeys.has(key)) {
        el.remove();
        this.stressPool.delete(key);
      }
    }
  }
}
