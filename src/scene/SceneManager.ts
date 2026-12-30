import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { floorBaseY, PALETTE } from '../config/constants';
import { probeWebGLCapabilities } from './webglSupport';

export type RenderMode = 'standard' | 'lite';

export interface SceneManagerOptions {
  onRuntimeError?: (message: string, detail?: string) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

export class SceneManager {
  public canvas: HTMLCanvasElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;
  public renderMode: RenderMode;
  public readonly rendererInfo: string;

  private readonly defaultCamPos = new THREE.Vector3(19.5, 17.8, 22.8);
  private readonly defaultTarget = new THREE.Vector3(0.15, 2.85, 0.1);
  private desiredTargetY = 2.85;
  private isTransitioningReset = false;
  private resetLerpGoal = new THREE.Vector3(19.5, 17.8, 22.8);

  private shakeIntensity = 0;
  private readonly appliedShake = new THREE.Vector3();
  private readonly ambientWarmLights: {
    light: THREE.PointLight;
    baseIntensity: number;
    phase: number;
  }[] = [];
  private moonLight?: THREE.DirectionalLight;
  private contextLost = false;
  private renderErrorReported = false;
  private readonly options: SceneManagerOptions;

  constructor(canvas: HTMLCanvasElement, options: SceneManagerOptions = {}) {
    this.canvas = canvas;
    this.options = options;

    const probe = probeWebGLCapabilities();
    this.rendererInfo = probe.rendererInfo;

    const created = this.initRendererSafe(canvas, probe.isSoftware);
    this.canvas = created.canvas;
    this.renderer = created.renderer;
    this.renderMode = created.mode;

    this.canvas.addEventListener('webglcontextlost', this.handleContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this.handleContextRestored, false);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.fog);
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.0145);

    const width = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height, false);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.3, 180);
    this.applyAspectAwareDefaultPose(width / height);
    this.camera.position.copy(this.defaultCamPos);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.copy(this.defaultTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.minPolarAngle = 0.32;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.14;
    this.controls.minDistance = 10.0;
    this.controls.maxDistance = 42.0;
    this.controls.rotateSpeed = 0.72;
    this.controls.zoomSpeed = 0.85;
    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };
    this.controls.addEventListener('start', () => {
      this.isTransitioningReset = false;
    });
    this.controls.update();

    try {
      this.buildSkyDome();
    } catch (err) {
      console.warn('Sky dome initialization skipped:', err);
    }

    try {
      this.buildLights();
    } catch (err) {
      console.warn('Falling back to basic lights:', err);
      this.buildLiteLights();
    }

    try {
      this.buildDistantSilhouettes();
    } catch (err) {
      console.warn('Distant silhouettes skipped:', err);
    }

    window.addEventListener('resize', this.handleResize);
  }

  private replaceCanvasClone(oldCanvas: HTMLCanvasElement): HTMLCanvasElement {
    const fresh = document.createElement('canvas');
    fresh.id = oldCanvas.id;
    fresh.className = oldCanvas.className;
    const ariaLabel = oldCanvas.getAttribute('aria-label');
    if (ariaLabel) fresh.setAttribute('aria-label', ariaLabel);
    if (oldCanvas.parentNode) {
      oldCanvas.parentNode.replaceChild(fresh, oldCanvas);
    }
    return fresh;
  }

  private createRenderer(targetCanvas: HTMLCanvasElement, mode: RenderMode): THREE.WebGLRenderer {
    const isLite = mode === 'lite';
    const renderer = new THREE.WebGLRenderer({
      canvas: targetCanvas,
      antialias: !isLite,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
      alpha: false,
      depth: true,
      stencil: false,
    });

    if (isLite) {
      renderer.setPixelRatio(1);
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.shadowMap.enabled = false;
    } else {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    return renderer;
  }

  private initRendererSafe(
    initialCanvas: HTMLCanvasElement,
    preferLite: boolean
  ): { canvas: HTMLCanvasElement; renderer: THREE.WebGLRenderer; mode: RenderMode } {
    if (!preferLite) {
      try {
        const renderer = this.createRenderer(initialCanvas, 'standard');
        return { canvas: initialCanvas, renderer, mode: 'standard' };
      } catch (err) {
        console.warn('Standard WebGLRenderer init failed, retrying in lite mode:', err);
        const swapped = this.replaceCanvasClone(initialCanvas);
        const renderer = this.createRenderer(swapped, 'lite');
        return { canvas: swapped, renderer, mode: 'lite' };
      }
    }

    const renderer = this.createRenderer(initialCanvas, 'lite');
    return { canvas: initialCanvas, renderer, mode: 'lite' };
  }

  private downgradeRuntimeToLite(): void {
    if (this.renderMode === 'lite') return;
    this.renderMode = 'lite';
    try {
      this.renderer.shadowMap.enabled = false;
      this.renderer.setPixelRatio(1);
      this.renderer.toneMapping = THREE.NoToneMapping;
      if (this.moonLight) {
        this.moonLight.castShadow = false;
      }
      for (const item of this.ambientWarmLights) {
        this.scene.remove(item.light);
      }
      this.ambientWarmLights.length = 0;
    } catch {
      // Ignore cleanup errors during downgrade
    }
  }

  private buildSkyDome(): void {
    const geo = new THREE.SphereGeometry(95, 24, 16);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const zenith = new THREE.Color(PALETTE.skyZenith);
    const mid = new THREE.Color(0x102330);
    const horizon = new THREE.Color(PALETTE.skyHorizon);
    const stormGlow = new THREE.Color(0x213b47);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = Math.max(0, Math.min(1, y / 95));
      if (t < 0.25) {
        tmp.copy(horizon).lerp(mid, t / 0.25);
      } else {
        tmp.copy(mid).lerp(zenith, (t - 0.25) / 0.75);
      }
      const z = pos.getZ(i);
      if (t < 0.3 && z < 0) {
        const glowAmt = (1 - t / 0.3) * Math.min(1, -z / 80) * 0.45;
        tmp.lerp(stormGlow, glowAmt);
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const dome = new THREE.Mesh(geo, mat);
    this.scene.add(dome);

    const moon = new THREE.Mesh(
      new THREE.CircleGeometry(3.8, 16),
      new THREE.MeshBasicMaterial({
        color: 0xcbe4eb,
        fog: false,
        transparent: true,
        opacity: 0.78,
      })
    );
    moon.position.set(-28, 36, -68);
    moon.lookAt(0, 0, 0);
    this.scene.add(moon);
  }

  private buildLiteLights(): void {
    const hemi = new THREE.HemisphereLight(0x94bfd1, 0x243640, 1.35);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xe5eff5, 1.65);
    key.position.set(14, 24, 16);
    key.castShadow = false;
    this.scene.add(key);
    this.moonLight = key;
  }

  private buildLights(): void {
    if (this.renderMode === 'lite') {
      this.buildLiteLights();
      return;
    }

    const hemi = new THREE.HemisphereLight(0x7ca7b8, 0x16242b, 0.95);
    this.scene.add(hemi);

    this.moonLight = new THREE.DirectionalLight(0xb9dbe8, 1.55);
    this.moonLight.position.set(-16, 26, -14);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(1024, 1024);
    this.moonLight.shadow.camera.near = 6;
    this.moonLight.shadow.camera.far = 65;
    const d = 16;
    this.moonLight.shadow.camera.left = -d;
    this.moonLight.shadow.camera.right = d;
    this.moonLight.shadow.camera.top = d;
    this.moonLight.shadow.camera.bottom = -d;
    this.moonLight.shadow.bias = -0.0005;
    this.scene.add(this.moonLight);

    const rim = new THREE.DirectionalLight(0x6c9eb0, 0.65);
    rim.position.set(18, 11, 16);
    this.scene.add(rim);

    this.registerWarmLight(new THREE.Vector3(2.8, 3.6, 3.1), 0xffad45, 11, 8.2, 0.0);
    this.registerWarmLight(new THREE.Vector3(-2.6, 5.4, 2.2), 0xff9f38, 12, 9.5, 2.1);
    this.registerWarmLight(new THREE.Vector3(1.5, 6.4, -1.6), 0xffbc5c, 13, 10.5, 4.3);
  }

  private applyAspectAwareDefaultPose(aspect: number): void {
    const portraitScale = aspect < 0.72 ? Math.min(1.42, 0.72 / Math.max(0.38, aspect)) : 1.0;
    this.defaultCamPos.set(14.8 * portraitScale, 13.8 * portraitScale, 17.5 * portraitScale);
    this.defaultTarget.set(0.3, 3.1, 0.15);
    this.resetLerpGoal.copy(this.defaultCamPos);
  }

  private registerWarmLight(
    pos: THREE.Vector3,
    color: number,
    intensity: number,
    distance: number,
    phase: number
  ): void {
    const light = new THREE.PointLight(color, intensity, distance, 1.8);
    light.position.copy(pos);
    this.scene.add(light);
    this.ambientWarmLights.push({ light, baseIntensity: intensity, phase });
  }

  private buildDistantSilhouettes(): void {
    const mat = new THREE.MeshStandardMaterial({
      color: 0x16262f,
      roughness: 0.95,
      flatShading: true,
    });
    const specs = [
      { x: -34, z: -26, w: 6, h: 14, d: 5, rot: 0.14 },
      { x: 31, z: -32, w: 7, h: 18, d: 6, rot: -0.09 },
      { x: -25, z: 32, w: 5, h: 10, d: 5, rot: 0.22 },
      { x: 38, z: 14, w: 6, h: 9, d: 5, rot: -0.18 },
      { x: 4, z: -44, w: 8, h: 12, d: 6, rot: 0.06 },
    ];
    for (const s of specs) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), mat);
      mesh.position.set(s.x, s.h * 0.5 - 3.0, s.z);
      mesh.rotation.z = s.rot;
      mesh.rotation.y = s.rot * 2.2;
      this.scene.add(mesh);
    }
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.options.onContextLost?.();
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.renderErrorReported = false;
    this.options.onContextRestored?.();
    this.render();
  };

  public focusFloor(floor: number): void {
    this.desiredTargetY = Math.max(2.6, Math.min(10.5, floorBaseY(floor) + 0.5));
  }

  public resetCamera(activeFloor = 2): void {
    this.isTransitioningReset = true;
    this.desiredTargetY = Math.max(2.8, Math.min(9.5, floorBaseY(activeFloor) + 0.5));
    this.resetLerpGoal.copy(this.defaultCamPos);
  }

  public triggerShake(intensity = 0.24): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
  }

  public update(dt: number, elapsed: number): void {
    this.camera.position.sub(this.appliedShake);
    this.appliedShake.set(0, 0, 0);

    this.controls.target.y += (this.desiredTargetY - this.controls.target.y) * Math.min(1, dt * 5.0);

    if (this.isTransitioningReset) {
      const t = Math.min(1, dt * 6.0);
      this.camera.position.lerp(this.resetLerpGoal, t);
      this.controls.target.x += (this.defaultTarget.x - this.controls.target.x) * t;
      this.controls.target.z += (this.defaultTarget.z - this.controls.target.z) * t;
      if (this.camera.position.distanceTo(this.resetLerpGoal) < 0.08) {
        this.isTransitioningReset = false;
      }
    }

    this.controls.update();

    if (this.shakeIntensity > 0.002) {
      this.appliedShake.set(
        (Math.random() - 0.5) * 2 * this.shakeIntensity,
        (Math.random() - 0.5) * 1.4 * this.shakeIntensity,
        (Math.random() - 0.5) * 2 * this.shakeIntensity
      );
      this.camera.position.add(this.appliedShake);
      this.shakeIntensity *= Math.pow(0.06, dt);
    } else {
      this.shakeIntensity = 0;
    }

    if (this.renderMode === 'standard') {
      for (const item of this.ambientWarmLights) {
        const flicker =
          1.0 +
          Math.sin(elapsed * 5.3 + item.phase) * 0.055 +
          Math.sin(elapsed * 11.7 + item.phase * 1.8) * 0.025;
        item.light.intensity = item.baseIntensity * flicker;
      }
    }
  }

  public render(): void {
    if (this.contextLost) return;
    try {
      this.renderer.render(this.scene, this.camera);
    } catch (err) {
      if (this.renderMode === 'standard') {
        console.warn('Frame render failed in standard mode, downgrading to lite:', err);
        this.downgradeRuntimeToLite();
        try {
          this.renderer.render(this.scene, this.camera);
          return;
        } catch (retryErr) {
          this.reportRenderErrorOnce(retryErr);
          return;
        }
      }
      this.reportRenderErrorOnce(err);
    }
  }

  private reportRenderErrorOnce(err: unknown): void {
    if (this.renderErrorReported) return;
    this.renderErrorReported = true;
    const detail = err instanceof Error ? err.message : String(err);
    this.options.onRuntimeError?.('3D 渲染帧异常，已保留界面控制', detail);
  }

  public handleResize = (): void => {
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent ? parent.clientWidth : window.innerWidth);
    const height = Math.max(1, parent ? parent.clientHeight : window.innerHeight);
    this.renderer.setPixelRatio(
      this.renderMode === 'lite' ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.applyAspectAwareDefaultPose(width / height);
    this.camera.updateProjectionMatrix();
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
