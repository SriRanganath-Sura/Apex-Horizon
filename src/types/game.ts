export type GameScreen =
  | 'title'
  | 'playing'
  | 'paused'
  | 'garage'
  | 'settings'
  | 'leaderboard'
  | 'multiplayer'
  | 'gameover';

export type TrackId = 'neon-bay' | 'alpine-pass' | 'desert-circuit';

export type WeatherId = 'day' | 'sunset' | 'night' | 'rain';

export type RimStyle = 'split-spoke' | 'turbo-fan' | 'mesh-gt' | 'blade-5';

export type SpoilerStyle = 'none' | 'ducktail' | 'gt-wing' | 'hyper-aero';

export type PaintFinish = 'metallic' | 'matte' | 'pearl';

export type CameraMode = 'chase' | 'hood' | 'bumper';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CarVisuals {
  paintColor: string;
  accentColor: string;
  finish: PaintFinish;
  rimStyle: RimStyle;
  rimColor: string;
  caliperColor: string;
  spoiler: SpoilerStyle;
  windowTint: number; // 0..1
}

export interface CarTuning {
  /** 0..1: 0 = short acceleration gears, 1 = tall top-speed gears */
  gearRatio: number;
  /** 0..1: 0 = soft forgiving roll, 1 = stiff track response */
  suspensionStiffness: number;
  /** 0..1: 0 = low pressure max grip, 1 = high pressure loose drift */
  tirePressure: number;
  /** 0..1: 0 = rear-biased oversteer braking, 1 = front-biased stable braking */
  brakeBias: number;
  /** 0..1: 0 = small fast-refill boost, 1 = massive long-burn tank */
  nitroCapacity: number;
}

export interface CarConfig {
  id: string;
  name: string;
  visuals: CarVisuals;
  tuning: CarTuning;
}

export interface DerivedCarPhysics {
  maxSpeed: number; // m/s
  accelForce: number; // m/s^2
  brakeForce: number; // m/s^2
  gripLat: number; // lateral friction coeff
  gripLong: number; // longitudinal friction coeff
  turnRate: number; // rad/s base yaw authority
  driftFactor: number; // rear slip factor when drifting
  nitroMax: number; // seconds / units (0..100+ normalized)
  nitroPower: number; // extra accel m/s^2
  nitroRechargeRate: number; // per second while drifting
  nitroDrainRate: number; // per second while boosting
  suspensionFreq: number; // spring stiffness for body roll/pitch
  suspensionDamp: number;
  brakeBiasFront: number; // 0.35..0.75
  /** 0..100 UI ratings */
  ratings: {
    topSpeed: number;
    acceleration: number;
    handling: number;
    braking: number;
    nitro: number;
  };
}

export interface GraphicsSettings {
  quality: GraphicsQuality;
  resolutionScale: number; // 0.6..1.5
  shadows: boolean;
  particles: boolean;
  reflections: boolean;
  antialiasing: boolean;
  masterVolume: number; // 0..1
  sfxVolume: number; // 0..1
  speedUnit: 'kmh' | 'mph';
}

export interface TrackControlPoint {
  x: number;
  y: number;
  z: number;
  width: number; // full road width in meters
  bank?: number; // banking angle in radians
}

export interface TrackDefinition {
  id: TrackId;
  name: string;
  region: string;
  description: string;
  defaultWeather: WeatherId;
  laps: number;
  surfaceColor: string;
  curbColorA: string;
  curbColorB: string;
  accentColor: string;
  controlPoints: TrackControlPoint[];
  checkpointCount: number;
  /** Benchmark lap time for leaderboard seeding (ms) */
  parLapMs: number;
  /** Length estimate in km (displayed on selector) */
  distanceLabel: string;
}

export interface TrackSample {
  s: number; // arc length from start
  t: number; // normalized [0..1)
  pos: Vec3;
  tangent: Vec3;
  normal: Vec3; // up vector
  right: Vec3; // lateral right vector
  width: number; // road width at sample
  bank: number; // roll angle radians
  curvature: number; // signed turn curvature
}

export interface TrackLookupResult {
  index: number;
  sample: TrackSample;
  lateralOffset: number; // signed distance from centerline (+right, -left)
  distanceSq: number;
  progress: number; // 0..1 normalized arc length
}

export interface InputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
  nitro: boolean;
  reset: boolean;
}

export interface VehicleState {
  id: string;
  name: string;
  isPlayer: boolean;
  color: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  speed: number; // signed forward speed m/s
  heading: number; // yaw radians (0 = +Z, or atan2(dx, dz))
  angularVel: number;
  steerAngle: number; // visual wheel angle rad
  wheelSpin: number; // wheel rotation rad
  driftSlip: number; // 0..1 normalized lateral slip intensity
  isDrifting: boolean;
  isBraking: boolean;
  isNitro: boolean;
  nitro: number; // 0..nitroMax
  gear: number; // 1..6 or -1 reverse
  rpm: number; // 0..1 normalized
  pitch: number; // suspension pitch rad (+dive forward, -squat back)
  roll: number; // suspension roll rad
  pitchVel: number;
  rollVel: number;
  trackIndex: number; // last closest sample hint
  lateralOffset: number;
  trackProgress: number; // 0..1
  lap: number; // 1-based current lap
  checkpointIndex: number; // highest validated checkpoint in current lap (0..checkpointCount-1)
  checkpointsPassed: number; // total passed this lap
  totalProgress: number; // (lap - 1) + progress
  finished: boolean;
  finishTimeMs: number;
  lapStartTimeMs: number;
  bestLapMs: number;
  lapTimesMs: number[];
  wrongWay: boolean;
  driftScore: number;
  driftCombo: number;
  driftComboTimer: number;
  topSpeedKmh: number;
  hitFlash: number; // collision shake/flash timer
}

export interface AIProfile {
  skill: number; // 0.85..1.05
  aggression: number; // 0..1
  preferredLane: number; // -0.5..0.5 of half-width
  laneTimer: number;
  personality: 'apex' | 'brawler' | 'sprinter';
}

export interface GhostFrame {
  t: number; // elapsed lap ms
  x: number;
  y: number;
  z: number;
  h: number; // heading
}

export interface LeaderboardEntry {
  id: string;
  playerName: string;
  trackId: TrackId;
  weatherId: WeatherId;
  carName: string;
  totalTimeMs: number;
  bestLapMs: number;
  topSpeedKmh: number;
  driftScore: number;
  createdAt: string;
  isGhostAvailable?: boolean;
  isLocal?: boolean;
}

export interface PlayerProfile {
  id: string;
  name: string;
  activeCarId: string;
  cars: CarConfig[];
  personalBests: Partial<Record<TrackId, number>>;
  totalRaces: number;
  wins: number;
  updatedAt: string;
}

export interface RaceHudSnapshot {
  screen: GameScreen;
  trackId: TrackId;
  weatherId: WeatherId;
  speedKmh: number;
  speedMph: number;
  gear: number;
  rpm: number;
  nitroRatio: number; // 0..1
  isNitro: boolean;
  isDrifting: boolean;
  driftCombo: number;
  driftScore: number;
  position: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  raceTimeMs: number;
  currentLapMs: number;
  bestLapMs: number;
  countdown: number; // 3..0 (0 = GO / active)
  wrongWay: boolean;
  checkpointFlash: number; // 0..1
  cameraMode: CameraMode;
  minimapRacers: Array<{
    id: string;
    isPlayer: boolean;
    x: number;
    z: number;
    color: string;
    status?: PlayerConnectionStatus;
    aiControlled?: boolean;
  }>;
  activeBanner: string;
  syncPendingCount: number;
  online: boolean;
  roomCode?: string;
}

export interface RaceResultsSnapshot {
  trackId: TrackId;
  trackName: string;
  weatherId: WeatherId;
  position: number;
  totalRacers: number;
  totalTimeMs: number;
  bestLapMs: number;
  topSpeedKmh: number;
  driftScore: number;
  isNewRecord: boolean;
  lapTimesMs: number[];
  roomCode?: string;
  standings: Array<{
    id: string;
    name: string;
    isPlayer: boolean;
    color: string;
    finishTimeMs: number;
    totalProgress: number;
    status?: PlayerConnectionStatus;
    aiControlled?: boolean;
    dnf?: boolean;
  }>;
}

export type PlayerConnectionStatus =
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'left';

export interface PlayerStatusEvent {
  playerId: string;
  name: string;
  status: PlayerConnectionStatus;
  reason?: string;
  timestamp: number;
  aiControlled?: boolean;
}

export type RoomPhase = 'lobby' | 'racing' | 'finished';

export interface RoomPlayer {
  id: string; // stable session playerId (survives reconnects/refreshes)
  name: string;
  carVisuals: CarVisuals;
  carName: string;
  isHost: boolean;
  ready: boolean;
  gridSlot: number;
  pingMs?: number;
  status: PlayerConnectionStatus;
  disconnectReason?: string;
  disconnectedAtMs?: number;
  aiControlled?: boolean;
  finished: boolean;
  finishTimeMs: number;
  totalProgress: number;
}

export interface RoomState {
  code: string;
  hostId: string;
  trackId: TrackId;
  weatherId: WeatherId;
  includeBots: boolean;
  phase: RoomPhase;
  raceStartAtMs: number;
  players: RoomPlayer[];
}

export interface RemoteTelemetry {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  speed: number;
  steerAngle: number;
  wheelSpin: number;
  pitch: number;
  roll: number;
  isBraking: boolean;
  isNitro: boolean;
  isDrifting: boolean;
  lap: number;
  totalProgress: number;
  finished: boolean;
  finishTimeMs: number;
}

/**
 * Compact network tuple emitted at fixed 20 Hz tick to minimize WebSocket bandwidth with 8 cars:
 * [id, x, y, z, vx, vz, heading, speed, steerAngle, wheelSpin, pitch, roll, flags, lap, totalProgress, finishTimeMs]
 * flags bitmask: 1=braking, 2=nitro, 4=drifting, 8=finished
 */
export type CompactTelemetry = [
  id: string,
  x: number,
  y: number,
  z: number,
  vx: number,
  vz: number,
  heading: number,
  speed: number,
  steerAngle: number,
  wheelSpin: number,
  pitch: number,
  roll: number,
  flags: number,
  lap: number,
  totalProgress: number,
  finishTimeMs: number,
];
