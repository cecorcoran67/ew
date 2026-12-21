import * as THREE from 'three';
import { Tree } from '@dgreenheck/ez-tree';
import { EnvironmentId, MissionConfig, ObstacleBox, Vec3 } from '../types/ew';
import {
  createAsphaltPBRMaps,
  createBarkPBRMaps,
  createConcretePBRMaps,
  createCorrugatedMetalTexture,
  createGlassFacadeTexture,
  createMasonryOfficePBRMaps,
  createRockPBRMaps,
  createSkyDome,
  createTerrainPBRMaps,
  createWaterNormalMap,
} from './ProceduralTextures';

export interface BuiltEnvironment {
  obstacles: ObstacleBox[];
  terrainHeightFn: (x: number, z: number) => number;
  targetMarkerMesh: THREE.Group;
  targetLedMaterial: THREE.MeshStandardMaterial;
  waveRingMesh: THREE.Mesh;
  updateDynamic?: (dt: number, elapsedSec: number) => void;
}

/** Deterministic pseudo-random helper */
function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fast deterministic 2D value noise for organic fBm terrain */
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < octaves; i++) {
    value += amp * (valueNoise2D(x * freq, z * freq) * 2 - 1);
    freq *= 2.04;
    amp *= 0.48;
  }
  return value;
}

/**
 * Signed distance to the winding dirt/gravel trail through Pine Ridge
 * so terrain smoothly flattens slightly & splats gravel/dirt along the path.
 */
function getPineTrailDistance(x: number, z: number): number {
  // Parametric trail running roughly from (-42, 42) -> (2, 2) -> (28, -22)
  const t = Math.max(0, Math.min(1, ((x + 42) - (z - 42)) / 140));
  const trailX = -42 + t * 72 + Math.sin(t * Math.PI * 2.5) * 6.5;
  const trailZ = 42 - t * 66 + Math.cos(t * Math.PI * 2.0) * 5.0;
  return Math.hypot(x - trailX, z - trailZ);
}

export function getTerrainHeight(envId: EnvironmentId, x: number, z: number): number {
  if (envId !== 'pine-ridge') return 0;

  // Macro landforms: central DF ridge, northwest massif, east knoll
  const centralRidge =
    8.2 * Math.exp(-((x - 2) * (x - 2) * 0.0019 + (z - 2) * (z - 2) * 0.0038));
  const northHill =
    7.8 * Math.exp(-((x + 30) * (x + 30) * 0.0014 + (z + 34) * (z + 34) * 0.0014));
  const eastKnoll =
    5.4 * Math.exp(-((x - 40) * (x - 40) * 0.002 + (z - 28) * (z - 28) * 0.002));
  const southSwale =
    -1.6 * Math.exp(-((x + 20) * (x + 20) * 0.0025 + (z - 30) * (z - 30) * 0.0025));

  // Multi-octave organic fBm detail (weathered ridges + gullies)
  const macroNoise = fbm2D(x * 0.022, z * 0.022, 4) * 3.4;
  const ridgeDetail = (1 - Math.abs(fbm2D(x * 0.045 + 11.3, z * 0.045 - 7.1, 3))) * 1.45;
  const microUndulation = fbm2D(x * 0.11, z * 0.11, 2) * 0.28;

  // Gentle bowl rise near map outer edges so valley feels enclosed
  const edgeDist = Math.max(0, Math.hypot(x, z) - 66);
  const valleyRim = edgeDist * edgeDist * 0.012;

  let h =
    centralRidge +
    northHill +
    eastKnoll +
    southSwale +
    macroNoise +
    ridgeDetail +
    microUndulation +
    valleyRim;

  // Flatten slightly along the hiking trail for natural walkable grade
  const trailDist = getPineTrailDistance(x, z);
  if (trailDist < 4.5) {
    const blend = 1 - trailDist / 4.5;
    h -= blend * 0.28;
  }

  return Math.max(0, h + 1.2);
}

/**
 * Physical concealed rogue RF transceiver prop placed at the target location.
 */
function buildTargetEmitterProp(
  pos: Vec3,
  polarization: 'vertical' | 'horizontal'
): {
  group: THREE.Group;
  ledMat: THREE.MeshStandardMaterial;
  waveRing: THREE.Mesh;
} {
  const group = new THREE.Group();
  group.position.set(pos.x, pos.y, pos.z);

  const caseMat = new THREE.MeshStandardMaterial({
    color: 0x2a312c,
    roughness: 0.58,
    metalness: 0.38,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.5, 0.65), caseMat);
  box.position.y = 0.25;
  box.castShadow = true;
  box.receiveShadow = true;
  group.add(box);

  const plate = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.08, 0.45),
    new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.8, roughness: 0.3 })
  );
  plate.position.y = 0.52;
  group.add(plate);

  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xff2233,
    emissive: 0xff1122,
    emissiveIntensity: 3.5,
    roughness: 0.2,
  });
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 12), ledMat);
  led.position.set(0.24, 0.58, 0.15);
  group.add(led);

  const ledLight = new THREE.PointLight(0xff2233, 1.4, 5.5);
  ledLight.position.set(0.24, 0.75, 0.15);
  group.add(ledLight);

  const mastMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    metalness: 0.85,
    roughness: 0.25,
  });
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 1.5, 10), mastMat);
  mast.position.set(-0.22, 1.25, 0);
  mast.castShadow = true;
  group.add(mast);

  if (polarization === 'horizontal') {
    const dipole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.25, 10), mastMat);
    dipole.rotation.z = Math.PI / 2;
    dipole.position.set(-0.22, 1.85, 0);
    group.add(dipole);
  }

  const waveRing = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.15, 48),
    new THREE.MeshBasicMaterial({
      color: 0x00ffaa,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    })
  );
  waveRing.rotation.x = -Math.PI / 2;
  waveRing.position.y = 0.2;
  waveRing.visible = false;
  group.add(waveRing);

  return { group, ledMat, waveRing };
}

/**
 * Pick a randomized, collision-free position for the target emitter that is
 * guaranteed to be far from the player's spawn position (>= minSpawnDistM).
 */
function pickRandomTargetPosition(
  mission: MissionConfig,
  obstacles: ObstacleBox[],
  minSpawnDistM = 42
): { x: number; z: number } {
  const limit = mission.mapBounds - 10;
  const clearance = 2.6;

  for (let attempt = 0; attempt < 250; attempt++) {
    const x = (Math.random() * 2 - 1) * limit;
    const z = (Math.random() * 2 - 1) * limit;

    // Never super close to player's initial spawn
    const distFromSpawn = Math.hypot(x - mission.spawnPos.x, z - mission.spawnPos.z);
    if (distFromSpawn < minSpawnDistM) continue;

    // Keep clear of Pine Ridge lookout deck & Port Ironclad transformer substation
    if (mission.environmentId === 'pine-ridge' && Math.hypot(x - 2, z - 2) < 10) continue;
    if (mission.environmentId === 'port-ironclad' && Math.hypot(x - 18, z + 24) < 9) continue;

    // Ensure not inside or clipping any solid obstacle (buildings, containers, rocks)
    let blocked = false;
    for (let i = 0; i < obstacles.length; i++) {
      const b = obstacles[i];
      if (b.material === 'foliage') continue;
      if (
        x >= b.minX - clearance &&
        x <= b.maxX + clearance &&
        z >= b.minZ - clearance &&
        z <= b.maxZ + clearance
      ) {
        blocked = true;
        break;
      }
    }
    if (!blocked) {
      return { x: +x.toFixed(1), z: +z.toFixed(1) };
    }
  }

  // Fallback to default mission target position if all attempts fail
  const fallback = mission.emitters.find((e) => e.isTarget)!;
  return { x: fallback.position.x, z: fallback.position.z };
}

export function buildEnvironment(
  scene: THREE.Scene,
  mission: MissionConfig
): BuiltEnvironment {
  const obstacles: ObstacleBox[] = [];
  const envId = mission.environmentId;
  const terrainHeightFn = (x: number, z: number) => getTerrainHeight(envId, x, z);
  let updateDynamic: ((dt: number, elapsedSec: number) => void) | undefined;

  const targetEmitter = mission.emitters.find((e) => e.isTarget)!;

  if (envId === 'pine-ridge') {
    // Randomize Pine Ridge target first so trees leave a natural clearing around it
    const pos = pickRandomTargetPosition(mission, obstacles, 44);
    targetEmitter.position.x = pos.x;
    targetEmitter.position.z = pos.z;
    updateDynamic = buildPineRidge(scene, obstacles, terrainHeightFn, targetEmitter.position);
  } else if (envId === 'urban-canyon') {
    buildUrbanCanyon(scene, obstacles);
    const pos = pickRandomTargetPosition(mission, obstacles, 42);
    targetEmitter.position.x = pos.x;
    targetEmitter.position.z = pos.z;
  } else {
    updateDynamic = buildPortIronclad(scene, obstacles);
    const pos = pickRandomTargetPosition(mission, obstacles, 42);
    targetEmitter.position.x = pos.x;
    targetEmitter.position.z = pos.z;
  }

  const ty = terrainHeightFn(targetEmitter.position.x, targetEmitter.position.z);
  targetEmitter.position.y = ty + 0.05;

  const { group, ledMat, waveRing } = buildTargetEmitterProp(
    targetEmitter.position,
    targetEmitter.polarization
  );
  scene.add(group);

  return {
    obstacles,
    terrainHeightFn,
    targetMarkerMesh: group,
    targetLedMaterial: ledMat,
    waveRingMesh: waveRing,
    updateDynamic,
  };
}

function buildPineRidge(
  scene: THREE.Scene,
  obstacles: ObstacleBox[],
  heightFn: (x: number, z: number) => number,
  targetPos: Vec3
): (dt: number, elapsedSec: number) => void {
  const rand = mulberry32(101);
  scene.fog = new THREE.FogExp2(0xa7c0d2, 0.0058);

  const sunDir = new THREE.Vector3(65, 58, 42);
  scene.add(createSkyDome('#1a4a7a', '#bfd4e4', '#445745', sunDir, '#fff3d6'));

  const hemi = new THREE.HemisphereLight(0xd9ecff, 0x3b4d32, 0.78);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff0d1, 2.5);
  sun.position.copy(sunDir);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.camera.near = 10;
  sun.shadow.camera.far = 240;
  sun.shadow.camera.left = -95;
  sun.shadow.camera.right = 95;
  sun.shadow.camera.top = 95;
  sun.shadow.camera.bottom = -95;
  scene.add(sun);

  // --- 1. High-Res Sculpted Terrain with Slope/Altitude/Trail Vertex Color Splatting ---
  const size = 220;
  const segs = 160;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, heightFn(x, z));
  }
  geo.computeVertexNormals();

  const norms = geo.attributes.normal;
  const colors = new Float32Array(pos.count * 3);

  const cGrass = new THREE.Color('#3b542c');
  const cMoss = new THREE.Color('#2c4424');
  const cDryAlpine = new THREE.Color('#6a6c44');
  const cRock = new THREE.Color('#6c7175');
  const cTrail = new THREE.Color('#7a654b');
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = norms.getY(i); // 1.0 = flat, <0.85 = steep slope

    // Organic grass/moss biome variation
    const biome = fbm2D(x * 0.04 + 5, z * 0.04 - 3, 2) * 0.5 + 0.5;
    tmpColor.copy(cMoss).lerp(cGrass, biome);

    // Higher elevation dries out toward alpine meadow
    const altBlend = Math.max(0, Math.min(1, (y - 6.5) / 6.0));
    tmpColor.lerp(cDryAlpine, altBlend * 0.55);

    // Steep slopes expose alpine granite rock!
    const slopeBlend = Math.max(0, Math.min(1, (0.91 - ny) / 0.16));
    tmpColor.lerp(cRock, slopeBlend);

    // Winding dirt/gravel trail
    const trailDist = getPineTrailDistance(x, z);
    if (trailDist < 3.4) {
      const tBlend = Math.pow(1 - trailDist / 3.4, 1.5);
      tmpColor.lerp(cTrail, tBlend * 0.85);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainPBR = createTerrainPBRMaps(30);
  const groundMat = new THREE.MeshStandardMaterial({
    map: terrainPBR.map,
    normalMap: terrainPBR.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: terrainPBR.roughnessMap,
    roughness: 0.94,
    metalness: 0.02,
    vertexColors: true,
  });
  const ground = new THREE.Mesh(geo, groundMat);
  ground.receiveShadow = true;
  scene.add(ground);

  // --- 2. Sculpted Distant Alpine Mountain Range Ring (Snow-Capped Peaks!) ---
  const ringSegs = 96;
  const mtnGeo = new THREE.CylinderGeometry(165, 195, 68, ringSegs, 14, true);
  const mPos = mtnGeo.attributes.position;
  const mColors = new Float32Array(mPos.count * 3);
  const cMtnBase = new THREE.Color('#3b4e4c');
  const cMtnRock = new THREE.Color('#5a6773');
  const cSnow = new THREE.Color('#e4eef5');

  for (let i = 0; i < mPos.count; i++) {
    const vx = mPos.getX(i);
    const vy = mPos.getY(i); // -34 to +34
    const vz = mPos.getZ(i);
    const angle = Math.atan2(vz, vx);
    const normH = (vy + 34) / 68; // 0 at base, 1 at top

    // Jagged alpine ridge profile
    const ridgeNoise =
      Math.abs(fbm2D(Math.cos(angle) * 3.2, Math.sin(angle) * 3.2, 4)) * 38 +
      Math.sin(angle * 7) * 9 +
      Math.cos(angle * 13) * 5;

    const displacedY = normH * (26 + ridgeNoise) - 8;
    const radialJitter = 1 + (1 - normH) * 0.14 + fbm2D(vx * 0.02, vz * 0.02, 2) * 0.08;
    mPos.setXYZ(i, vx * radialJitter, displacedY, vz * radialJitter);

    // Snow-line vertex colors
    const col = tmpColor.copy(cMtnBase).lerp(cMtnRock, Math.min(1, normH * 1.4));
    if (displacedY > 29) {
      col.lerp(cSnow, Math.min(1, (displacedY - 29) / 14));
    }
    mColors[i * 3] = col.r;
    mColors[i * 3 + 1] = col.g;
    mColors[i * 3 + 2] = col.b;
  }
  mtnGeo.computeVertexNormals();
  mtnGeo.setAttribute('color', new THREE.BufferAttribute(mColors, 3));
  const mtnRing = new THREE.Mesh(
    mtnGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
  );
  scene.add(mtnRing);

  // --- 3. Instanced Wild Grass Tufts & Ferns (Fast 60fps Ground Cover!) ---
  const tuftCount = 1350;
  // Crossed grass blade cluster geometry
  const bladeGeo = new THREE.ConeGeometry(0.14, 0.58, 4);
  bladeGeo.translate(0, 0.29, 0);
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x4b6832,
    roughness: 0.88,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const grassInst = new THREE.InstancedMesh(bladeGeo, grassMat, tuftCount);
  grassInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const instColor = new THREE.Color();
  let placed = 0;
  for (let attempt = 0; attempt < tuftCount * 2 && placed < tuftCount; attempt++) {
    const gx = (rand() - 0.5) * 140;
    const gz = (rand() - 0.5) * 140;
    if (getPineTrailDistance(gx, gz) < 2.8) continue; // keep trail clear

    const gy = heightFn(gx, gz);
    if (gy > 10.5) continue; // sparse grass on rocky summits

    dummy.position.set(gx, gy - 0.04, gz);
    dummy.rotation.set(
      (rand() - 0.5) * 0.28,
      rand() * Math.PI * 2,
      (rand() - 0.5) * 0.28
    );
    const s = 0.65 + rand() * 1.15;
    dummy.scale.set(s * (0.8 + rand() * 0.6), s, s * (0.8 + rand() * 0.6));
    dummy.updateMatrix();
    grassInst.setMatrixAt(placed, dummy.matrix);

    instColor.setHSL(0.24 + (rand() - 0.5) * 0.05, 0.36 + rand() * 0.14, 0.24 + rand() * 0.12);
    grassInst.setColorAt(placed, instColor);
    placed++;
  }
  grassInst.count = placed;
  grassInst.instanceMatrix.needsUpdate = true;
  if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
  scene.add(grassInst);

  // --- 4. Instanced Natural Scatter Stones & Mossy Boulders ---
  const rockPBR = createRockPBRMaps();
  const rockMat = new THREE.MeshStandardMaterial({
    map: rockPBR.map,
    normalMap: rockPBR.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.9,
    metalness: 0.05,
  });

  const smallRockGeo = new THREE.DodecahedronGeometry(0.45, 1);
  const smallRocks = new THREE.InstancedMesh(smallRockGeo, rockMat, 160);
  smallRocks.castShadow = true;
  smallRocks.receiveShadow = true;
  for (let i = 0; i < 160; i++) {
    const rx = (rand() - 0.5) * 140;
    const rz = (rand() - 0.5) * 140;
    const ry = heightFn(rx, rz);
    dummy.position.set(rx, ry + 0.08, rz);
    dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
    const sx = 0.6 + rand() * 1.6;
    const sy = 0.35 + rand() * 0.7;
    const sz = 0.6 + rand() * 1.5;
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    smallRocks.setMatrixAt(i, dummy.matrix);
  }
  smallRocks.instanceMatrix.needsUpdate = true;
  scene.add(smallRocks);

  // Major RF-occluding rocky outcrops
  const rockPositions = [
    { x: 6, z: 6, s: 3.1 },
    { x: -8, z: -4, s: 2.8 },
    { x: 16, z: -10, s: 2.7 },
    { x: -18, z: 18, s: 2.5 },
    { x: 26, z: -18, s: 2.9 },
    { x: -28, z: -26, s: 3.6 },
  ];
  rockPositions.forEach((rp, idx) => {
    // Avoid spawning a huge boulder right on top of the randomized target
    if (Math.hypot(rp.x - targetPos.x, rp.z - targetPos.z) < rp.s + 3.2) return;
    const ry = heightFn(rp.x, rp.z);
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rp.s, 2), rockMat);
    rock.position.set(rp.x, ry + rp.s * 0.35, rp.z);
    rock.scale.set(1.35, 0.75, 1.15);
    rock.rotation.set(rand() * 0.4, rand() * Math.PI, rand() * 0.4);
    rock.castShadow = true;
    rock.receiveShadow = true;
    scene.add(rock);

    obstacles.push({
      id: `rock-${idx}`,
      minX: rp.x - rp.s * 1.1,
      maxX: rp.x + rp.s * 1.1,
      minY: ry,
      maxY: ry + rp.s * 1.25,
      minZ: rp.z - rp.s * 1.0,
      maxZ: rp.z + rp.s * 1.0,
      material: 'rock',
      attenuationDb: 12,
      reflectivity: 0.25,
    });
  });

  // --- 5. Realistic Open-Source Pine Trees via @dgreenheck/ez-tree (Instanced for 60fps!) ---
  const barkPBR = createBarkPBRMaps();
  const presetDefs: Array<{ preset: string; seed: number; targetHeightM: number }> = [
    { preset: 'Pine Small', seed: 1042, targetHeightM: 7.5 },
    { preset: 'Pine Medium', seed: 2088, targetHeightM: 10.2 },
    { preset: 'Pine Medium', seed: 3199, targetHeightM: 11.4 },
    { preset: 'Pine Large', seed: 4721, targetHeightM: 13.5 },
  ];

  const prototypes = presetDefs.map((def) => {
    const tree = new Tree();
    tree.loadPreset(def.preset);
    tree.options.seed = def.seed;
    // Slightly tune down leaf/branch density slightly for crisp 60fps instancing while staying lush
    tree.generate();

    const box = new THREE.Box3().setFromObject(tree);
    const nativeH = Math.max(1, box.max.y - box.min.y);
    const normScale = def.targetHeightM / nativeH;
    return { tree, normScale, targetHeightM: def.targetHeightM };
  });

  // Collect valid tree placements across the valley
  const placementsByProto: Array<Array<{ x: number; y: number; z: number; s: number; rotY: number; tiltX: number; tiltZ: number }>> =
    prototypes.map(() => []);

  for (let i = 0; i < 118; i++) {
    const x = (rand() - 0.5) * 144;
    const z = (rand() - 0.5) * 144;
    // Keep spawn, randomized target, lookout deck, and dirt trail clear
    if (Math.hypot(x + 42, z - 42) < 8.0) continue;
    if (Math.hypot(x - targetPos.x, z - targetPos.z) < 6.0) continue;
    if (Math.hypot(x - 2, z - 2) < 7.0) continue;
    if (getPineTrailDistance(x, z) < 4.2) continue;

    const y = heightFn(x, z);
    const protoIdx = i % prototypes.length;
    const varScale = 0.82 + rand() * 0.36;
    const finalScale = prototypes[protoIdx].normScale * varScale;

    placementsByProto[protoIdx].push({
      x,
      y: y - 0.18,
      z,
      s: finalScale,
      rotY: rand() * Math.PI * 2,
      tiltX: (rand() - 0.5) * 0.05,
      tiltZ: (rand() - 0.5) * 0.05,
    });

    // Add RF foliage attenuation obstacle for taller conifers
    const treeH = prototypes[protoIdx].targetHeightM * varScale;
    if (treeH > 8.5) {
      obstacles.push({
        id: `tree-${i}`,
        minX: x - 1.5,
        maxX: x + 1.5,
        minY: y,
        maxY: y + treeH,
        minZ: z - 1.5,
        maxZ: z + 1.5,
        material: 'foliage',
        attenuationDb: 3.8,
        reflectivity: 0.05,
      });
    }
  }

  // Create InstancedMesh pairs (branches + leaves) per prototype -> only 8 draw calls for the whole forest!
  prototypes.forEach((proto, idx) => {
    const list = placementsByProto[idx];
    if (list.length === 0) return;

    const bMesh = proto.tree.branchesMesh;
    const lMesh = proto.tree.leavesMesh;

    // ez-tree's default leaf onBeforeCompile replaces <project_vertex> without USE_INSTANCING.
    // Build an InstancedMesh-compatible PBR leaf material preserving ez-tree's pine needle texture & tint.
    const srcLeafMat = lMesh.material as THREE.MeshPhongMaterial;
    const instLeafMat = new THREE.MeshStandardMaterial({
      map: srcLeafMat.map,
      color: srcLeafMat.color ? srcLeafMat.color.clone() : new THREE.Color(0xffffff),
      alphaTest: srcLeafMat.alphaTest || 0.45,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.02,
    });

    const bInst = new THREE.InstancedMesh(bMesh.geometry, bMesh.material, list.length);
    const lInst = new THREE.InstancedMesh(lMesh.geometry, instLeafMat, list.length);
    bInst.castShadow = true;
    bInst.receiveShadow = true;
    lInst.castShadow = true;
    lInst.receiveShadow = true;

    list.forEach((p, i) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.tiltX, p.rotY, p.tiltZ);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      bInst.setMatrixAt(i, dummy.matrix);
      lInst.setMatrixAt(i, dummy.matrix);
    });

    bInst.instanceMatrix.needsUpdate = true;
    lInst.instanceMatrix.needsUpdate = true;
    scene.add(bInst);
    scene.add(lInst);
  });

  // --- 6. Detailed Forestry Lookout Deck on Central Ridge ---
  const towerX = 2;
  const towerZ = 2;
  const towerY = heightFn(towerX, towerZ);
  const woodMat = new THREE.MeshStandardMaterial({
    map: barkPBR.map,
    color: 0x8b6748,
    roughness: 0.86,
  });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.3, 5.2), woodMat);
  deck.position.set(towerX, towerY + 0.55, towerZ);
  deck.castShadow = true;
  deck.receiveShadow = true;
  scene.add(deck);

  // Corner stilts + railing posts
  for (const ox of [-2.3, 2.3]) {
    for (const oz of [-2.3, 2.3]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.1, 0.18), woodMat);
      post.position.set(towerX + ox, towerY + 0.75, towerZ + oz);
      post.castShadow = true;
      scene.add(post);
    }
  }
  // Top railing bars on 3 sides (open on south approach)
  const railN = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.12, 0.12), woodMat);
  railN.position.set(towerX, towerY + 1.65, towerZ - 2.3);
  scene.add(railN);
  const railW = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 4.8), woodMat);
  railW.position.set(towerX - 2.3, towerY + 1.65, towerZ);
  scene.add(railW);
  const railE = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 4.8), woodMat);
  railE.position.set(towerX + 2.3, towerY + 1.65, towerZ);
  scene.add(railE);

  return (_dt: number, elapsedSec: number) => {
    for (const p of prototypes) {
      p.tree.update(elapsedSec);
    }
  };
}

function buildUrbanCanyon(scene: THREE.Scene, obstacles: ObstacleBox[]) {
  scene.fog = new THREE.FogExp2(0x1f2536, 0.0078);
  const sunDir = new THREE.Vector3(-70, 42, -45);
  scene.add(createSkyDome('#0d1a33', '#c8714a', '#1b1d28', sunDir, '#ffbe82'));

  const hemi = new THREE.HemisphereLight(0xffcfb3, 0x263147, 0.65);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffb47a, 2.4);
  sun.position.copy(sunDir);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  sun.shadow.camera.left = -85;
  sun.shadow.camera.right = 85;
  sun.shadow.camera.top = 85;
  sun.shadow.camera.bottom = -85;
  scene.add(sun);

  // Damp/weathered PBR asphalt street grid
  const asphaltPBR = createAsphaltPBRMaps(20);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(190, 190),
    new THREE.MeshStandardMaterial({
      map: asphaltPBR.map,
      normalMap: asphaltPBR.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: asphaltPBR.roughnessMap,
      roughness: 0.78,
      metalness: 0.12,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // Painted yellow avenue double-centerlines & crosswalks
  const yellowPaint = new THREE.MeshStandardMaterial({ color: 0xd9a026, roughness: 0.7 });
  const whitePaint = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.72 });

  for (const offset of [-0.25, 0.25]) {
    const lineNS = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 145), yellowPaint);
    lineNS.rotation.x = -Math.PI / 2;
    lineNS.position.set(offset, 0.015, 0);
    scene.add(lineNS);
  }
  for (const zCross of [-18, 12, 40]) {
    for (let x = -7; x <= 7; x += 2.2) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 3.4), whitePaint);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(x, 0.018, zCross);
      scene.add(stripe);
    }
  }

  const glass1 = createGlassFacadeTexture('#1b3a54');
  const glass2 = createGlassFacadeTexture('#203347');
  const limestone = createMasonryOfficePBRMaps('#827d75', false);
  const brick = createMasonryOfficePBRMaps('#7d4638', true);
  const concretePBR = createConcretePBRMaps(2, 2);

  const glassMat1 = new THREE.MeshStandardMaterial({
    map: glass1.map,
    normalMap: glass1.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: glass1.roughnessMap,
    metalness: 0.72,
    roughness: 0.25,
  });
  const glassMat2 = new THREE.MeshStandardMaterial({
    map: glass2.map,
    normalMap: glass2.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: glass2.roughnessMap,
    metalness: 0.76,
    roughness: 0.22,
  });
  const limestoneMat = new THREE.MeshStandardMaterial({
    map: limestone.map,
    normalMap: limestone.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: limestone.roughnessMap,
    roughness: 0.82,
    metalness: 0.14,
  });
  const brickMat = new THREE.MeshStandardMaterial({
    map: brick.map,
    normalMap: brick.normalMap,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughnessMap: brick.roughnessMap,
    roughness: 0.88,
    metalness: 0.08,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: concretePBR.map,
    normalMap: concretePBR.normalMap,
    roughnessMap: concretePBR.roughnessMap,
    roughness: 0.85,
    metalness: 0.1,
  });
  const darkStoneMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    roughness: 0.65,
    metalness: 0.25,
  });
  const trimMetalMat = new THREE.MeshStandardMaterial({
    color: 0x3b4452,
    roughness: 0.4,
    metalness: 0.75,
  });
  const lobbyGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd79e,
    emissive: 0xffb357,
    emissiveIntensity: 0.65,
    roughness: 0.2,
    metalness: 0.4,
  });
  const hvacMat = new THREE.MeshStandardMaterial({
    color: 0x525c69,
    metalness: 0.55,
    roughness: 0.48,
  });
  const aviationRedMat = new THREE.MeshStandardMaterial({
    color: 0xff2a2a,
    emissive: 0xff1e1e,
    emissiveIntensity: 3.0,
  });

  const buildings: Array<{
    x: number;
    z: number;
    w: number;
    d: number;
    h: number;
    style: 'glass1' | 'glass2' | 'limestone' | 'brick';
    setback: boolean;
    hasSpire?: boolean;
  }> = [
    { x: -24, z: 24, w: 18, d: 18, h: 36, style: 'glass1', setback: true },
    { x: 24, z: 24, w: 18, d: 18, h: 26, style: 'brick', setback: false },
    { x: -26, z: -4, w: 16, d: 16, h: 44, style: 'glass2', setback: true, hasSpire: true },
    { x: 24, z: -4, w: 18, d: 16, h: 50, style: 'glass1', setback: true, hasSpire: true },
    { x: -46, z: -26, w: 16, d: 18, h: 28, style: 'limestone', setback: false },
    { x: -4, z: -36, w: 18, d: 14, h: 40, style: 'glass2', setback: true },
    { x: 26, z: -34, w: 18, d: 18, h: 32, style: 'limestone', setback: true },
    { x: -48, z: 20, w: 14, d: 20, h: 22, style: 'brick', setback: false },
    { x: 48, z: 18, w: 14, d: 22, h: 28, style: 'glass1', setback: true },
    { x: 48, z: -18, w: 14, d: 18, h: 34, style: 'limestone', setback: true },
    { x: -48, z: -2, w: 14, d: 14, h: 30, style: 'glass2', setback: false },
  ];

  buildings.forEach((b, idx) => {
    const isGlass = b.style === 'glass1' || b.style === 'glass2';
    const facadeMat =
      b.style === 'glass1'
        ? glassMat1
        : b.style === 'glass2'
        ? glassMat2
        : b.style === 'limestone'
        ? limestoneMat
        : brickMat;

    const group = new THREE.Group();
    group.position.set(b.x, 0, b.z);

    // 1. Raised concrete sidewalk plinth
    const curb = new THREE.Mesh(
      new THREE.BoxGeometry(b.w + 3.8, 0.28, b.d + 3.8),
      concreteMat
    );
    curb.position.y = 0.14;
    curb.receiveShadow = true;
    group.add(curb);

    // 2. Architectural Ground-Floor Lobby / Retail Podium (height 4.4m)
    const podiumH = 4.4;
    const podium = new THREE.Mesh(
      new THREE.BoxGeometry(b.w + 0.35, podiumH, b.d + 0.35),
      darkStoneMat
    );
    podium.position.y = 0.28 + podiumH / 2;
    podium.castShadow = true;
    podium.receiveShadow = true;
    group.add(podium);

    // Warm glowing ground-floor storefront glass band
    const storefront = new THREE.Mesh(
      new THREE.BoxGeometry(b.w + 0.42, 2.5, b.d - 2.6),
      lobbyGlowMat
    );
    storefront.position.y = 1.9;
    group.add(storefront);

    const storefrontCross = new THREE.Mesh(
      new THREE.BoxGeometry(b.w - 2.6, 2.5, b.d + 0.42),
      lobbyGlowMat
    );
    storefrontCross.position.y = 1.9;
    group.add(storefrontCross);

    // Entrance canopy / marquee facing main boulevard (toward x=0)
    const canopySide = b.x < 0 ? 1 : -1;
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(2.0, 0.26, Math.min(7.5, b.d * 0.45)),
      trimMetalMat
    );
    canopy.position.set(canopySide * (b.w / 2 + 0.9), 3.7, 0);
    canopy.castShadow = true;
    group.add(canopy);

    // Protruding podium cornice ledge
    const podiumLedge = new THREE.Mesh(
      new THREE.BoxGeometry(b.w + 0.9, 0.42, b.d + 0.9),
      trimMetalMat
    );
    podiumLedge.position.y = 0.28 + podiumH;
    podiumLedge.castShadow = true;
    group.add(podiumLedge);

    // 3. Main Tower Shaft (+ Architectural Upper Setback on tall buildings!)
    const lowerH = b.setback ? (b.h - podiumH) * 0.64 : b.h - podiumH;
    const lowerShaft = new THREE.Mesh(
      new THREE.BoxGeometry(b.w, lowerH, b.d),
      facadeMat
    );
    lowerShaft.position.y = 0.28 + podiumH + lowerH / 2;
    lowerShaft.castShadow = true;
    lowerShaft.receiveShadow = true;
    group.add(lowerShaft);

    // 3D Structural Corner Pilasters for crisp silhouette depth
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pilaster = new THREE.Mesh(
          new THREE.BoxGeometry(0.75, lowerH + 0.2, 0.75),
          isGlass ? trimMetalMat : darkStoneMat
        );
        pilaster.position.set(
          sx * (b.w / 2 - 0.15),
          0.28 + podiumH + lowerH / 2,
          sz * (b.d / 2 - 0.15)
        );
        group.add(pilaster);
      }
    }

    // Mid-tower cornice band
    const midLedge = new THREE.Mesh(
      new THREE.BoxGeometry(b.w + 0.65, 0.45, b.d + 0.65),
      trimMetalMat
    );
    midLedge.position.y = 0.28 + podiumH + lowerH;
    group.add(midLedge);

    let topW = b.w;
    let topD = b.d;
    let roofY = 0.28 + podiumH + lowerH;

    if (b.setback) {
      const upperH = (b.h - podiumH) * 0.36;
      topW = b.w * 0.78;
      topD = b.d * 0.78;
      const upperShaft = new THREE.Mesh(
        new THREE.BoxGeometry(topW, upperH, topD),
        facadeMat
      );
      upperShaft.position.y = roofY + upperH / 2;
      upperShaft.castShadow = true;
      upperShaft.receiveShadow = true;
      group.add(upperShaft);
      roofY += upperH;
    }

    // 4. Rooftop Parapet Crown, Mechanical Penthouse, HVAC & RF Comms Mast
    const crown = new THREE.Mesh(
      new THREE.BoxGeometry(topW + 0.55, 0.7, topD + 0.55),
      trimMetalMat
    );
    crown.position.y = roofY + 0.35;
    group.add(crown);

    const penthouse = new THREE.Mesh(
      new THREE.BoxGeometry(topW * 0.42, 2.8, topD * 0.36),
      darkStoneMat
    );
    penthouse.position.set(-topW * 0.12, roofY + 1.4, -topD * 0.1);
    penthouse.castShadow = true;
    group.add(penthouse);

    const hvac = new THREE.Mesh(
      new THREE.BoxGeometry(topW * 0.26, 1.6, topD * 0.24),
      hvacMat
    );
    hvac.position.set(topW * 0.2, roofY + 0.8, topD * 0.18);
    group.add(hvac);

    if (b.hasSpire) {
      const mast = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.22, 11, 8),
        trimMetalMat
      );
      mast.position.set(0, roofY + 7.5, 0);
      group.add(mast);

      // Telecom cross-arrays + red aviation beacon
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), aviationRedMat);
      beacon.position.set(0, roofY + 13.1, 0);
      group.add(beacon);
    }

    scene.add(group);

    obstacles.push({
      id: `bldg-${idx}`,
      minX: b.x - b.w / 2 - 0.3,
      maxX: b.x + b.w / 2 + 0.3,
      minY: 0,
      maxY: b.h,
      minZ: b.z - b.d / 2 - 0.3,
      maxZ: b.z + b.d / 2 + 0.3,
      material: isGlass ? 'glass' : 'concrete',
      attenuationDb: isGlass ? 18 : 22,
      reflectivity: isGlass ? 0.85 : 0.45,
    });
  });

  // Parked vehicles along the boulevard curb for realistic urban scale
  const carColors = [0x1e293b, 0x334155, 0x7f1d1d, 0x1e3a5f, 0x475569];
  const carSpots = [
    { x: -8.2, z: 30, rot: 0 },
    { x: 8.2, z: 18, rot: Math.PI },
    { x: -8.2, z: -8, rot: 0 },
    { x: 8.2, z: -24, rot: Math.PI },
  ];
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.9 });
  const windshieldMat = new THREE.MeshStandardMaterial({
    color: 0x172636,
    metalness: 0.8,
    roughness: 0.15,
  });

  carSpots.forEach((spot, idx) => {
    const car = new THREE.Group();
    car.position.set(spot.x, 0, spot.z);
    car.rotation.y = spot.rot;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: carColors[idx % carColors.length],
      metalness: 0.65,
      roughness: 0.32,
    });
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 4.3), bodyMat);
    chassis.position.y = 0.62;
    chassis.castShadow = true;
    car.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.62, 2.2), windshieldMat);
    cabin.position.set(0, 1.24, -0.2);
    cabin.castShadow = true;
    car.add(cabin);

    for (const wx of [-0.92, 0.92]) {
      for (const wz of [-1.3, 1.3]) {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.32, 0.22, 10),
          wheelMat
        );
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.32, wz);
        car.add(wheel);
      }
    }
    scene.add(car);
  });

  // Streetlamps with subtle warm pools along main avenue
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x333a45, metalness: 0.7, roughness: 0.4 });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffd28a,
    emissive: 0xffaa44,
    emissiveIntensity: 2.8,
  });

  for (let z = -42; z <= 42; z += 21) {
    for (const side of [-10, 10]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 6.4, 8), poleMat);
      pole.position.set(side, 3.2, z);
      scene.add(pole);

      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.2, 0.35), bulbMat);
      lamp.position.set(side - Math.sign(side) * 0.45, 6.3, z);
      scene.add(lamp);
    }
  }
}

function buildPortIronclad(
  scene: THREE.Scene,
  obstacles: ObstacleBox[]
): (dt: number, elapsedSec: number) => void {
  scene.fog = new THREE.FogExp2(0x16202b, 0.0082);
  const moonDir = new THREE.Vector3(50, 58, -42);
  scene.add(createSkyDome('#0b1522', '#394d60', '#0e1318', moonDir, '#b8d8f5'));

  const hemi = new THREE.HemisphereLight(0x8fa8c2, 0x1e252e, 0.72);
  scene.add(hemi);

  const moonSun = new THREE.DirectionalLight(0xc2dcf5, 1.75);
  moonSun.position.copy(moonDir);
  moonSun.castShadow = true;
  moonSun.shadow.mapSize.set(2048, 2048);
  moonSun.shadow.bias = -0.0005;
  moonSun.shadow.camera.left = -85;
  moonSun.shadow.camera.right = 85;
  moonSun.shadow.camera.top = 85;
  moonSun.shadow.camera.bottom = -85;
  scene.add(moonSun);

  // Industrial PBR concrete tarmac with normal & oil-stained roughness maps
  const tarmacPBR = createConcretePBRMaps(22, 22);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(180, 150),
    new THREE.MeshStandardMaterial({
      map: tarmacPBR.map,
      normalMap: tarmacPBR.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: tarmacPBR.roughnessMap,
      color: 0x82888f,
      roughness: 0.85,
      metalness: 0.1,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.z = 10;
  ground.receiveShadow = true;
  scene.add(ground);

  // Concrete seawall edge & steel mooring bollards along harbor quay (z = -65)
  const seawall = new THREE.Mesh(
    new THREE.BoxGeometry(180, 1.6, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x525860, roughness: 0.88 })
  );
  seawall.position.set(0, -0.4, -65);
  scene.add(seawall);

  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xd97706, metalness: 0.6, roughness: 0.45 });
  for (let x = -60; x <= 60; x += 20) {
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.8, 10), bollardMat);
    bollard.position.set(x, 0.4, -64.4);
    scene.add(bollard);
  }

  // Animated normal-mapped harbor water
  const waterNormal = createWaterNormalMap(18);
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(380, 150),
    new THREE.MeshStandardMaterial({
      color: 0x0d263d,
      normalMap: waterNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.16,
      metalness: 0.78,
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, -0.6, -140);
  scene.add(water);

  // Shipping containers
  const colors = ['#9b2c2c', '#1e4a7a', '#2c5e3f', '#b45309', '#374151'];
  const containerMats = colors.map((hex) => {
    const tex = createCorrugatedMetalTexture(hex);
    return new THREE.MeshStandardMaterial({
      map: tex.map,
      bumpMap: tex.bumpMap,
      bumpScale: 0.14,
      roughness: 0.52,
      metalness: 0.68,
    });
  });

  const containers: Array<{ x: number; z: number; rotY: number; stacks: number; colorIdx: number }> = [
    { x: -16, z: 18, rotY: 0, stacks: 2, colorIdx: 0 },
    { x: -16, z: 2, rotY: 0, stacks: 3, colorIdx: 1 },
    { x: -16, z: -14, rotY: 0, stacks: 2, colorIdx: 2 },
    { x: 4, z: 18, rotY: 0, stacks: 2, colorIdx: 3 },
    { x: 4, z: -2, rotY: 0, stacks: 3, colorIdx: 4 },
    { x: 4, z: -20, rotY: 0, stacks: 2, colorIdx: 0 },
    { x: -36, z: 12, rotY: Math.PI / 2, stacks: 2, colorIdx: 1 },
    { x: -36, z: -8, rotY: Math.PI / 2, stacks: 2, colorIdx: 3 },
    { x: -24, z: -34, rotY: Math.PI / 2, stacks: 2, colorIdx: 2 },
    { x: 24, z: 8, rotY: 0, stacks: 2, colorIdx: 4 },
    { x: 24, z: -10, rotY: 0, stacks: 2, colorIdx: 1 },
    { x: 34, z: 26, rotY: Math.PI / 2, stacks: 1, colorIdx: 0 },
  ];

  const cLen = 12;
  const cWid = 3.2;
  const cHgt = 3.0;

  containers.forEach((c, idx) => {
    for (let s = 0; s < c.stacks; s++) {
      const mat = containerMats[(c.colorIdx + s) % containerMats.length];
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(cWid, cHgt, cLen), mat);
      mesh.position.set(c.x, cHgt * 0.5 + s * cHgt, c.z);
      mesh.rotation.y = c.rotY;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }

    const halfX = c.rotY === 0 ? cWid / 2 : cLen / 2;
    const halfZ = c.rotY === 0 ? cLen / 2 : cWid / 2;
    obstacles.push({
      id: `container-${idx}`,
      minX: c.x - halfX,
      maxX: c.x + halfX,
      minY: 0,
      maxY: c.stacks * cHgt,
      minZ: c.z - halfZ,
      maxZ: c.z + halfZ,
      material: 'metal',
      attenuationDb: 26,
      reflectivity: 0.92,
    });
  });

  // High-voltage transformer substation
  const subMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.75, roughness: 0.4 });
  const sub = new THREE.Mesh(new THREE.BoxGeometry(7, 4.5, 5), subMat);
  sub.position.set(18, 2.25, -24);
  sub.castShadow = true;
  scene.add(sub);

  const hazardLight = new THREE.PointLight(0x38bdf8, 4.5, 26);
  hazardLight.position.set(18, 6.2, -24);
  scene.add(hazardLight);

  // Towering harbor gantry crane
  const craneMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.55, metalness: 0.55 });
  const leg1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 28, 1.4), craneMat);
  leg1.position.set(-10, 14, -52);
  scene.add(leg1);
  const leg2 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 28, 1.4), craneMat);
  leg2.position.set(10, 14, -52);
  scene.add(leg2);
  const boom = new THREE.Mesh(new THREE.BoxGeometry(44, 1.8, 2.4), craneMat);
  boom.position.set(0, 26, -52);
  scene.add(boom);

  return (dt: number) => {
    waterNormal.offset.x += dt * 0.035;
    waterNormal.offset.y += dt * 0.018;
  };
}
