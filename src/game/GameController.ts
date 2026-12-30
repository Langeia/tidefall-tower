import * as THREE from 'three';
import { SoundEngine } from '../audio/SoundEngine';
import {
  BUILDING_SPECS,
  canAfford,
  getCancelRefundCost,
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
import { evaluateReachability } from '../core/Pathfinding';
import { sameCoord, StructuralEngine } from '../core/StructuralEngine';
import { SurvivorSystem } from '../core/SurvivorSystem';
import { InputController } from '../interaction/InputController';
import {
  applyStressVisual,
  createBuiltCellVisual,
  createHoloPreviewGroup,
  updateConstructionVisual,
  type BuiltCellVisual,
} from '../scene/BuildingMeshes';
import { CollapseSystem } from '../scene/CollapseSystem';
import { EffectsSystem } from '../scene/EffectsSystem';
import { FloorGridOverlay } from '../scene/FloorGridOverlay';
import { OceanSystem } from '../scene/OceanSystem';
import { RuinFoundation } from '../scene/RuinFoundation';
import { SceneManager, type RenderMode } from '../scene/SceneManager';
import { SurvivorRenderer } from '../scene/SurvivorRenderer';
import { WeatherSystem } from '../scene/WeatherSystem';
import type {
  BuildableType,
  GridCoord,
  PendingPreview,
  PopulationSnapshot,
  ScreenProjection,
  StructuralNodeResult,
  TideState,
  ToolType,
  YieldPopupEvent,
} from '../types/game';
import { hideErrorBanner, showErrorBanner } from '../ui/ErrorBanner';
import {
  HudController,
  type ConstructionBadgeItem,
  type OverloadBadgeItem,
  type StressPillItem,
  type UnreachableBadgeItem,
  type YieldBadgeItem,
} from '../ui/HudController';

interface ActiveYieldPopup {
  event: YieldPopupEvent;
  age: number;
  maxAge: number;
}

export interface TidefallDebugHandle {
  getState: () => {
    activeFloor: number;
    selectedTool: ToolType;
    stressViewOn: boolean;
    muted: boolean;
    renderMode: RenderMode | 'unavailable';
    rendererInfo: string;
    resources: { wood: number; scrap: number; food: number; water: number };
    population: PopulationSnapshot;
    tide: TideState;
    collapseCount: number;
    fallingDebrisCount: number;
    preview: PendingPreview | null;
    survivors: Array<{
      id: number;
      role: string;
      state: string;
      coord: GridCoord;
      isClimbing: boolean;
      targetCellKey: string | null;
    }>;
    cells: Array<{
      key: string;
      coord: GridCoord;
      type: string;
      status: string;
      progress: number;
      reachable: boolean;
      hasLadder: boolean;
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
  private readonly survivors = new SurvivorSystem(this.world);
  private readonly sound = new SoundEngine();

  private sceneMgr: SceneManager | null = null;
  private ocean: OceanSystem | null = null;
  private weather: WeatherSystem | null = null;
  private ruin: RuinFoundation | null = null;
  private floorOverlay: FloorGridOverlay | null = null;
  private collapseSystem: CollapseSystem | null = null;
  private effects: EffectsSystem | null = null;
  private survivorRenderer: SurvivorRenderer | null = null;
  private readonly buildingsGroup = new THREE.Group();

  private readonly hud: HudController;
  private input: InputController | null = null;

  private readonly visuals = new Map<string, BuiltCellVisual>();
  private evalMap = new Map<string, StructuralNodeResult>();
  private reachableWalkable = new Set<string>();
  private readonly yieldPopups: ActiveYieldPopup[] = [];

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
      onToggleMute: () => this.toggleMute(),
      onResetCamera: () => this.resetCamera(),
      onConfirmPreview: () => this.confirmPreview(),
      onCancelPreview: () => this.clearPreview(),
      onCancelConstruction: (key) => this.cancelConstruction(key),
    });

    this.recomputeStructure();
    this.currentTide = this.economy.syncFloodState(this.world);
    this.hud.updateResources(this.economy.resources);
    this.hud.updatePopulation(this.survivors.getPopulationSnapshot(this.world));
    this.hud.updateTide(this.currentTide);
    this.hud.updateToolSelection(this.selectedTool);
    this.hud.updateStressToggle(this.stressViewOn);
    this.hud.updateMuteToggle(this.sound.isMuted());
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
      this.effects = new EffectsSystem();
      this.survivorRenderer = new SurvivorRenderer();

      sceneMgr.scene.add(this.ocean.group);
      sceneMgr.scene.add(this.weather.group);
      sceneMgr.scene.add(this.ruin.group);
      sceneMgr.scene.add(this.buildingsGroup);
      sceneMgr.scene.add(this.survivorRenderer.group);
      sceneMgr.scene.add(this.effects.group);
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
      this.survivorRenderer.sync(this.survivors.agents);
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
      const cell = this.world.getCellByKey(key);
      if (!cell) continue;
      if (visual.scaffoldGroup) {
        visual.scaffoldGroup.visible =
          cell.status === 'completed' && this.world.hasCellAbove(cell.coord);
      }
      if (visual.ladderGroup) {
        visual.ladderGroup.visible =
          cell.status === 'completed' && Boolean(cell.hasLadder);
      }
    }
  }

  private recomputeStructure(): void {
    this.evalMap = this.engine.evaluate(this.world);
    this.reachableWalkable = evaluateReachability(this.world);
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
    this.floorOverlay.updateHints(
      coords,
      this.selectedTool === 'strut' || this.selectedTool === 'ladder'
    );
  }

  public setActiveFloor(floor: number): void {
    this.sound.unlock();
    if (floor === this.activeFloor) return;
    this.activeFloor = floor;
    this.clearPreview();
    this.floorOverlay?.setFloor(floor);
    this.refreshGridHints();
    this.sceneMgr?.focusFloor(floor);
    this.syncFloorHud();
  }

  public setTool(tool: ToolType): void {
    this.sound.unlock();
    this.selectedTool = tool;
    this.clearPreview();
    this.hud.updateToolSelection(tool);
    this.refreshGridHints();
  }

  public toggleStressView(): void {
    this.sound.unlock();
    this.stressViewOn = !this.stressViewOn;
    this.hud.updateStressToggle(this.stressViewOn);
    this.hud.showToast(
      this.stressViewOn ? '已开启受力热力图（绿稳 / 黄警 / 红过载）' : '已关闭受力热力图',
      'info'
    );
  }

  public toggleMute(): void {
    const muted = this.sound.toggleMute();
    this.hud.updateMuteToggle(muted);
    this.hud.showToast(muted ? '已静音' : '已开启音效', 'info');
  }

  public resetCamera(): void {
    this.sound.unlock();
    if (!this.sceneMgr) {
      this.hud.showToast('3D 视图不可用', 'warn');
      return;
    }
    this.sceneMgr.resetCamera(this.activeFloor);
    this.hud.showToast('视角已复位', 'info');
  }

  private handleTapBuildCell(coord: GridCoord): void {
    this.sound.unlock();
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

    const existing = this.world.getCell(coord);
    if (existing) {
      if (existing.status === 'constructing') {
        this.setPreview({
          coord: { ...existing.coord },
          tool: this.selectedTool,
          cancelSiteKey: existing.key,
        });
        return;
      }

      if (
        this.selectedTool === 'ladder' &&
        existing.type === 'platform' &&
        existing.status === 'completed' &&
        !existing.hasLadder
      ) {
        const evaluation = this.engine.simulatePlacement(this.world, coord, 'ladder');
        const affordable = canAfford(this.economy.resources, BUILDING_SPECS.ladder.cost);
        evaluation.affordable = affordable;
        if (!affordable) {
          evaluation.reason = '资源不足（需木3）';
          evaluation.previewTone = 'red';
        }
        this.setPreview({
          coord: { ...existing.coord },
          tool: 'ladder',
          evaluation,
          ladderUpgradeKey: existing.key,
        });
        return;
      }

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
    this.sound.unlock();
    const cell = this.world.getCellByKey(key);
    if (!cell || cell.type === 'ruin') {
      this.clearPreview();
      return;
    }

    if (cell.status === 'constructing') {
      this.cancelConstruction(key);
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

    if (
      this.sceneMgr &&
      !preview.cancelSiteKey &&
      preview.tool !== 'demolish' &&
      preview.evaluation
    ) {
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

  public cancelConstruction(key: string): void {
    const cell = this.world.getCellByKey(key);
    if (!cell || cell.status !== 'constructing') return;

    const refund = getCancelRefundCost(cell.type);
    this.economy.resources.wood += refund.wood ?? 0;
    this.economy.resources.scrap += refund.scrap ?? 0;
    this.economy.resources.food += refund.food ?? 0;
    this.economy.resources.water += refund.water ?? 0;
    this.hud.updateResources(this.economy.resources);

    this.survivors.releaseTarget(key);
    this.world.removeCell(key);
    const visual = this.visuals.get(key);
    if (visual) {
      this.visuals.delete(key);
      this.buildingsGroup.remove(visual.root);
    }

    this.clearPreview();
    this.updateScaffolds();
    this.recomputeStructure();
    this.refreshGridHints();
    this.sound.playCancel();
    this.hud.showToast(`已取消施工并返还80%材料（木+${refund.wood ?? 0} 铁+${refund.scrap ?? 0}）`, 'info');
  }

  public confirmPreview(): void {
    this.sound.unlock();
    if (!this.pendingPreview) return;
    const preview = this.pendingPreview;

    if (preview.cancelSiteKey) {
      this.cancelConstruction(preview.cancelSiteKey);
      return;
    }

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

    // Upgrade existing completed platform with an edge ladder immediately
    if (evalRes.ladderUpgradeKey) {
      const target = this.world.getCellByKey(evalRes.ladderUpgradeKey);
      if (target) {
        target.hasLadder = true;
        target.completedAt = this.elapsed;
        this.updateScaffolds();
        this.recomputeStructure();
        this.refreshGridHints();
        const wp = gridToWorld(target.coord);
        this.effects?.spawnCompleteBurst(new THREE.Vector3(wp.x, wp.y, wp.z));
        this.sound.playBuildComplete();
        this.hud.showToast('已为平台架设梯子，上下楼层已连通！', 'good');
      }
      this.clearPreview();
      return;
    }

    // Phase 2A: start as under-construction scaffold waiting for workers
    const cell = this.world.setCell(
      preview.coord,
      type,
      evalRes.strutAnchorDir,
      this.elapsed,
      { status: 'constructing', progress: 0 }
    );
    this.spawnVisualForCell(cell.key);
    this.updateScaffolds();
    this.recomputeStructure();
    this.currentTide = this.economy.syncFloodState(this.world);
    this.hud.updateTide(this.currentTide);
    this.clearPreview();
    this.refreshGridHints();
    this.sound.playPlaceScaffold();

    if (!cell.reachable) {
      this.hud.showToast('工地已搭设，但无通道！请铺设平台或梯子', 'warn');
    } else if (evalRes.relievesOverload) {
      this.hud.showToast('斜撑工地已立项，工人正赶去加固！', 'good');
    } else if (evalRes.willOverload) {
      this.hud.showToast('警告：悬挑过载，5秒内需加斜撑！', 'warn');
    } else {
      this.hud.showToast(`已立项 ${spec.label}，工人正在前往施工`, 'info');
    }
  }

  private executeCollapse(keys: string[], fromDemolish: boolean): void {
    if (keys.length === 0) return;

    const nonDemolished = fromDemolish ? keys.length - 1 : keys.length;
    const fellCount = this.survivors.handleCollapse(keys, {
      onSurvivorFell: () => {
        this.hud.showToast('有幸存者随坍塌落水！', 'warn');
      },
    });

    keys.forEach((key, idx) => {
      const removed = this.world.removeCell(key);
      if (!removed) return;
      const visual = this.visuals.get(key);
      if (visual) {
        this.visuals.delete(key);
        visual.stressBox.visible = false;
        visual.stressFill.visible = false;
        visual.floodRing.visible = false;
        visual.constructionScaffold.visible = false;
        this.collapseSystem?.launch(visual.root, idx * 0.15);
      }
      this.collapseCount++;
    });

    this.updateScaffolds();
    this.recomputeStructure();
    this.refreshGridHints();
    this.sceneMgr?.triggerShake(fromDemolish && nonDemolished === 0 ? 0.12 : 0.28);
    this.sound.playCollapse();

    if (fellCount > 0) {
      this.hud.showToast(`坍塌引发 ${fellCount} 名幸存者跌落海面！`, 'warn');
    } else if (fromDemolish && nonDemolished > 0) {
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
        muted: this.sound.isMuted(),
        renderMode: this.sceneMgr ? this.sceneMgr.renderMode : 'unavailable',
        rendererInfo: this.sceneMgr ? this.sceneMgr.rendererInfo : 'unavailable',
        resources: { ...this.economy.resources },
        population: this.survivors.getPopulationSnapshot(this.world),
        tide: { ...this.currentTide },
        collapseCount: this.collapseCount,
        fallingDebrisCount: this.collapseSystem ? this.collapseSystem.getActiveCount() : 0,
        preview: this.pendingPreview ? { ...this.pendingPreview } : null,
        survivors: this.survivors.agents.map((a) => ({
          id: a.id,
          role: a.role,
          state: a.state,
          coord: { ...a.coord },
          isClimbing: a.isClimbing,
          targetCellKey: a.targetCellKey,
        })),
        cells: this.world.getAllCells().map((c) => {
          const ev = this.evalMap.get(c.key);
          return {
            key: c.key,
            coord: { ...c.coord },
            type: c.type,
            status: c.status,
            progress: Number(c.progress.toFixed(3)),
            reachable: c.reachable,
            hasLadder: Boolean(c.hasLadder),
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
    if (
      !this.sceneMgr ||
      !this.ocean ||
      !this.weather ||
      !this.ruin ||
      !this.floorOverlay ||
      !this.collapseSystem ||
      !this.effects ||
      !this.survivorRenderer
    ) {
      return;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    // 1. Survivors AI & construction progression
    this.survivors.update(dt, this.world, this.evalMap, this.reachableWalkable, {
      onHammerHit: (targetCoord) => {
        const wp = gridToWorld(targetCoord);
        this.effects?.spawnBuildSparks(new THREE.Vector3(wp.x, wp.y, wp.z));
        this.sound.playHammer();
      },
      onConstructionComplete: (cellKey) => {
        const cell = this.world.getCellByKey(cellKey);
        if (!cell) return;
        cell.completedAt = this.elapsed;
        this.updateScaffolds();
        this.recomputeStructure();
        this.refreshGridHints();
        const wp = gridToWorld(cell.coord);
        this.effects?.spawnCompleteBurst(new THREE.Vector3(wp.x, wp.y, wp.z));
        this.sound.playBuildComplete();
        const spec = BUILDING_SPECS[cell.type];
        const capTip = spec.popCapBonus ? `（人口上限 +${spec.popCapBonus}）` : '';
        this.hud.showToast(`${spec.label} 施工完成！${capTip}`, 'good');
      },
      onSurvivorArrived: (role) => {
        const label = role === 'engineer' ? '工程师' : role === 'builder' ? '黄帽工人' : '水手';
        this.hud.showToast(`新幸存者（${label}）已抵达码头！`, 'good');
      },
      onPanicStart: () => {
        this.sound.playPanic();
      },
    });

    this.hud.updatePopulation(this.survivors.getPopulationSnapshot(this.world));

    // 2. Tide, weather, and staffed resource production
    const staffedKeys = this.survivors.getStaffedCellKeys();
    const econ = this.economy.update(dt, this.world, staffedKeys);
    this.currentTide = econ.tide;
    this.hud.updateTide(this.currentTide);
    if (econ.produced) {
      this.hud.updateResources(this.economy.resources);
      for (const y of econ.yields) {
        this.yieldPopups.push({ event: y, age: 0, maxAge: 1.45 });
      }
    }
    this.hud.tickToast(dt);

    // 3. Overload 5s countdown & collapse
    this.tickOverloads(dt);

    // 4. Update 3D world, particles, and survivors
    this.ocean.update(dt, this.elapsed, this.currentTide.waterY);
    this.weather.update(dt, this.currentTide.weather);
    this.ruin.update(this.elapsed, this.ocean);
    this.floorOverlay.update(this.elapsed);
    this.effects.update(dt);
    this.collapseSystem.update(dt, this.elapsed, this.ocean, this.sceneMgr);
    this.survivorRenderer.sync(this.survivors.agents);

    if (this.previewMesh && this.pendingPreview) {
      const wp = gridToWorld(this.pendingPreview.coord);
      this.previewMesh.position.y = wp.y + 0.04 + Math.sin(this.elapsed * 5.0) * 0.035;
    }

    // 5. Update per-cell construction/stress visuals & floating overlays
    const overloadItems: OverloadBadgeItem[] = [];
    const stressPills: StressPillItem[] = [];
    const constructionItems: ConstructionBadgeItem[] = [];
    const unreachableItems: UnreachableBadgeItem[] = [];
    const demolishKey =
      this.pendingPreview?.tool === 'demolish' ? this.pendingPreview.demolishKey : undefined;

    for (const cell of this.world.getPlayerCells()) {
      const visual = this.visuals.get(cell.key);
      if (!visual) continue;

      updateConstructionVisual(visual, cell, this.elapsed);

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

      if (cell.status === 'constructing') {
        constructionItems.push({
          key: cell.key,
          proj,
          pct: Math.round(Math.min(1, cell.progress) * 100),
          reachable: cell.reachable,
        });
      } else if (!cell.reachable) {
        unreachableItems.push({ key: cell.key, proj });
      }

      if (level === 'overload' && res) {
        overloadItems.push({
          key: cell.key,
          proj,
          remaining: Math.max(0, OVERLOAD_COLLAPSE_SECONDS - cell.overloadTimer),
          stressPct: Math.round(res.stressRatio * 100),
        });
      } else if (this.stressViewOn && res && cell.status === 'completed') {
        stressPills.push({
          key: cell.key,
          proj,
          level,
          stressPct: Math.round(res.stressRatio * 100),
        });
      }
    }

    const yieldItems: YieldBadgeItem[] = [];
    for (let i = this.yieldPopups.length - 1; i >= 0; i--) {
      const yp = this.yieldPopups[i];
      yp.age += dt;
      if (yp.age >= yp.maxAge) {
        this.yieldPopups.splice(i, 1);
        continue;
      }
      const wp = gridToWorld(yp.event.coord);
      yieldItems.push({
        id: yp.event.id,
        proj: this.projectWorld(wp.x, wp.y + FLOOR_HEIGHT + 0.35, wp.z),
        text: yp.event.text,
        color: yp.event.color,
        progress: yp.age / yp.maxAge,
      });
    }

    this.hud.updateFloatingBadges(
      overloadItems,
      stressPills,
      this.stressViewOn,
      constructionItems,
      unreachableItems,
      yieldItems
    );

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
    this.effects?.dispose();
    this.survivorRenderer?.dispose();
    this.sceneMgr?.dispose();
  }
}

export function getPreviewKey(coord: GridCoord): string {
  return coordKey(coord);
}
