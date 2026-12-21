import * as THREE from 'three';
import { AntennaType, Polarization } from '../types/ew';

/**
 * First-person 3D handheld SDR & swappable Omni/Yagi antenna viewmodel.
 * Visually rotates 90 degrees when polarization changes and pulses LEDs with signal strength.
 */
export class HandheldRig {
  public readonly root = new THREE.Group();
  private readonly omniGroup = new THREE.Group();
  private readonly yagiGroup = new THREE.Group();
  private readonly antennaPivot = new THREE.Group();
  private readonly signalLedMat: THREE.MeshStandardMaterial;
  private currentRoll = 0;
  private bobPhase = 0;

  constructor() {
    this.root.position.set(0.46, -0.32, -0.58);

    // Ruggedized SDR handset body
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1e242b,
      roughness: 0.55,
      metalness: 0.4,
    });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.19, 0.055), bodyMat);
    body.rotation.x = -0.22;
    this.root.add(body);

    // Metallic bezel / screen glow
    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x091820,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.45,
      roughness: 0.2,
    });
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.095, 0.006), screenMat);
    screen.position.set(0, 0.02, 0.028);
    screen.rotation.x = -0.22;
    this.root.add(screen);

    // Live signal strength LED on handset
    this.signalLedMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 1.5,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.014, 0.008), this.signalLedMat);
    led.position.set(0, -0.045, 0.032);
    led.rotation.x = -0.22;
    this.root.add(led);

    // Antenna connector pivot on top of handset
    this.antennaPivot.position.set(0, 0.1, -0.02);
    this.root.add(this.antennaPivot);

    const metalMat = new THREE.MeshStandardMaterial({
      color: 0xd1d5db,
      metalness: 0.85,
      roughness: 0.25,
    });
    const darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x374151,
      metalness: 0.75,
      roughness: 0.35,
    });

    // --- OMNI WHIP ANTENNA ---
    const whipBase = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.015, 0.045, 10),
      darkMetalMat
    );
    whipBase.position.y = 0.02;
    this.omniGroup.add(whipBase);

    const whipRod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.004, 0.007, 0.38, 8),
      metalMat
    );
    whipRod.position.y = 0.22;
    this.omniGroup.add(whipRod);

    const whipTip = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 8), darkMetalMat);
    whipTip.position.y = 0.41;
    this.omniGroup.add(whipTip);
    this.antennaPivot.add(this.omniGroup);

    // --- DIRECTIONAL 5-ELEMENT YAGI ANTENNA ---
    const boom = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.56, 8),
      darkMetalMat
    );
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0, 0.06, -0.24);
    this.yagiGroup.add(boom);

    const elementConfigs = [
      { z: -0.04, len: 0.28 }, // reflector
      { z: -0.15, len: 0.25 }, // driven element
      { z: -0.26, len: 0.22 }, // director 1
      { z: -0.37, len: 0.19 }, // director 2
      { z: -0.48, len: 0.16 }, // director 3
    ];
    for (const el of elementConfigs) {
      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.004, 0.004, el.len, 8),
        metalMat
      );
      rod.position.set(0, 0.06, el.z);
      this.yagiGroup.add(rod);
    }

    this.yagiGroup.visible = false;
    this.antennaPivot.add(this.yagiGroup);
  }

  public update(
    dt: number,
    isMoving: boolean,
    isSprinting: boolean,
    antenna: AntennaType,
    polarization: Polarization,
    snrDb: number,
    isClipping: boolean
  ) {
    this.omniGroup.visible = antenna === 'omni';
    this.yagiGroup.visible = antenna === 'yagi';

    // Smoothly rotate antenna elements 90 deg for Horizontal vs Vertical polarization
    const targetRoll = polarization === 'horizontal' ? Math.PI / 2 : 0;
    this.currentRoll += (targetRoll - this.currentRoll) * Math.min(1, dt * 10);
    this.antennaPivot.rotation.z = this.currentRoll;

    // Subtle walk bob
    if (isMoving) {
      this.bobPhase += dt * (isSprinting ? 12 : 8);
    } else {
      this.bobPhase += dt * 1.4;
    }
    const bobAmp = isMoving ? (isSprinting ? 0.016 : 0.01) : 0.0025;
    this.root.position.y = -0.32 + Math.sin(this.bobPhase) * bobAmp;
    this.root.position.x = 0.46 + Math.cos(this.bobPhase * 0.5) * bobAmp * 0.6;

    // LED color feedback
    if (isClipping) {
      this.signalLedMat.color.setHex(0xef4444);
      this.signalLedMat.emissive.setHex(0xef4444);
      this.signalLedMat.emissiveIntensity = 3.0;
    } else if (snrDb > 18) {
      this.signalLedMat.color.setHex(0x10b981);
      this.signalLedMat.emissive.setHex(0x10b981);
      this.signalLedMat.emissiveIntensity = 2.4;
    } else if (snrDb > 7) {
      this.signalLedMat.color.setHex(0xf59e0b);
      this.signalLedMat.emissive.setHex(0xf59e0b);
      this.signalLedMat.emissiveIntensity = 1.6;
    } else {
      this.signalLedMat.color.setHex(0x38bdf8);
      this.signalLedMat.emissive.setHex(0x38bdf8);
      this.signalLedMat.emissiveIntensity = 0.7;
    }
  }
}
