import {
  clamp,
  damp,
  lookupTrackPoint,
  wrapAngle,
  type CompiledTrack,
} from './math';
import type {
  DerivedCarPhysics,
  InputState,
  VehicleState,
} from '../types/game';

export const CAR_HALF_LENGTH = 2.25;
export const CAR_HALF_WIDTH = 1.05;
export const CAR_COLLISION_RADIUS = 1.65;

export function createVehicleState(
  id: string,
  name: string,
  color: string,
  isPlayer: boolean,
  track: CompiledTrack,
  gridSlot: number,
  nitroMax: number
): VehicleState {
  // Staggered 2x4 starting grid (8 cars) behind start/finish line with zero overlap
  const row = Math.floor(gridSlot / 2);
  const side = gridSlot % 2 === 0 ? -1 : 1;
  const colStagger = gridSlot % 2 === 1 ? 3.8 : 0;
  const startOffset = 8 + row * 9.5 + colStagger;
  const sampleCount = track.samples.length;
  const rawIdx = sampleCount - Math.round((startOffset / track.totalLength) * sampleCount);
  const idx = ((rawIdx % sampleCount) + sampleCount) % sampleCount;
  const sample = track.samples[idx];
  const lat = side * 3.8;
  const x = sample.pos.x + sample.right.x * lat;
  const y = sample.pos.y;
  const z = sample.pos.z + sample.right.z * lat;
  const heading = Math.atan2(sample.tangent.x, sample.tangent.z);

  return {
    id,
    name,
    isPlayer,
    color,
    x,
    y,
    z,
    vx: 0,
    vz: 0,
    speed: 0,
    heading,
    angularVel: 0,
    steerAngle: 0,
    wheelSpin: 0,
    driftSlip: 0,
    isDrifting: false,
    isBraking: false,
    isNitro: false,
    nitro: nitroMax * 0.85,
    gear: 1,
    rpm: 0.16,
    pitch: 0,
    roll: 0,
    pitchVel: 0,
    rollVel: 0,
    trackIndex: idx,
    lateralOffset: lat,
    trackProgress: sample.t,
    lap: 1,
    checkpointIndex: 0,
    checkpointsPassed: 0,
    totalProgress: sample.t - 1, // slightly behind line = negative before lap 1 crosses
    finished: false,
    finishTimeMs: 0,
    lapStartTimeMs: 0,
    bestLapMs: 0,
    lapTimesMs: [],
    wrongWay: false,
    driftScore: 0,
    driftCombo: 0,
    driftComboTimer: 0,
    topSpeedKmh: 0,
    hitFlash: 0,
  };
}

export interface StepVehicleEvents {
  collisionIntensity: number; // 0..1 guardrail bump
  checkpointCrossed: boolean;
  lapCompleted: boolean;
  raceFinished: boolean;
  shiftedGear: boolean;
  turboBlowOff: boolean;
}

/**
 * Pure sim-cade vehicle physics step.
 * Handles weight transfer, tire slip angle, handbrake drifting, wet grip scaling,
 * brake bias oversteer/understeer, nitro boost & recharge, suspension spring-damper,
 * guardrail collision, checkpoint progression, and lap tracking.
 */
export function stepVehiclePhysics(
  car: VehicleState,
  input: InputState,
  physics: DerivedCarPhysics,
  track: CompiledTrack,
  dt: number,
  raceTimeMs: number,
  allowMove: boolean
): StepVehicleEvents {
  const events: StepVehicleEvents = {
    collisionIntensity: 0,
    checkpointCrossed: false,
    lapCompleted: false,
    raceFinished: false,
    shiftedGear: false,
    turboBlowOff: false,
  };

  const prevGear = car.gear;
  const prevNitro = car.isNitro;
  const wasBoosting = car.isNitro;
  car.hitFlash = Math.max(0, car.hitFlash - dt * 3.5);

  const clampedDt = clamp(dt, 0.001, 0.05);

  // Instant reset onto centerline if requested
  if (input.reset && allowMove && !car.finished) {
    const sample = track.samples[car.trackIndex];
    car.x = sample.pos.x;
    car.y = sample.pos.y;
    car.z = sample.pos.z;
    car.vx = 0;
    car.vz = 0;
    car.speed = 0;
    car.angularVel = 0;
    car.heading = Math.atan2(sample.tangent.x, sample.tangent.z);
    car.wrongWay = false;
  }

  // Forward & right unit vectors from current yaw
  const fwdX = Math.sin(car.heading);
  const fwdZ = Math.cos(car.heading);
  const rightX = -fwdZ; // matches right = (-tangent.z, 0, tangent.x)
  const rightZ = fwdX;

  let vFwd = car.vx * fwdX + car.vz * fwdZ;
  let vLat = car.vx * rightX + car.vz * rightZ;

  const throttle = allowMove ? clamp(input.throttle, 0, 1) : 0;
  const brake = allowMove ? clamp(input.brake, 0, 1) : 0;
  const steerInput = allowMove ? clamp(input.steer, -1, 1) : 0;
  const handbrake = allowMove && input.handbrake;

  // Nitro logic
  const wantsNitro = allowMove && input.nitro && throttle > 0.05 && car.nitro > 1.5;
  car.isNitro = wantsNitro;
  if (car.isNitro) {
    car.nitro = Math.max(0, car.nitro - physics.nitroDrainRate * clampedDt);
  } else if (wasBoosting && !car.isNitro) {
    events.turboBlowOff = true;
  }

  // Visual wheel steer angle
  const targetSteer = -steerInput * 0.48;
  car.steerAngle = damp(car.steerAngle, targetSteer, 12, clampedDt);

  // Acceleration, braking & reverse
  const prevFwd = vFwd;
  const maxSpeedNow = car.isNitro ? physics.maxSpeed * 1.18 : physics.maxSpeed;
  const maxReverse = 22;

  let longAccel = 0;
  car.isBraking = false;

  if (throttle > 0) {
    // Realistic torque curve: stronger off the line, gently tapering near top speed
    const speedRatio = clamp(Math.abs(vFwd) / maxSpeedNow, 0, 1);
    const torqueCurve = 1.0 - speedRatio * 0.58;
    longAccel += physics.accelForce * throttle * (0.65 + 0.55 * torqueCurve);
    if (car.isNitro) {
      longAccel += physics.nitroPower * (0.75 + 0.25 * (1 - speedRatio));
    }
  }

  if (brake > 0) {
    if (vFwd > 1.5) {
      car.isBraking = true;
      longAccel -= physics.brakeForce * brake;
    } else {
      longAccel -= physics.accelForce * 0.48 * brake;
    }
  }

  if (handbrake && vFwd > 2) {
    car.isBraking = true;
    longAccel -= 12.5;
  }

  // Aerodynamic drag + rolling resistance
  const drag = 0.0048 * vFwd * Math.abs(vFwd) + 1.45 * Math.sign(vFwd) * Math.min(Math.abs(vFwd) * 0.4, 1);
  if (throttle < 0.05 && brake < 0.05 && Math.abs(vFwd) < 0.6) {
    vFwd = 0;
  } else {
    vFwd += (longAccel - drag) * clampedDt;
    vFwd = clamp(vFwd, -maxReverse, maxSpeedNow);
  }

  // Speed-sensitive steering yaw authority
  const absSpeed = Math.abs(vFwd);
  const steerSpeedCurve = clamp(absSpeed / 10, 0, 1) * (1.0 - clamp((absSpeed - 35) / 85, 0, 0.36));
  const reverseSign = vFwd >= -0.2 ? 1 : -1;

  // Brake bias effect: rear-biased braking adds playful rotation into corners
  const biasTurnBoost = car.isBraking ? 1 + (0.6 - physics.brakeBiasFront) * 0.75 : 1;
  const handbrakeTurnBoost = handbrake ? 1.48 : 1;
  const targetAngVel =
    -steerInput * physics.turnRate * steerSpeedCurve * reverseSign * biasTurnBoost * handbrakeTurnBoost;

  car.angularVel = damp(car.angularVel, targetAngVel, handbrake ? 5.5 : 9.5, clampedDt);
  car.heading = wrapAngle(car.heading + car.angularVel * clampedDt);

  // Recompute basis after yaw update so lateral velocity naturally generates slip angle
  const nFwdX = Math.sin(car.heading);
  const nFwdZ = Math.cos(car.heading);
  const nRightX = -nFwdZ;
  const nRightZ = nFwdX;

  // Blend lateral grip depending on handbrake / drifting / weather
  const slipSpeed = Math.abs(vLat);
  const effectiveGripLat = handbrake
    ? physics.gripLat * physics.driftFactor
    : slipSpeed > 8.5
    ? physics.gripLat * 0.74
    : physics.gripLat;

  // Lateral tire friction pulls lateral velocity toward 0
  const latDecay = Math.exp(-effectiveGripLat * 0.85 * clampedDt);
  vLat *= latDecay;

  // Drift kick when steering hard with handbrake
  if (handbrake && absSpeed > 11 && Math.abs(steerInput) > 0.15) {
    vLat += -steerInput * 8.5 * clampedDt;
  }

  // Reconstruct world velocity
  car.vx = nFwdX * vFwd + nRightX * vLat;
  car.vz = nFwdZ * vFwd + nRightZ * vLat;
  car.speed = vFwd;

  // Slight natural nitro passive trickle + drift recharge bonus
  const driftRatio = absSpeed > 12 ? clamp(Math.abs(vLat) / 14, 0, 1) : 0;
  car.driftSlip = damp(car.driftSlip, driftRatio, 10, clampedDt);
  car.isDrifting = driftRatio > 0.24 && absSpeed > 14 && (handbrake || Math.abs(steerInput) > 0.18 || Math.abs(vLat) > 5);

  if (car.isDrifting && allowMove) {
    car.nitro = Math.min(
      physics.nitroMax,
      car.nitro + physics.nitroRechargeRate * driftRatio * clampedDt
    );
    car.driftComboTimer = 1.6;
    car.driftCombo += driftRatio * absSpeed * 3.8 * clampedDt;
  } else if (car.driftComboTimer > 0) {
    car.driftComboTimer -= clampedDt;
    if (car.driftComboTimer <= 0 && car.driftCombo > 1) {
      car.driftScore += Math.round(car.driftCombo);
      car.driftCombo = 0;
    }
  } else if (allowMove && !car.isNitro) {
    // Slow passive slipstream/regen trickle
    car.nitro = Math.min(physics.nitroMax, car.nitro + 1.8 * clampedDt);
  }

  // Integrate position
  car.x += car.vx * clampedDt;
  car.z += car.vz * clampedDt;

  // Track lookup, elevation, and guardrail collision
  const lookup = lookupTrackPoint(track, car.x, car.z, car.trackIndex);
  const prevIndex = car.trackIndex;
  car.trackIndex = lookup.index;
  car.lateralOffset = lookup.lateralOffset;
  car.trackProgress = lookup.progress;

  const sample = lookup.sample;
  car.y = damp(car.y, sample.pos.y, 18, clampedDt);

  const halfWidth = sample.width * 0.5;
  const maxOffset = halfWidth - CAR_HALF_WIDTH * 0.72;

  if (Math.abs(lookup.lateralOffset) > maxOffset) {
    const sign = Math.sign(lookup.lateralOffset);
    const excess = Math.abs(lookup.lateralOffset) - maxOffset;
    car.x -= sample.right.x * sign * excess;
    car.z -= sample.right.z * sign * excess;
    car.lateralOffset = sign * maxOffset;

    // Bounce / slide along guardrail tangent
    const vn = car.vx * sample.right.x + car.vz * sample.right.z;
    if (vn * sign > 0) {
      const impact = clamp(Math.abs(vn) / 18, 0, 1);
      events.collisionIntensity = Math.max(events.collisionIntensity, impact);
      if (impact > 0.12) {
        car.hitFlash = Math.min(1, impact * 0.85);
      }
      // Remove outward normal component and softly dampen speed
      car.vx -= sample.right.x * vn * 1.25;
      car.vz -= sample.right.z * vn * 1.25;
      car.vx *= 0.86;
      car.vz *= 0.86;
      car.speed = car.vx * nFwdX + car.vz * nFwdZ;
    }

    // Gently nudge heading away from barrier so player never pins perpendicular
    const trackHeading = Math.atan2(sample.tangent.x, sample.tangent.z);
    const hDiff = wrapAngle(trackHeading - car.heading);
    if (Math.abs(hDiff) > 0.45) {
      car.heading = wrapAngle(car.heading + hDiff * clamp(clampedDt * 3.8, 0, 0.25));
    }
  }

  // Soft shoulder scrub drag if near edge curbing
  if (Math.abs(car.lateralOffset) > halfWidth - 2.1) {
    car.vx *= 1 - 0.15 * clampedDt;
    car.vz *= 1 - 0.15 * clampedDt;
  }

  // Suspension weight transfer (second-order spring-damper pitch & roll)
  const achievedLongAccel = (vFwd - prevFwd) / clampedDt;
  const targetPitch = clamp(-achievedLongAccel * 0.0028, -0.085, 0.085);
  const targetRoll = clamp(car.angularVel * absSpeed * 0.0018 + (vLat * 0.0035), -0.1, 0.1);
  const k = physics.suspensionFreq * physics.suspensionFreq;
  const c = 2 * physics.suspensionDamp * physics.suspensionFreq;

  car.pitchVel += ((targetPitch - car.pitch) * k - car.pitchVel * c) * clampedDt;
  car.pitch += car.pitchVel * clampedDt;
  car.rollVel += ((targetRoll - car.roll) * k - car.rollVel * c) * clampedDt;
  car.roll += car.rollVel * clampedDt;

  // Wheel rotation
  car.wheelSpin += (vFwd / 0.36) * clampedDt;

  // 6-speed automatic transmission + RPM curve
  const speedKmh = Math.abs(vFwd) * 3.6;
  if (speedKmh > car.topSpeedKmh) car.topSpeedKmh = speedKmh;

  if (vFwd < -1) {
    car.gear = -1;
    car.rpm = clamp(speedKmh / 65, 0.2, 0.95);
  } else {
    const ratio = clamp(absSpeed / Math.max(physics.maxSpeed, 60), 0, 1.15);
    const shiftPoints = [0, 0.18, 0.35, 0.53, 0.71, 0.88, 1.25];
    let gear = 1;
    for (let g = 1; g <= 6; g++) {
      if (ratio >= shiftPoints[g - 1]) gear = g;
    }
    car.gear = gear;
    const gMin = shiftPoints[gear - 1];
    const gMax = shiftPoints[gear];
    const rawRpm = (ratio - gMin) / Math.max(gMax - gMin, 0.08);
    car.rpm = clamp(0.24 + rawRpm * 0.72, 0.15, 0.99);
  }

  if (car.gear > prevGear && prevGear > 0 && throttle > 0.2) {
    events.shiftedGear = true;
    events.turboBlowOff = true;
  } else if (prevNitro && !car.isNitro) {
    events.turboBlowOff = true;
  }

  // Wrong-way detection
  const headingDot = nFwdX * sample.tangent.x + nFwdZ * sample.tangent.z;
  car.wrongWay = allowMove && absSpeed > 4 && headingDot < -0.35;

  // Checkpoint & lap validation
  const totalSamples = track.samples.length;
  const checkpoints = track.checkpointIndices;

  if (car.checkpointsPassed < checkpoints.length) {
    const targetCp = checkpoints[car.checkpointsPassed];
    // Passed checkpoint within forward margin
    const distForward = (lookup.index - targetCp + totalSamples) % totalSamples;
    if (distForward < 20) {
      car.checkpointsPassed += 1;
      car.checkpointIndex = car.checkpointsPassed;
      events.checkpointCrossed = true;
    }
  }

  // Start / finish line wrap check (index jumps from high >= 0.88 to low <= 0.14)
  const wasNearEnd = prevIndex >= totalSamples * 0.82;
  const nowNearStart = lookup.index <= totalSamples * 0.18;
  if (wasNearEnd && nowNearStart && car.checkpointsPassed >= checkpoints.length - 1) {
    const lapTime = Math.max(1000, raceTimeMs - car.lapStartTimeMs);
    car.lapTimesMs.push(lapTime);
    if (car.bestLapMs === 0 || lapTime < car.bestLapMs) {
      car.bestLapMs = lapTime;
    }
    car.lapStartTimeMs = raceTimeMs;
    car.checkpointsPassed = 0;
    car.checkpointIndex = 0;
    events.lapCompleted = true;

    if (car.lap >= track.def.laps && !car.finished) {
      car.finished = true;
      car.finishTimeMs = raceTimeMs;
      // Flush active drift combo on finish
      if (car.driftCombo > 1) {
        car.driftScore += Math.round(car.driftCombo);
        car.driftCombo = 0;
      }
      events.raceFinished = true;
    } else {
      car.lap += 1;
    }
  }

  // Continuous race progress for live standings
  // Handle starting grid slightly behind index 0 (e.g., index 310..319 on lap 1 before passing start)
  const effectiveProgress =
    car.lap === 1 && car.checkpointsPassed === 0 && lookup.index > totalSamples * 0.85
      ? lookup.progress - 1
      : lookup.progress;
  car.totalProgress = car.finished
    ? track.def.laps + 1000000 / Math.max(1, car.finishTimeMs)
    : car.lap - 1 + effectiveProgress;

  return events;
}

/**
 * Elastic car-to-car collision separation and impulse transfer.
 * Returns normalized impact strength (0..1) if a bump occurred.
 */
export function resolveCarCollision(
  a: VehicleState,
  b: VehicleState,
  aRemote = false,
  bRemote = false
): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const distSq = dx * dx + dz * dz;
  const minDist = CAR_COLLISION_RADIUS * 2;
  if (distSq >= minDist * minDist || distSq < 1e-6) return 0;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const nz = dz / dist;
  const totalOverlap = (minDist - dist) * 1.04;

  // Give remote network-synced cars stiffer positional share so multi-car pileups push cleanly without rubber-banding
  const shareA = aRemote === bRemote ? 0.5 : aRemote ? 0.2 : 0.8;
  const shareB = 1 - shareA;

  a.x -= nx * totalOverlap * shareA;
  a.z -= nz * totalOverlap * shareA;
  b.x += nx * totalOverlap * shareB;
  b.z += nz * totalOverlap * shareB;

  const rvx = b.vx - a.vx;
  const rvz = b.vz - a.vz;
  const relNormal = rvx * nx + rvz * nz;
  if (relNormal > 0) return 0;

  const restitution = 0.4;
  const impulse = -(1 + restitution) * relNormal;
  if (!aRemote) {
    a.vx -= nx * impulse * shareA;
    a.vz -= nz * impulse * shareA;
  }
  if (!bRemote) {
    b.vx += nx * impulse * shareB;
    b.vz += nz * impulse * shareB;
  }

  const strength = clamp(Math.abs(relNormal) / 18, 0, 1);
  if (strength > 0.12) {
    a.hitFlash = Math.min(1, a.hitFlash + strength * 0.7);
    b.hitFlash = Math.min(1, b.hitFlash + strength * 0.7);
  }
  return strength;
}
