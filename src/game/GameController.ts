import * as THREE from 'three';
import {
  BUILDING_SPECS,
  canAfford,
  getRefundCost,
  spendResources,
} from '../config/buildings';
import {
  FLOOR_HEIGHT,
  gridToWorld,
  OVERLOAD_COLLAPSE_SECONDS,
} from '../config/constants';
import { EconomyAndTide } from '../core/EconomyAndTide';
import { coordKey, GridWorld, inBounds } from '../core/GridWorld';
import { sameCoord, StructuralEngine } from '../core/StructuralEngine';
import { InputController } from '../interaction/InputController';
import {
  applyStressVisual,
  createBuiltCellVisual,
  createHoloPreviewGroup,
  type BuiltCellVisual,
} from '../scene/BuildingMeshes';
import { CollapseSystem } from '../scene/CollapseSystem';
import { FloorGridOverlay } from '../scene/FloorGridOverlay';
import { OceanSystem } from '../scene/OceanSystem';
import { RuinFoundation } from '../scene/RuinFoundation';
import { SceneManager, type RenderMode } from '../scene/SceneManager';
import { WeatherSystem } from '../scene/WeatherSystem';
import type {
  BuildableType,
  GridCoord,
  PendingPreview,
  ScreenProjection,
  StructuralNodeResult,
  TideState,
  ToolType,
} from '../types/game';
import { hideErrorBanner, showErrorBanner } from '../ui/ErrorBanner';
import { HudController, type OverloadBadgeItem, type StressPillItem } from '../ui/HudController';

export interface TidefallDebugHandle {
  getState: () => {
    activeFloor: number;
    selectedTool: ToolType;
    stressViewOn: boolean;
    renderMode: RenderMode | 'unavailable';
    rendererInfo: string;
    resources: { wood: number; scrap: number; food: number; water: number };
    tide: TideState;
    collapseCount: number;
    fallingDebrisCount: number;
    preview: PendingPreview | null;
    cells: Array<{
      key: string;
      coord: GridCoord;
      type: string;
      flooded: boolean;
      overloadTimer: number;
      stressRatio: number;
      level: string;
      cantileverDist: number;
      strutBraced: boolean;
      strutAnchorDir?: string;
    }>;
  };
  projectCellToScreen: (x: number, y: number, z: number) => ScreenProjection;
  setTideNormalized: (t: number) => void;
  advanceOverload: (seconds: number) => void;
}

export class GameController {
  private readonly world = new GridWorld(true);
  private readonly engine = new StructuralEngine();
  private readonly economy = new EconomyAndTide();

  private sceneMgr: SceneManager | null = null;
  private ocean: OceanSystem | null = null;
  private weather: WeatherSystem | null = null;
  private ruin: RuinFoundation | null = null;
  private floorOverlay: FloorGridOverlay | null = null;
  private collapseSystem: CollapseSystem | null = null;
  private readonly buildingsGroup = new THREE.Group();

  private readonly hud: HudController;
  private input: InputController | null = null;

  private readonly visuals = new Map<string, BuiltCellVisual>();
  private evalMap = new Map<string, StructuralNodeResult>();

  private activeFloor = 2;
  private selectedTool: ToolType = 'platform';
  private stressViewOn = false;
  private pendingPreview: PendingPreview | null = null;
  private previewMesh: THREE.Group | null = null;
  private currentTide: TideState;
  private collapseCount = 0;

  private rafId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private readonly tmpVec = new THREE.Vector3();
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.canvas = canvas;

    // 1. Mount HUD FIRST, completely decoupled from WebGL/Three.js initialization
    this.hud = new HudController(hudRoot, {
      onSelectFloor: (f) => this.setActiveFloor(f),
      onSelectTool: (t) => this.setTool(t),
      onToggleStressView: () => this.toggleStressView(),
      onResetCamera: () => this.resetCamera(),
      onConfirmPreview: () => this.confirmPreview(),
      onCancelPreview: () => this.clearPreview(),
    });

    this.recomputeStructure();
    this.currentTide = this.economy.syncFloodState(this.world);
    this.hud.updateResources(this.economy.resources);
    this.hud.updateTide(this.currentTide);
    this.hud.updateToolSelection(this.selectedTool);
    this.hud.updateStressToggle(this.stressViewOn);
    this.syncFloorHud();

    // 2. Safely initialize Three.js / WebGL world (auto-downgrades on SwiftShader/software GL)
    try {
      const sceneMgr = new SceneManager(canvas, {
        onRuntimeError: (msg, detail) => showErrorBanner(msg, detail),
        onContextLost: () =>
          showErrorBanner('WebGL 上下文丢失，正在等待浏览器恢复…', '界面控制仍保持可用'),
        onContextRestored: () => hideErrorBanner(),
      });
      this.sceneMgr = sceneMgr;
      this.canvas = sceneMgr.canvas;

      const isLite = sceneMgr.renderMode === 'lite';
      this.ocean = new OceanSystem(isLite);
      this.weather = new WeatherSystem(isLite);
      this.ruin = new RuinFoundation();
      this.floorOverlay = new FloorGridOverlay();
      this.collapseSystem = new CollapseSystem();

      sceneMgr.scene.add(this.ocean.group);
      sceneMgr.scene.add(this.weather.group);
      sceneMgr.scene.add(this.ruin.group);
      sceneMgr.scene.add(this.buildingsGroup);
      sceneMgr.scene.add(this.floorOverlay.group);
      sceneMgr.scene.add(this.collapseSystem.group);

      this.input = new InputController(sceneMgr.canvas, sceneMgr.camera, {
        getActiveFloor: () => this.activeFloor,
        isDemolishMode: () => this.selectedTool === 'demolish',
        getPlayerMeshRoots: () => Array.from(this.visuals.values()).map((v) => v.root),
        onTapEmptyCell: (coord) => this.handleTapBuildCell(coord),
        onTapDemolishCell: (key) => this.handleTapDemolishCell(key),
        onTapMiss: () => this.clearPreview(),
      });

      this.rebuildAllVisuals();
      this.floorOverlay.setFloor(this.activeFloor);
      this.refreshGridHints();
      sceneMgr.focusFloor(this.activeFloor);

      this.lastTime = performance.now();
      this.loop(this.lastTime);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      console.error('Failed to initialize 3D WebGL scene:', err);
      this.sceneMgr = null;
      showErrorBanner('3D 引擎初始化失败（当前环境不支持 WebGL2），界面控制仍可查看', detail);
    }
  }

  private rebuildAllVisuals(): void {
    for (const v of this.visuals.values()) {
      this.buildingsGroup.remove(v.root);
    }
    this.visuals.clear();

    for (const cell of this.world.getPlayerCells()) {
      this.spawnVisualForCell(cell.key);
    }
    this.updateScaffolds();
  }

  private spawnVisualForCell(key: string): void {
    if (!this.sceneMgr) return;
    const cell = this.world.getCellByKey(key);
    if (!cell || cell.type === 'ruin') return;
    const visual = createBuiltCellVisual(cell, gridToWorld(cell.coord));
    this.buildingsGroup.add(visual.root);
    this.visuals.set(key, visual);
  }

  private updateScaffolds(): void {
    for (const [key, visual] of this.visuals.entries()) {
      if (!visual.scaffoldGroup) continue;
      const cell = this.world.getCellByKey(key);
      if (!cell) continue;
      visual.scaffoldGroup.visible = this.world.hasCellAbove(cell.coord);
    }
  }

  private recomputeStructure(): void {
    this.evalMap = this.engine.evaluate(this.world);
    for (const cell of this.world.getPlayerCells()) {
      const res = this.evalMap.get(cell.key);
      if (!res || res.level !== 'overload') {
        cell.overloadTimer = 0;
      }
    }
    this.syncFloorHud();
  }

  private syncFloorHud(): void {
    const overloadedFloors = new Set<number>();
    for (const cell of this.world.getPlayerCells()) {
      const res = this.evalMap.get(cell.key);
      if (res && res.level === 'overload') {
        overloadedFloors.add(cell.coord.y);
      }
    }
    this.hud.updateFloorSelection(this.activeFloor, overloadedFloors);
  }

  private refreshGridHints(): void {
    if (!this.floorOverlay) return;
    if (this.selectedTool === 'demolish') {
      this.floorOverlay.updateHints([], false);
      return;
    }
    const coords = this.engine.getAttachableEmptyCoords(
      this.world,
      this.activeFloor,
      this.selectedTool
    );
    this.floorOverlay.updateHints(coords, this.selectedTool === 'strut');
  }

  public setActiveFloor(floor: number): void {
    if (floor === this.activeFloor) return;
    this.activeFloor = floor;
    this.clearPreview();
    this.floorOverlay?.setFloor(floor);
    this.refreshGridHints();
    this.sceneMgr?.focusFloor(floor);
    this.syncFloorHud();
  }

  public setTool(tool: ToolType): void {
    this.selectedTool = tool;
    this.clearPreview();
    this.hud.updateToolSelection(tool);
    this.refreshGridHints();
  }

  public toggleStressView(): void {
    this.stressViewOn = !this.stressViewOn;
    this.hud.updateStressToggle(this.stressViewOn);
    this.hud.showToast(
      this.stressViewOn ? '已开启受力热力图（绿稳 / 黄警 / 红过载）' : '已关闭受力热力图',
      'info'
    );
  }

  public resetCamera(): void {
    if (!this.sceneMgr) {
      this.hud.showToast('3D 视图不可用', 'warn');
      return;
    }
    this.sceneMgr.resetCamera(this.activeFloor);
    this.hud.showToast('视角已复位', 'info');
  }

  private handleTapBuildCell(coord: GridCoord): void {
    if (this.selectedTool === 'demolish') return;
    if (!inBounds(coord)) {
      this.clearPreview();
      return;
    }

    if (
      this.pendingPreview &&
      this.pendingPreview.tool === this.selectedTool &&
      sameCoord(this.pendingPreview.coord, coord)
    ) {
      this.confirmPreview();
      return;
    }

    if (this.world.hasCell(coord)) {
      const existing = this.world.getCell(coord)!;
      if (existing.type === 'ruin') {
        this.hud.showToast('此处为永久混凝土废墟核心', 'info');
      } else {
        this.hud.showToast('该格已有建筑，可切换拆除或选择相邻空位', 'info');
      }
      this.clearPreview();
      return;
    }

    const evaluation = this.engine.simulatePlacement(this.world, coord, this.selectedTool);
    const affordable = canAfford(this.economy.resources, BUILDING_SPECS[this.selectedTool].cost);
    evaluation.affordable = affordable;
    if (evaluation.canPlace && !affordable) {
      evaluation.reason = '资源不足，无法建造';
      evaluation.previewTone = 'red';
    }

    this.setPreview({
      coord,
      tool: this.selectedTool,
      evaluation,
    });
  }

  private handleTapDemolishCell(key: string): void {
    const cell = this.world.getCellByKey(key);
    if (!cell || cell.type === 'ruin') {
      this.clearPreview();
      return;
    }

    if (
      this.pendingPreview &&
      this.pendingPreview.tool === 'demolish' &&
      this.pendingPreview.demolishKey === key
    ) {
      this.confirmPreview();
      return;
    }

    this.setPreview({
      coord: { ...cell.coord },
      tool: 'demolish',
      demolishKey: key,
    });
  }

  private setPreview(preview: PendingPreview): void {
    this.clearPreview();
    this.pendingPreview = preview;

    if (this.sceneMgr && preview.tool !== 'demolish' && preview.evaluation) {
      const mesh = createHoloPreviewGroup(
        preview.tool,
        preview.evaluation.previewTone,
        preview.evaluation.strutAnchorDir ?? 'nx'
      );
      const wp = gridToWorld(preview.coord);
      mesh.position.set(wp.x, wp.y + 0.02, wp.z);
      this.buildingsGroup.add(mesh);
      this.previewMesh = mesh;
    }
  }

  public clearPreview(): void {
    this.pendingPreview = null;
    if (this.previewMesh) {
      this.buildingsGroup.remove(this.previewMesh);
      this.previewMesh.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material.dispose();
          }
        }
      });
      this.previewMesh = null;
    }
  }

  public confirmPreview(): void {
    if (!this.pendingPreview) return;
    const preview = this.pendingPreview;

    if (preview.tool === 'demolish' && preview.demolishKey) {
      const target = this.world.getCellByKey(preview.demolishKey);
      if (!target || target.type === 'ruin') {
        this.clearPreview();
        return;
      }

      const refund = getRefundCost(target.type);
      this.economy.resources.wood += refund.wood ?? 0;
      this.economy.resources.scrap += refund.scrap ?? 0;
      this.economy.resources.food += refund.food ?? 0;
      this.economy.resources.water += refund.water ?? 0;
      this.hud.updateResources(this.economy.resources);

      const cascade = this.engine.collectCollapseCascade(this.world, [preview.demolishKey]);
      this.clearPreview();
      this.executeCollapse(cascade, true);
      this.refreshGridHints();
      return;
    }

    const type = preview.tool as BuildableType;
    const evalRes = this.engine.simulatePlacement(this.world, preview.coord, type);
    const spec = BUILDING_SPECS[type];
    if (!evalRes.canPlace) {
      this.hud.showToast(evalRes.reason, 'warn');
      return;
    }
    if (!canAfford(this.economy.resources, spec.cost)) {
      this.hud.showToast('资源不足，等待产出', 'warn');
      return;
    }

    spendResources(this.economy.resources, spec.cost);
    this.hud.updateResources(this.economy.resources);

    const cell = this.world.setCell(
      preview.coord,
      type,
      evalRes.strutAnchorDir,
      this.elapsed
    );
    this.spawnVisualForCell(cell.key);
    this.updateScaffolds();
    this.recomputeStructure();
    this.currentTide = this.economy.syncFloodState(this.world);
    this.hud.updateTide(this.currentTide);
    this.clearPreview();
    this.refreshGridHints();

    if (evalRes.relievesOverload) {
      this.hud.showToast('斜撑已锚固，结构过载已解除！', 'good');
    } else if (evalRes.willOverload) {
      this.hud.showToast('警告：悬挑过载，5秒内需加斜撑！', 'warn');
    } else {
      this.hud.showToast(`已建造 ${spec.label}`, 'info');
    }
  }

  private executeCollapse(keys: string[], fromDemolish: boolean): void {
    if (keys.length === 0) return;

    const nonDemolished = fromDemolish ? keys.length - 1 : keys.length;
    keys.forEach((key, idx) => {
      const removed = this.world.removeCell(key);
      if (!removed) return;
      const visual = this.visuals.get(key);
      if (visual) {
        this.visuals.delete(key);
        visual.stressBox.visible = false;
        visual.stressFill.visible = false;
        visual.floodRing.visible = false;
        this.collapseSystem?.launch(visual.root, idx * 0.15);
      }
      this.collapseCount++;
    });

    this.updateScaffolds();
    this.recomputeStructure();
    this.refreshGridHints();
    this.sceneMgr?.triggerShake(fromDemolish && nonDemolished === 0 ? 0.12 : 0.28);

    if (fromDemolish && nonDemolished > 0) {
      this.hud.showToast(`拆除承重节点，引发 ${nonDemolished} 处连锁坍塌！`, 'warn');
    } else if (fromDemolish) {
      this.hud.showToast('已拆除建筑并返还50%材料', 'info');
    } else {
      this.hud.showToast(`结构失稳！${keys.length} 处模块坠海坍塌！`, 'warn');
    }
  }

  private projectWorld(wx: number, wy: number, wz: number): ScreenProjection {
    if (!this.sceneMgr) {
      return { x: 0, y: 0, visible: false };
    }
    this.tmpVec.set(wx, wy, wz);
    this.tmpVec.project(this.sceneMgr.camera);
    const rect = this.canvas.getBoundingClientRect();
    const visible = this.tmpVec.z >= -1 && this.tmpVec.z <= 1;
    return {
      x: (this.tmpVec.x * 0.5 + 0.5) * rect.width,
      y: (-this.tmpVec.y * 0.5 + 0.5) * rect.height,
      visible,
    };
  }

  public getDebugHandle(): TidefallDebugHandle {
    return {
      getState: () => ({
        activeFloor: this.activeFloor,
        selectedTool: this.selectedTool,
        stressViewOn: this.stressViewOn,
        renderMode: this.sceneMgr ? this.sceneMgr.renderMode : 'unavailable',
        rendererInfo: this.sceneMgr ? this.sceneMgr.rendererInfo : 'unavailable',
        resources: { ...this.economy.resources },
        tide: { ...this.currentTide },
        collapseCount: this.collapseCount,
        fallingDebrisCount: this.collapseSystem ? this.collapseSystem.getActiveCount() : 0,
        preview: this.pendingPreview ? { ...this.pendingPreview } : null,
        cells: this.world.getAllCells().map((c) => {
          const ev = this.evalMap.get(c.key);
          return {
            key: c.key,
            coord: { ...c.coord },
            type: c.type,
            flooded: c.flooded,
            overloadTimer: c.overloadTimer,
            stressRatio: ev ? Number(ev.stressRatio.toFixed(3)) : 0,
            level: ev ? ev.level : 'safe',
            cantileverDist: ev ? ev.cantileverDist : 0,
            strutBraced: ev ? ev.strutBraced : false,
            strutAnchorDir: c.strutAnchorDir,
          };
        }),
      }),
      projectCellToScreen: (x, y, z) => {
        const wp = gridToWorld({ x, y, z });
        return this.projectWorld(wp.x, wp.y + 0.12, wp.z);
      },
      setTideNormalized: (t) => {
        this.currentTide = this.economy.setTideNormalized(t, this.world);
        this.hud.updateTide(this.currentTide);
      },
      advanceOverload: (seconds) => {
        this.tickOverloads(seconds);
      },
    };
  }

  private tickOverloads(dt: number): void {
    const expired: string[] = [];
    for (const cell of this.world.getPlayerCells()) {
      const res = this.evalMap.get(cell.key);
      if (res && res.level === 'overload') {
        cell.overloadTimer += dt;
        if (cell.overloadTimer >= OVERLOAD_COLLAPSE_SECONDS) {
          expired.push(cell.key);
        }
      } else {
        cell.overloadTimer = 0;
      }
    }

    if (expired.length > 0) {
      const cascade = this.engine.collectCollapseCascade(this.world, expired);
      this.executeCollapse(cascade, false);
    }
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    if (!this.sceneMgr || !this.ocean || !this.weather || !this.ruin || !this.floorOverlay || !this.collapseSystem) {
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    const econ = this.economy.update(dt, this.world);
    this.currentTide = econ.tide;
    this.hud.updateTide(this.currentTide);
    if (econ.produced) {
      this.hud.updateResources(this.economy.resources);
    }
    this.hud.tickToast(dt);

    this.tickOverloads(dt);

    this.ocean.update(dt, this.elapsed, this.currentTide.waterY);
    this.weather.update(dt, this.currentTide.weather);
    this.ruin.update(this.elapsed, this.ocean);
    this.floorOverlay.update(this.elapsed);
    this.collapseSystem.update(dt, this.elapsed, this.ocean, this.sceneMgr);

    if (this.previewMesh && this.pendingPreview) {
      const wp = gridToWorld(this.pendingPreview.coord);
      this.previewMesh.position.y = wp.y + 0.04 + Math.sin(this.elapsed * 5.0) * 0.035;
    }

    const overloadItems: OverloadBadgeItem[] = [];
    const stressPills: StressPillItem[] = [];
    const demolishKey =
      this.pendingPreview?.tool === 'demolish' ? this.pendingPreview.demolishKey : undefined;

    for (const cell of this.world.getPlayerCells()) {
      const visual = this.visuals.get(cell.key);
      if (!visual) continue;

      const age = this.elapsed - cell.placedAt;
      if (age < 0.24 && cell.placedAt > 0) {
        const t = age / 0.24;
        const s = t < 0.7 ? 0.35 + (t / 0.7) * 0.72 : 1.07 - ((t - 0.7) / 0.3) * 0.07;
        visual.modelGroup.scale.setScalar(s);
      } else if (visual.modelGroup.scale.x !== 1) {
        visual.modelGroup.scale.setScalar(1);
      }

      const res = this.evalMap.get(cell.key);
      const level = res ? res.level : 'safe';
      applyStressVisual(
        visual,
        level,
        this.stressViewOn,
        cell.key === demolishKey,
        cell.flooded,
        this.elapsed
      );

      const wp = gridToWorld(cell.coord);
      const proj = this.projectWorld(wp.x, wp.y + FLOOR_HEIGHT * 0.92, wp.z);

      if (level === 'overload' && res) {
        overloadItems.push({
          key: cell.key,
          proj,
          remaining: Math.max(0, OVERLOAD_COLLAPSE_SECONDS - cell.overloadTimer),
          stressPct: Math.round(res.stressRatio * 100),
        });
      } else if (this.stressViewOn && res) {
        stressPills.push({
          key: cell.key,
          proj,
          level,
          stressPct: Math.round(res.stressRatio * 100),
        });
      }
    }

    this.hud.updateFloatingBadges(overloadItems, stressPills, this.stressViewOn);

    if (this.pendingPreview) {
      const wp = gridToWorld(this.pendingPreview.coord);
      const proj = this.projectWorld(wp.x, wp.y + FLOOR_HEIGHT * 0.85, wp.z);
      this.hud.updatePreviewPopover(this.pendingPreview, proj);
    } else {
      this.hud.updatePreviewPopover(null, null);
    }

    this.sceneMgr.update(dt, this.elapsed);
    this.sceneMgr.render();
  };

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.input?.dispose();
    this.ocean?.dispose();
    this.weather?.dispose();
    this.floorOverlay?.dispose();
    this.sceneMgr?.dispose();
  }
}

export function getPreviewKey(coord: GridCoord): string {
  return coordKey(coord);
}
