import { clamp, wrapAngle, type CompiledTrack } from './math';
import type { AIProfile, InputState, VehicleState } from '../types/game';

/**
 * Adaptive AI opponent controller that:
 * - follows curved lookahead racing line points
 * - computes safe corner speed from upcoming track curvature
 * - avoids collisions with nearby cars via lateral lane shifts
 * - rubber-bands gently to keep races exciting and competitive
 * - fires nitro on long low-curvature straights
 */
export function computeAIInput(
  car: VehicleState,
  profile: AIProfile,
  allCars: VehicleState[],
  player: VehicleState,
  track: CompiledTrack,
  dt: number
): InputState {
  const sampleCount = track.samples.length;

  // Periodic subtle racing-line lane choice variation
  profile.laneTimer -= dt;
  if (profile.laneTimer <= 0) {
    profile.laneTimer = 2.0 + Math.random() * 2.5;
    const baseLane =
      profile.personality === 'apex'
        ? 0.0
        : profile.personality === 'sprinter'
        ? -0.25
        : 0.25;
    profile.preferredLane = clamp(baseLane + (Math.random() - 0.5) * 0.45, -0.55, 0.55);
  }

  // Adaptive rubber-banding based on race progress gap to player
  const progressGap = car.totalProgress - player.totalProgress;
  // Positive gap = AI ahead of player -> ease off subtly; negative = behind -> catch up
  const rubberBand = clamp(1.0 - progressGap * 0.65, 0.86, 1.12);
  const targetSkill = profile.skill * rubberBand;

  // Dynamic lookahead distance scales with speed
  const lookAheadSamples = Math.round(clamp(5 + Math.abs(car.speed) * 0.14, 5, 16));
  const targetIdx = (car.trackIndex + lookAheadSamples) % sampleCount;
  const targetSample = track.samples[targetIdx];

  // Apex cutting on upcoming curves
  const apexBias = clamp(-targetSample.curvature * 95, -0.6, 0.6);
  let desiredLane = profile.preferredLane * 0.4 + apexBias * 0.6;

  // Simple collision avoidance: check cars ahead within 16m
  const myFwdX = Math.sin(car.heading);
  const myFwdZ = Math.cos(car.heading);
  for (const other of allCars) {
    if (other.id === car.id) continue;
    const dx = other.x - car.x;
    const dz = other.z - car.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 16 && dist > 1) {
      const forwardDot = (dx * myFwdX + dz * myFwdZ) / dist;
      if (forwardDot > 0.55) {
        // Steer around the blocker toward the more open side
        const latDiff = other.lateralOffset - car.lateralOffset;
        if (Math.abs(latDiff) < 3.5) {
          desiredLane += other.lateralOffset > 0 ? -0.42 : 0.42;
        }
      }
    }
  }

  desiredLane = clamp(desiredLane, -0.68, 0.68);
  const lateralWorld = desiredLane * (targetSample.width * 0.5);
  const tx = targetSample.pos.x + targetSample.right.x * lateralWorld;
  const tz = targetSample.pos.z + targetSample.right.z * lateralWorld;

  const desiredHeading = Math.atan2(tx - car.x, tz - car.z);
  const headingErr = wrapAngle(desiredHeading - car.heading);

  // In our right-handed frame, steer=-1 turns left (+heading), steer=+1 turns right (-heading)
  const steer = clamp(-headingErr * 2.15, -1, 1);

  // Measure max upcoming curvature over the next 6..26 samples for corner braking
  let maxCurvature = 0;
  for (let i = 3; i <= 24; i += 3) {
    const s = track.samples[(car.trackIndex + i) % sampleCount];
    const c = Math.abs(s.curvature);
    if (c > maxCurvature) maxCurvature = c;
  }

  // Safe corner speed heuristic
  const cornerSpeed = clamp(82 / (1 + maxCurvature * 48), 28, 86) * targetSkill;
  const curSpeed = Math.abs(car.speed);

  let throttle = targetSkill > 1 ? 1.0 : clamp(0.84 + targetSkill * 0.16, 0.72, 1.0);
  let brake = 0;

  if (curSpeed > cornerSpeed + 4) {
    throttle = 0.12;
    brake = clamp((curSpeed - cornerSpeed) / 22, 0.25, 0.92);
  } else if (curSpeed > cornerSpeed) {
    throttle = 0.45;
  }

  // Trigger nitro on straightaways when trailing or sprinting
  const isStraight = maxCurvature < 0.008 && Math.abs(headingErr) < 0.16;
  const nitro =
    isStraight &&
    car.nitro > 35 &&
    curSpeed > 32 &&
    (progressGap < 0.04 || profile.personality === 'sprinter');

  const handbrake = maxCurvature > 0.025 && Math.abs(headingErr) > 0.55 && curSpeed > 28;

  return {
    throttle,
    brake,
    steer,
    handbrake,
    nitro,
    reset: false,
  };
}
