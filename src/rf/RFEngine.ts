import {
  EmitterConfig,
  LineOfBearing,
  MissionConfig,
  ModulationType,
  ObstacleBox,
  ReceiverState,
  RFMeasurement,
  RFRayDebug,
  TriangulationFix,
  Vec3,
} from '../types/ew';

const SPECTRUM_BINS = 256;

/**
 * Ray-AABB intersection test (slab method). Returns hit distance t in [0, maxDist] or null.
 */
function intersectRayAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  box: ObstacleBox
): number | null {
  let tmin = 0.001;
  let tmax = maxDist - 0.001;

  if (Math.abs(dx) < 1e-6) {
    if (ox < box.minX || ox > box.maxX) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (box.minX - ox) * invD;
    let t2 = (box.maxX - ox) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-6) {
    if (oy < box.minY || oy > box.maxY) return null;
  } else {
    const invD = 1 / dy;
    let t1 = (box.minY - oy) * invD;
    let t2 = (box.maxY - oy) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dz) < 1e-6) {
    if (oz < box.minZ || oz > box.maxZ) return null;
  } else {
    const invD = 1 / dz;
    let t1 = (box.minZ - oz) * invD;
    let t2 = (box.maxZ - oz) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin;
}

export class RFEngine {
  private spectrumBins = new Float32Array(SPECTRUM_BINS);
  private terrainHeightFn: (x: number, z: number) => number = () => 0;
  private obstacles: ObstacleBox[] = [];

  public setEnvironment(
    obstacles: ObstacleBox[],
    terrainHeightFn: (x: number, z: number) => number
  ) {
    this.obstacles = obstacles;
    this.terrainHeightFn = terrainHeightFn;
  }

  /**
   * Compute directional gain (in dB) of the player's antenna toward an incoming ray direction.
   * headingRad: 0 = -Z, +PI/2 = +X
   */
  private computeAntennaGainDb(
    antenna: 'omni' | 'yagi',
    playerForward: Vec3,
    incomingFromEmitter: Vec3
  ): number {
    if (antenna === 'omni') {
      return 0; // 0 dBi baseline
    }
    // Yagi: strong main lobe (~+11 dBi), side/back nulls (~-16 dB)
    const dot =
      playerForward.x * incomingFromEmitter.x +
      playerForward.y * incomingFromEmitter.y +
      playerForward.z * incomingFromEmitter.z;
    const clamped = Math.max(-1, Math.min(1, dot));
    const angle = Math.acos(clamped); // 0 to PI

    // Main lobe cosine^5 + slight back lobe
    if (angle < Math.PI * 0.55) {
      const mainLobe = Math.pow(Math.max(0, Math.cos(angle * 1.15)), 4.5);
      return -15 + 26 * mainLobe; // -15 dB at sides, +11 dB dead-on
    }
    // Slight back lobe at 180 deg
    const backLobe = Math.pow(Math.max(0, Math.cos(Math.PI - angle)), 6);
    return -16 + 5 * backLobe;
  }

  private getEmitterInstantState(
    emitter: EmitterConfig,
    timeSec: number
  ): { active: boolean; freqMHz: number } {
    // Duty cycle check
    if (emitter.dutyOnSec && emitter.dutyOffSec) {
      const period = emitter.dutyOnSec + emitter.dutyOffSec;
      const phase = (timeSec + (emitter.dutyPhaseSec ?? 0)) % period;
      if (phase > emitter.dutyOnSec) {
        return { active: false, freqMHz: emitter.frequencyMHz };
      }
    }

    // FHSS hop check
    if (
      emitter.modulation === 'FHSS' &&
      emitter.hopChannelsMHz &&
      emitter.hopChannelsMHz.length > 0
    ) {
      const interval = emitter.hopIntervalSec ?? 1.5;
      const idx = Math.floor(timeSec / interval) % emitter.hopChannelsMHz.length;
      return { active: true, freqMHz: emitter.hopChannelsMHz[idx] };
    }

    return { active: true, freqMHz: emitter.frequencyMHz };
  }

  /**
   * Compute occlusion loss (in dB) along segment from A to B across obstacles and terrain.
   */
  private computePathOcclusionDb(a: Vec3, b: Vec3): { lossDb: number; occluded: boolean } {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.5) return { lossDb: 0, occluded: false };

    const ux = dx / dist;
    const uy = dy / dist;
    const uz = dz / dist;

    let lossDb = 0;
    let occluded = false;

    for (let i = 0; i < this.obstacles.length; i++) {
      const box = this.obstacles[i];
      const hit = intersectRayAABB(a.x, a.y, a.z, ux, uy, uz, dist, box);
      if (hit !== null) {
        lossDb += box.attenuationDb;
        occluded = true;
      }
    }

    // Terrain ridge occlusion sampling (8 points along ray)
    const steps = 8;
    let terrainHits = 0;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      const pz = a.z + dz * t;
      const groundY = this.terrainHeightFn(px, pz);
      if (groundY > py + 0.35) {
        terrainHits++;
      }
    }
    if (terrainHits > 0) {
      lossDb += Math.min(26, terrainHits * 6.5);
      occluded = true;
    }

    return { lossDb: Math.min(42, lossDb), occluded };
  }

  /**
   * Evaluate direct + up to 2 multipath reflections for an emitter.
   */
  private evaluateEmitterReception(
    emitter: EmitterConfig,
    freqMHz: number,
    playerPos: Vec3,
    playerForward: Vec3,
    receiver: ReceiverState
  ): {
    totalDbm: number;
    directDbm: number;
    bestMultipathDbm: number;
    rays: RFRayDebug[];
  } {
    const rays: RFRayDebug[] = [];
    const ex = emitter.position.x;
    const ey = emitter.position.y;
    const ez = emitter.position.z;

    const dx = ex - playerPos.x;
    const dy = ey - playerPos.y;
    const dz = ez - playerPos.z;
    const dist = Math.max(1.2, Math.hypot(dx, dy, dz));

    // Simplified game-scaled FSPL so 5m..100m feels dynamic and readable
    const freqFactor = 20 * Math.log10(freqMHz / 100);
    const fsplDb = 36 + 22 * Math.log10(dist) + freqFactor * 0.45;

    const { lossDb: occLoss, occluded } = this.computePathOcclusionDb(
      playerPos,
      emitter.position
    );

    const dirToEmitter: Vec3 = { x: dx / dist, y: dy / dist, z: dz / dist };
    const antGainDb = this.computeAntennaGainDb(
      receiver.antenna,
      playerForward,
      dirToEmitter
    );

    // Polarization mismatch penalty (crucial for Op Ironclad!)
    const polLossDb =
      emitter.polarization === receiver.polarization ? 0 : 16.5;

    const directDbm =
      emitter.powerDbm - fsplDb - occLoss + antGainDb - polLossDb;

    rays.push({
      from: emitter.position,
      to: playerPos,
      strengthDbm: directDbm,
      isMultipath: false,
      isOccluded: occluded,
      isTarget: emitter.isTarget,
    });

    // Compute multipath reflections off nearby reflective glass/metal facades
    let bestMultipathDbm = -140;
    let linearSum = Math.pow(10, directDbm / 10);

    if (emitter.isTarget) {
      let bounceCount = 0;
      for (let i = 0; i < this.obstacles.length && bounceCount < 3; i++) {
        const box = this.obstacles[i];
        if (box.reflectivity < 0.45) continue;

        // Pick closest face center facing player/emitter midpoint
        const cx = (box.minX + box.maxX) * 0.5;
        const cz = (box.minZ + box.maxZ) * 0.5;
        const cy = Math.min(box.maxY - 1.5, Math.max(box.minY + 2.0, playerPos.y + 1.5));

        const midX = (playerPos.x + ex) * 0.5;
        const midZ = (playerPos.z + ez) * 0.5;
        const distToMid = Math.hypot(cx - midX, cz - midZ);
        if (distToMid > 48 || distToMid < 4) continue;

        // Compute surface point on box closest to midpoint
        const bx = Math.max(box.minX, Math.min(box.maxX, midX));
        const bz = Math.max(box.minZ, Math.min(box.maxZ, midZ));
        const bouncePt: Vec3 = { x: bx, y: cy, z: bz };

        const d1 = Math.hypot(ex - bx, ey - cy, ez - bz);
        const d2 = Math.hypot(playerPos.x - bx, playerPos.y - cy, playerPos.z - bz);
        if (d1 < 3 || d2 < 3) continue;

        const totalBounceDist = d1 + d2;
        const bounceFspl = 36 + 22 * Math.log10(totalBounceDist) + freqFactor * 0.45;
        const reflLossDb = 7 + (1 - box.reflectivity) * 14;

        const dirToBounce: Vec3 = {
          x: (bx - playerPos.x) / d2,
          y: (cy - playerPos.y) / d2,
          z: (bz - playerPos.z) / d2,
        };
        const bounceAntGain = this.computeAntennaGainDb(
          receiver.antenna,
          playerForward,
          dirToBounce
        );

        // Multipath slightly depolarizes signal
        const bouncePolLoss = polLossDb * 0.65;
        const bounceDbm =
          emitter.powerDbm -
          bounceFspl -
          reflLossDb +
          bounceAntGain -
          bouncePolLoss;

        if (bounceDbm > -112) {
          linearSum += Math.pow(10, bounceDbm / 10);
          if (bounceDbm > bestMultipathDbm) {
            bestMultipathDbm = bounceDbm;
          }
          rays.push({
            from: emitter.position,
            to: playerPos,
            bouncePoint: bouncePt,
            strengthDbm: bounceDbm,
            isMultipath: true,
            isOccluded: false,
            isTarget: true,
          });
          bounceCount++;
        }
      }
    }

    const totalDbm = 10 * Math.log10(Math.max(1e-15, linearSum));
    return { totalDbm, directDbm, bestMultipathDbm, rays };
  }

  public sample(
    mission: MissionConfig,
    playerPos: Vec3,
    playerForward: Vec3,
    receiver: ReceiverState,
    timeSec: number
  ): RFMeasurement {
    const startFreq = receiver.centerFreqMHz - receiver.spanMHz * 0.5;
    const binWidth = receiver.spanMHz / SPECTRUM_BINS;

    // Base thermal + ambient noise floor shifted by gain
    const baseNoise = mission.ambientNoiseDbm + receiver.gainDb * 0.45;

    for (let i = 0; i < SPECTRUM_BINS; i++) {
      // Pseudo-random Gaussian-ish noise jitter
      const n =
        (Math.random() + Math.random() + Math.random() - 1.5) * 3.4;
      this.spectrumBins[i] = baseNoise + n;
    }

    let dominantEmitterId: string | null = null;
    let dominantModulation: ModulationType | null = null;
    let strongestAtCenterDbm = -140;
    let targetActive = false;
    let targetCurrentFreqMHz = 0;
    let rawTargetDbm = -140;
    let isMultipathDominant = false;
    let distanceToTargetM = 999;
    const allRays: RFRayDebug[] = [];

    for (const emitter of mission.emitters) {
      const { active, freqMHz } = this.getEmitterInstantState(emitter, timeSec);
      if (emitter.isTarget) {
        targetActive = active;
        targetCurrentFreqMHz = freqMHz;
        distanceToTargetM = Math.hypot(
          emitter.position.x - playerPos.x,
          emitter.position.z - playerPos.z
        );
      }
      if (!active) continue;

      const reception = this.evaluateEmitterReception(
        emitter,
        freqMHz,
        playerPos,
        playerForward,
        receiver
      );
      if (emitter.isTarget) {
        rawTargetDbm = reception.totalDbm;
        isMultipathDominant =
          reception.bestMultipathDbm > reception.directDbm + 2.0;
        allRays.push(...reception.rays);
      }

      const gainedDbm = reception.totalDbm + receiver.gainDb;

      // Paint emitter spectral shape into spectrum bins
      const sigma = Math.max(binWidth * 1.1, emitter.bandwidthMHz * 0.42);
      const centerBin = (freqMHz - startFreq) / binWidth;
      const radiusBins = Math.ceil((sigma * 4.5) / binWidth);
      const bMin = Math.max(0, Math.floor(centerBin - radiusBins));
      const bMax = Math.min(SPECTRUM_BINS - 1, Math.ceil(centerBin + radiusBins));

      for (let b = bMin; b <= bMax; b++) {
        const binFreq = startFreq + (b + 0.5) * binWidth;
        const df = binFreq - freqMHz;

        let shapeDb = 0;
        if (emitter.modulation === 'WIDEBAND') {
          // Flat-top OFDM-like block
          const halfBw = emitter.bandwidthMHz * 0.5;
          shapeDb =
            Math.abs(df) <= halfBw
              ? (Math.random() - 0.5) * 2.5
              : -24 * Math.pow((Math.abs(df) - halfBw) / (halfBw * 0.35 + 0.1), 2);
        } else if (emitter.modulation === 'EMI_NOISE') {
          // Jagged broadband hash
          const halfBw = emitter.bandwidthMHz * 0.5;
          const norm = df / (halfBw + 0.1);
          shapeDb = -6 * norm * norm + (Math.random() - 0.5) * 9.0;
        } else {
          // Gaussian carrier peak with slight modulation shimmer
          shapeDb =
            -12 * Math.pow(df / sigma, 2) +
            (emitter.modulation === 'CW' ? Math.sin(timeSec * 14) * 0.8 : (Math.random() - 0.5) * 2.2);
        }

        const sigAtBin = gainedDbm + shapeDb;
        // Power addition in linear space
        const curLin = Math.pow(10, this.spectrumBins[b] / 10);
        const addLin = Math.pow(10, sigAtBin / 10);
        this.spectrumBins[b] = 10 * Math.log10(curLin + addLin);
      }

      // Check if player is tuned near this emitter
      const tuneTolerance = Math.max(0.55, emitter.bandwidthMHz * 0.75);
      if (Math.abs(freqMHz - receiver.centerFreqMHz) <= tuneTolerance) {
        if (gainedDbm > strongestAtCenterDbm) {
          strongestAtCenterDbm = gainedDbm;
          dominantEmitterId = emitter.id;
          dominantModulation = emitter.modulation;
        }
      }
    }

    // Check ADC clipping / saturation (if gain too high, ceiling clamps at -20 dBm + noise floor rises!)
    let isClipping = false;
    const clipCeiling = -20;
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      if (this.spectrumBins[i] > clipCeiling) {
        isClipping = true;
        this.spectrumBins[i] = clipCeiling - Math.random() * 1.5;
      }
    }
    if (isClipping) {
      // Intermodulation distortion raises noise floor across whole band
      for (let i = 0; i < SPECTRUM_BINS; i++) {
        this.spectrumBins[i] = Math.min(
          clipCeiling,
          this.spectrumBins[i] + 8 + Math.random() * 4
        );
      }
    }

    // Tuned power is average of center 3 bins
    const mid = Math.floor(SPECTRUM_BINS / 2);
    const tunedDbm =
      (this.spectrumBins[mid - 1] +
        this.spectrumBins[mid] +
        this.spectrumBins[mid + 1]) /
      3;

    const snrDb = Math.max(0, tunedDbm - baseNoise);
    const canTagTarget = distanceToTargetM <= 9.5;

    return {
      spectrumBins: this.spectrumBins,
      tunedDbm,
      rawTargetDbm,
      noiseFloorDbm: baseNoise,
      snrDb,
      isClipping,
      targetActive,
      targetCurrentFreqMHz,
      dominantModulation: snrDb > 4 ? dominantModulation : null,
      dominantEmitterId: snrDb > 4 ? dominantEmitterId : null,
      isMultipathDominant,
      distanceToTargetM,
      canTagTarget,
      rays: allRays,
    };
  }
}

/**
 * Compute least-squares triangulation intersection from 2+ Lines of Bearing.
 * headingRad: 0 = -Z, PI/2 = +X  => dir = (sin(h), -cos(h))
 */
export function computeTriangulationFix(
  lobs: LineOfBearing[]
): TriangulationFix | null {
  if (lobs.length < 2) return null;

  let a11 = 0;
  let a12 = 0;
  let a22 = 0;
  let b1 = 0;
  let b2 = 0;

  for (const lob of lobs) {
    const dx = Math.sin(lob.headingRad);
    const dz = -Math.cos(lob.headingRad);
    // Normal vector to ray: (-dz, dx)
    const nx = -dz;
    const nz = dx;
    const weight = Math.max(0.25, Math.min(2.0, (lob.strengthDbm + 100) / 30));

    a11 += weight * nx * nx;
    a12 += weight * nx * nz;
    a22 += weight * nz * nz;

    const c = nx * lob.origin.x + nz * lob.origin.z;
    b1 += weight * nx * c;
    b2 += weight * nz * c;
  }

  const det = a11 * a22 - a12 * a12;
  if (Math.abs(det) < 1e-4) return null; // nearly parallel rays

  const x = (a22 * b1 - a12 * b2) / det;
  const z = (-a12 * b1 + a11 * b2) / det;

  // Reject fixes wildly outside map
  if (Math.hypot(x, z) > 150) return null;

  // Compute RMS perpendicular error distance
  let errSum = 0;
  for (const lob of lobs) {
    const dx = Math.sin(lob.headingRad);
    const dz = -Math.cos(lob.headingRad);
    const nx = -dz;
    const nz = dx;
    const d = Math.abs(nx * (x - lob.origin.x) + nz * (z - lob.origin.z));
    errSum += d * d;
  }
  const rmsErr = Math.sqrt(errSum / lobs.length);
  const errorRadiusM = Math.max(2.5, Math.min(24, rmsErr + 6 / Math.sqrt(lobs.length)));
  const confidence = Math.max(0.15, Math.min(0.98, 1 - errorRadiusM / 28));

  return { x, z, errorRadiusM, confidence };
}
