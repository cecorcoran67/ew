import * as THREE from 'three';
import {
  LineOfBearing,
  MissionConfig,
  ObstacleBox,
  ReceiverState,
  RFMeasurement,
  Vec2,
  Vec3,
} from '../types/ew';
import { buildEnvironment, BuiltEnvironment } from './EnvironmentBuilder';
import { HandheldRig } from './HandheldRig';
import { RFEngine } from '../rf/RFEngine';
import { AudioDemodulator } from '../rf/AudioDemodulator';

export interface TelemetrySnapshot {
  playerPos: Vec3;
  headingDeg: number; // 0 = N, 90 = E, 180 = S, 270 = W
  headingRad: number;
  elevationM: number;
  measurement: RFMeasurement;
  pointerLocked: boolean;
}

export class EWSceneController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private rig: HandheldRig;
  private rfEngine: RFEngine;
  private audio: AudioDemodulator;
  private mission: MissionConfig;
  private env!: BuiltEnvironment;

  private receiverState: ReceiverState;
  private onTelemetry: (snap: TelemetrySnapshot) => void;
  private onPointerLockChange: (locked: boolean) => void;

  private keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private playerPos = new THREE.Vector3();
  private velocityY = 0;
  private isGrounded = true;
  private pointerLocked = false;
  private isDraggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private animFrameId = 0;
  private lastTime = 0;
  private elapsedSec = 0;
  private aarMode = false;
  private aarAngle = 0;

  // Dynamic 3D overlays for RF Vision & AAR
  private rfOverlayGroup = new THREE.Group();
  private aarOverlayGroup = new THREE.Group();

  // Bound event listeners for clean teardown
  private handleResizeBound: () => void;
  private handleKeyDownBound: (e: KeyboardEvent) => void;
  private handleKeyUpBound: (e: KeyboardEvent) => void;
  private handleMouseMoveBound: (e: MouseEvent) => void;
  private handleMouseDownBound: (e: MouseEvent) => void;
  private handleMouseUpBound: () => void;
  private handlePointerLockBound: () => void;

  constructor(
    container: HTMLElement,
    mission: MissionConfig,
    initialReceiver: ReceiverState,
    audio: AudioDemodulator,
    onTelemetry: (snap: TelemetrySnapshot) => void,
    onPointerLockChange: (locked: boolean) => void
  ) {
    this.container = container;
    this.mission = mission;
    this.receiverState = { ...initialReceiver };
    this.audio = audio;
    this.onTelemetry = onTelemetry;
    this.onPointerLockChange = onPointerLockChange;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      72,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.08,
      400
    );

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    container.appendChild(this.renderer.domElement);

    // Build PBR environment
    this.env = buildEnvironment(this.scene, mission);

    // Generate subtle sky IBL reflections via PMREMGenerator for PBR realism
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(this.scene, 0.04).texture;
    pmrem.dispose();

    this.rfEngine = new RFEngine();
    this.rfEngine.setEnvironment(this.env.obstacles, this.env.terrainHeightFn);

    // Attach handheld rig to camera
    this.rig = new HandheldRig();
    this.camera.add(this.rig.root);
    this.scene.add(this.camera);

    this.scene.add(this.rfOverlayGroup);
    this.scene.add(this.aarOverlayGroup);

    // Place player at spawn
    const spawnGround = this.env.terrainHeightFn(
      mission.spawnPos.x,
      mission.spawnPos.z
    );
    this.playerPos.set(
      mission.spawnPos.x,
      spawnGround + 1.72,
      mission.spawnPos.z
    );
    this.yaw = mission.spawnYaw;
    this.pitch = 0;

    // Bind events
    this.handleResizeBound = this.handleResize.bind(this);
    this.handleKeyDownBound = this.handleKeyDown.bind(this);
    this.handleKeyUpBound = this.handleKeyUp.bind(this);
    this.handleMouseMoveBound = this.handleMouseMove.bind(this);
    this.handleMouseDownBound = this.handleMouseDown.bind(this);
    this.handleMouseUpBound = this.handleMouseUp.bind(this);
    this.handlePointerLockBound = this.handlePointerLock.bind(this);

    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    window.addEventListener('mousemove', this.handleMouseMoveBound);
    this.renderer.domElement.addEventListener('mousedown', this.handleMouseDownBound);
    window.addEventListener('mouseup', this.handleMouseUpBound);
    document.addEventListener('pointerlockchange', this.handlePointerLockBound);

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  public requestPointerLock() {
    if (this.aarMode) return;
    try {
      const p = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') {
        p.catch(() => {});
      }
    } catch {
      // Fallback to click-and-drag look when pointer lock is unavailable
    }
  }

  public exitPointerLock() {
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  public updateReceiverState(next: ReceiverState) {
    this.receiverState = { ...next };
  }

  public enterAARMode(walkPath: Vec2[], lobs: LineOfBearing[]) {
    this.aarMode = true;
    this.exitPointerLock();
    this.rig.root.visible = false;
    this.env.waveRingMesh.visible = true;

    // Clear previous AAR geometry
    this.aarOverlayGroup.clear();

    // 1. Walking trail ribbon
    if (walkPath.length > 1) {
      const pts = walkPath.map((p) => {
        const y = this.env.terrainHeightFn(p.x, p.z) + 0.6;
        return new THREE.Vector3(p.x, y, p.z);
      });
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({ color: 0x38bdf8, linewidth: 2 })
      );
      this.aarOverlayGroup.add(line);
    }

    // 2. Plotted Lines of Bearing in 3D
    for (const lob of lobs) {
      const oy = this.env.terrainHeightFn(lob.origin.x, lob.origin.z) + 1.4;
      const dx = Math.sin(lob.headingRad) * 95;
      const dz = -Math.cos(lob.headingRad) * 95;
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(lob.origin.x, oy, lob.origin.z),
        new THREE.Vector3(lob.origin.x + dx, oy + 0.5, lob.origin.z + dz),
      ]);
      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.85 })
      );
      this.aarOverlayGroup.add(line);
    }

    // 3. Vertical beacon pillar above actual target emitter
    const target = this.mission.emitters.find((e) => e.isTarget)!;
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.45, 36, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
      })
    );
    pillar.position.set(target.position.x, target.position.y + 18, target.position.z);
    this.aarOverlayGroup.add(pillar);
  }

  private handleResize() {
    if (!this.container) return;
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (e.code === 'KeyX' && !this.keys.has('KeyX') && !this.aarMode) {
      // Quick 180° turn-around to check back-lobes / reflections behind you
      this.yaw += Math.PI;
    }
    this.keys.add(e.code);
  }

  private handleKeyUp(e: KeyboardEvent) {
    this.keys.delete(e.code);
  }

  private handleMouseDown(e: MouseEvent) {
    if (this.aarMode || e.button !== 0) return;
    this.isDraggingLook = true;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
  }

  private handleMouseUp() {
    this.isDraggingLook = false;
  }

  private handleMouseMove(e: MouseEvent) {
    if (this.aarMode) return;
    if (this.pointerLocked) {
      const sensitivity = 0.0021;
      this.yaw -= e.movementX * sensitivity;
      this.pitch -= e.movementY * sensitivity;
      this.pitch = Math.max(-Math.PI * 0.44, Math.min(Math.PI * 0.44, this.pitch));
    } else if (this.isDraggingLook) {
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      const sensitivity = 0.0042;
      this.yaw -= dx * sensitivity;
      this.pitch -= dy * sensitivity;
      this.pitch = Math.max(-Math.PI * 0.44, Math.min(Math.PI * 0.44, this.pitch));
    }
  }

  private handlePointerLock() {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.onPointerLockChange(this.pointerLocked);
  }

  private resolveCollision(nextX: number, nextZ: number): { x: number; z: number } {
    const r = 0.55;
    let x = Math.max(-this.mission.mapBounds, Math.min(this.mission.mapBounds, nextX));
    let z = Math.max(-this.mission.mapBounds, Math.min(this.mission.mapBounds, nextZ));

    for (let i = 0; i < this.env.obstacles.length; i++) {
      const box: ObstacleBox = this.env.obstacles[i];
      if (box.material === 'foliage') continue; // walk through soft foliage branches
      if (
        x + r > box.minX &&
        x - r < box.maxX &&
        z + r > box.minZ &&
        z - r < box.maxZ
      ) {
        // Push out along shallowest axis
        const penLeft = x + r - box.minX;
        const penRight = box.maxX - (x - r);
        const penTop = z + r - box.minZ;
        const penBottom = box.maxZ - (z - r);
        const minPen = Math.min(penLeft, penRight, penTop, penBottom);

        if (minPen === penLeft) x = box.minX - r;
        else if (minPen === penRight) x = box.maxX + r;
        else if (minPen === penTop) z = box.minZ - r;
        else z = box.maxZ + r;
      }
    }
    return { x, z };
  }

  private updateRFVisionLines(measurement: RFMeasurement) {
    this.rfOverlayGroup.clear();
    const show = this.receiverState.rfVisionEnabled || this.aarMode;
    this.env.waveRingMesh.visible = show;

    if (!show) return;

    // Animate pulsing wave ring around target
    const pulse = (this.elapsedSec * 1.1) % 1;
    const scale = 1 + pulse * 14;
    this.env.waveRingMesh.scale.set(scale, scale, 1);
    (this.env.waveRingMesh.material as THREE.MeshBasicMaterial).opacity =
      (1 - pulse) * 0.65;

    for (const ray of measurement.rays) {
      if (!ray.isTarget) continue;
      if (ray.isMultipath && ray.bouncePoint) {
        const pts = [
          new THREE.Vector3(ray.from.x, ray.from.y + 0.9, ray.from.z),
          new THREE.Vector3(ray.bouncePoint.x, ray.bouncePoint.y, ray.bouncePoint.z),
          new THREE.Vector3(ray.to.x, ray.to.y - 0.15, ray.to.z),
        ];
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(
          geo,
          new THREE.LineBasicMaterial({ color: 0xe879f9, transparent: true, opacity: 0.75 })
        );
        this.rfOverlayGroup.add(line);
      } else {
        const pts = [
          new THREE.Vector3(ray.from.x, ray.from.y + 0.9, ray.from.z),
          new THREE.Vector3(ray.to.x, ray.to.y - 0.15, ray.to.z),
        ];
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const color = ray.isOccluded ? 0xf59e0b : 0x10b981;
        const line = new THREE.Line(
          geo,
          new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.8 })
        );
        this.rfOverlayGroup.add(line);
      }
    }
  }

  private loop(now: number) {
    this.animFrameId = requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.05, (now - this.lastTime) / 1000);
    this.lastTime = now;
    this.elapsedSec += dt;

    // Blink target hardware LED & animate dynamic environment elements (water)
    this.env.targetLedMaterial.emissiveIntensity =
      1.5 + Math.sin(this.elapsedSec * 7.5) * 1.4;
    this.env.updateDynamic?.(dt, this.elapsedSec);

    if (this.aarMode) {
      // Smooth orbital camera around the mission area for After-Action Review
      this.aarAngle += dt * 0.18;
      const target = this.mission.emitters.find((e) => e.isTarget)!;
      const radius = 56;
      this.camera.position.set(
        target.position.x * 0.35 + Math.cos(this.aarAngle) * radius,
        38,
        target.position.z * 0.35 + Math.sin(this.aarAngle) * radius
      );
      this.camera.lookAt(target.position.x * 0.5, 2, target.position.z * 0.5);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // --- FPS Movement ---
    let moveForward = 0;
    let moveRight = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveForward += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveForward -= 1;
    if (this.keys.has('KeyD')) moveRight += 1;
    if (this.keys.has('KeyA')) moveRight -= 1;

    // Smooth keyboard turning with Left/Right Arrow keys (and J/L)
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyJ')) {
      this.yaw += dt * 2.1;
    }
    if (this.keys.has('ArrowRight') || this.keys.has('KeyL')) {
      this.yaw -= dt * 2.1;
    }

    const isSprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const isCrouching = this.keys.has('KeyC');
    const speed = isCrouching ? 3.2 : isSprinting ? 10.5 : 6.4;

    const isMoving = moveForward !== 0 || moveRight !== 0;
    if (isMoving) {
      const len = Math.hypot(moveForward, moveRight);
      const nf = moveForward / len;
      const nr = moveRight / len;

      const sinY = Math.sin(this.yaw);
      const cosY = Math.cos(this.yaw);

      const dx = (-sinY * nf + cosY * nr) * speed * dt;
      const dz = (-cosY * nf - sinY * nr) * speed * dt;

      const resolved = this.resolveCollision(
        this.playerPos.x + dx,
        this.playerPos.z + dz
      );
      this.playerPos.x = resolved.x;
      this.playerPos.z = resolved.z;
    }

    // Jump & gravity
    const eyeHeight = isCrouching ? 1.15 : 1.72;
    const groundY = this.env.terrainHeightFn(this.playerPos.x, this.playerPos.z);

    if (this.keys.has('Space') && this.isGrounded) {
      this.velocityY = 6.2;
      this.isGrounded = false;
    }
    this.velocityY -= 16.5 * dt;
    this.playerPos.y += this.velocityY * dt;

    if (this.playerPos.y <= groundY + eyeHeight) {
      this.playerPos.y = groundY + eyeHeight;
      this.velocityY = 0;
      this.isGrounded = true;
    }

    // Apply camera transform
    this.camera.position.copy(this.playerPos);
    const euler = new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(euler);

    // Forward vector for RF antenna pattern
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const headingRad = Math.atan2(forward.x, -forward.z);
    const headingDeg = ((headingRad * 180) / Math.PI + 360) % 360;

    // Sample RF engine
    const measurement = this.rfEngine.sample(
      this.mission,
      { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
      { x: forward.x, y: forward.y, z: forward.z },
      this.receiverState,
      this.elapsedSec
    );

    // Update audio demodulator & 3D handheld rig
    this.audio.update(
      measurement.snrDb,
      measurement.dominantModulation,
      measurement.isClipping,
      this.elapsedSec
    );
    this.rig.update(
      dt,
      isMoving,
      isSprinting,
      this.receiverState.antenna,
      this.receiverState.polarization,
      measurement.snrDb,
      measurement.isClipping
    );
    this.updateRFVisionLines(measurement);

    this.onTelemetry({
      playerPos: { x: this.playerPos.x, y: this.playerPos.y, z: this.playerPos.z },
      headingDeg,
      headingRad,
      elevationM: groundY,
      measurement,
      pointerLocked: this.pointerLocked,
    });

    this.renderer.render(this.scene, this.camera);
  }

  public dispose() {
    cancelAnimationFrame(this.animFrameId);
    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    window.removeEventListener('mousemove', this.handleMouseMoveBound);
    this.renderer.domElement.removeEventListener('mousedown', this.handleMouseDownBound);
    window.removeEventListener('mouseup', this.handleMouseUpBound);
    document.removeEventListener('pointerlockchange', this.handlePointerLockBound);
    this.exitPointerLock();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
