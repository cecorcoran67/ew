export type EnvironmentId = 'pine-ridge' | 'urban-canyon' | 'port-ironclad';

export type AntennaType = 'omni' | 'yagi';

export type Polarization = 'vertical' | 'horizontal';

export type ModulationType =
  | 'CW'
  | 'FM'
  | 'BURST_PTT'
  | 'FHSS'
  | 'EMI_NOISE'
  | 'WIDEBAND';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface EmitterConfig {
  id: string;
  name: string;
  isTarget: boolean;
  position: Vec3;
  frequencyMHz: number;
  bandwidthMHz: number;
  powerDbm: number;
  polarization: Polarization;
  modulation: ModulationType;
  /** Duty cycle ON duration in seconds (0 = continuous) */
  dutyOnSec?: number;
  /** Duty cycle OFF duration in seconds */
  dutyOffSec?: number;
  /** Phase offset in seconds */
  dutyPhaseSec?: number;
  /** Hop channels in MHz for FHSS */
  hopChannelsMHz?: number[];
  hopIntervalSec?: number;
  description: string;
  clue?: string;
}

export interface MissionConfig {
  id: string;
  codename: string;
  subtitle: string;
  environmentId: EnvironmentId;
  difficulty: 'RECRUIT' | 'OPERATOR' | 'SPECIALIST';
  briefing: string;
  intelHint: string;
  learningObjectives: string[];
  bandMinMHz: number;
  bandMaxMHz: number;
  initialCenterMHz: number;
  spanMHz: number;
  ambientNoiseDbm: number;
  emitters: EmitterConfig[];
  spawnPos: Vec3;
  spawnYaw: number;
  parTimeSec: number;
  mapBounds: number; // half-size of playable area in meters
}

export interface ReceiverState {
  centerFreqMHz: number;
  spanMHz: number;
  gainDb: number; // -20 to +40
  antenna: AntennaType;
  polarization: Polarization;
  audioEnabled: boolean;
  rfVisionEnabled: boolean;
}

export interface LineOfBearing {
  id: string;
  origin: Vec2;
  headingRad: number; // 0 = -Z (North), PI/2 = +X (East)
  strengthDbm: number;
  tunedFreqMHz: number;
  timestampSec: number;
}

export interface TriangulationFix {
  x: number;
  z: number;
  errorRadiusM: number;
  confidence: number; // 0 to 1
}

export interface RFRayDebug {
  from: Vec3;
  to: Vec3;
  bouncePoint?: Vec3;
  strengthDbm: number;
  isMultipath: boolean;
  isOccluded: boolean;
  isTarget: boolean;
}

export interface RFMeasurement {
  spectrumBins: Float32Array;
  tunedDbm: number;
  rawTargetDbm: number;
  noiseFloorDbm: number;
  snrDb: number;
  isClipping: boolean;
  targetActive: boolean;
  targetCurrentFreqMHz: number;
  dominantModulation: ModulationType | null;
  dominantEmitterId: string | null;
  isMultipathDominant: boolean;
  distanceToTargetM: number;
  canTagTarget: boolean;
  rays: RFRayDebug[];
}

export interface MissionResult {
  missionId: string;
  score: number;
  grade: 'S' | 'A' | 'B' | 'C';
  xpEarned: number;
  elapsedSec: number;
  lobsPlotted: number;
  triangulationErrorM: number | null;
  clippingRatio: number;
  usedRfVision: boolean;
  classificationCorrect: boolean;
  walkPath: Vec2[];
  lobs: LineOfBearing[];
  fix: TriangulationFix | null;
  targetPos: Vec3;
}

export interface ObstacleBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  material: 'concrete' | 'glass' | 'metal' | 'foliage' | 'rock';
  attenuationDb: number;
  reflectivity: number; // 0 to 1 (glass/metal high)
}
