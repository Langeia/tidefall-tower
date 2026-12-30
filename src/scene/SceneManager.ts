import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { floorBaseY, PALETTE } from '../config/constants';

export class SceneManager {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;

  private readonly defaultCamPos = new THREE.Vector3(19.5, 17.8, 22.8);
  private readonly defaultTarget = new THREE.Vector3(0.15, 2.85, 0.1);
  private desiredTargetY = 2.85;
  private isTransitioningReset = false;
  private resetLerpGoal = new THREE.Vector3(19.5, 17.8, 22.8);

  private shakeIntensity = 0;
  private readonly appliedShake = new THREE.Vector3();
  private readonly ambientWarmLights: { light: THREE.PointLight; baseIntensity: number; phase: number }[] = [];
  private moonLight!: THREE.DirectionalLight;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PALETTE.fog);
    this.scene.fog = new THREE.FogExp2(PALETTE.fog, 0.0145);

    const width = Math.max(1, canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, canvas.clientHeight || window.innerHeight);
    this.renderer.setSize(width, height, false);

    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.3, 180);
    this.applyAspectAwareDefaultPose(width / height);
    this.camera.position.copy(this.defaultCamPos);

    this.controls = new OrbitControls(this.camera, canvas);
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
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    };
    this.controls.addEventListener('start', () => {
      this.isTransitioningReset = false;
    });
    this.controls.update();

    this.buildSkyDome();
    this.buildLights();
    this.buildDistantSilhouettes();

    window.addEventListener('resize', this.handleResize);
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
      // Subtle horizon moonlight band behind the tower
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

    // Pale moon disc behind storm clouds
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

  private buildLights(): void {
    // Cold storm ambient hemisphere light
    const hemi = new THREE.HemisphereLight(0x7ca7b8, 0x16242b, 0.95);
    this.scene.add(hemi);

    // Cold moonlight directional light with soft shadow frustum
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

    // Cool front-right rim fill so Low-Poly facets read clearly on mobile screens
    const rim = new THREE.DirectionalLight(0x6c9eb0, 0.65);
    rim.position.set(18, 11, 16);
    this.scene.add(rim);

    // Warm amber accent lights anchored around the concrete ruin & outpost
    this.registerWarmLight(new THREE.Vector3(2.8, 3.6, 3.1), 0xffad45, 11, 8.2, 0.0);
    this.registerWarmLight(new THREE.Vector3(-2.6, 5.4, 2.2), 0xff9f38, 12, 9.5, 2.1);
    this.registerWarmLight(new THREE.Vector3(1.5, 6.4, -1.6), 0xffbc5c, 13, 10.5, 4.3);
  }

  private applyAspectAwareDefaultPose(aspect: number): void {
    // Pull camera back on narrow mobile portrait screens so ruin, dock, boats, and cantilevers fit cleanly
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
    // Distant sunken skyscraper spires poking out of fog for atmospheric depth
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
    // Undo previous frame's camera shake before OrbitControls updates
    this.camera.position.sub(this.appliedShake);
    this.appliedShake.set(0, 0, 0);

    // Smooth target Y lerp for floor switching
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

    // Re-apply subtle damped camera shake as temporary offset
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

    // Subtle warm lamp flicker
    for (const item of this.ambientWarmLights) {
      const flicker =
        1.0 +
        Math.sin(elapsed * 5.3 + item.phase) * 0.055 +
        Math.sin(elapsed * 11.7 + item.phase * 1.8) * 0.025;
      item.light.intensity = item.baseIntensity * flicker;
    }
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public handleResize = (): void => {
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent ? parent.clientWidth : window.innerWidth);
    const height = Math.max(1, parent ? parent.clientHeight : window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.applyAspectAwareDefaultPose(width / height);
    this.camera.updateProjectionMatrix();
  };

  public dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.controls.dispose();
    this.renderer.dispose();
  }
}
