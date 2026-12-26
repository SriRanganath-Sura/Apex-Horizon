import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CAR_CONFIG, TRACKS } from './constants';
import { compileTrack, lookupTrackPoint, wrapAngle } from './math';
import { computeCarPhysics, formatTimeMs } from './tuning';
import { createVehicleState, resolveCarCollision, stepVehiclePhysics } from './physics';
import { computeAIInput } from './ai';

test('all three tracks compile as smooth closed loops with valid checkpoints', () => {
  for (const trackId of Object.keys(TRACKS) as Array<keyof typeof TRACKS>) {
    const track = compileTrack(TRACKS[trackId], 240);
    assert.ok(track.totalLength > 800, `${trackId} length should be > 800m`);
    assert.equal(track.checkpointIndices.length, track.def.checkpointCount);

    // Closure continuity check
    const first = track.samples[0];
    const last = track.samples[track.samples.length - 1];
    const gap = Math.hypot(first.pos.x - last.pos.x, first.pos.z - last.pos.z);
    assert.ok(gap < 15, `${trackId} closure gap too large: ${gap}`);

    // Lookup round-trip near sample 42
    const target = track.samples[42];
    const res = lookupTrackPoint(track, target.pos.x + target.right.x * 2, target.pos.z + target.right.z * 2, 40);
    assert.equal(res.index, 42);
    assert.ok(Math.abs(res.lateralOffset - 2) < 0.6);
  }
});

test('tuning sliders and wet weather genuinely alter physics metrics', () => {
  const shortGears = computeCarPhysics(
    { ...DEFAULT_CAR_CONFIG.tuning, gearRatio: 0.05 },
    'gt-wing',
    'day'
  );
  const tallGears = computeCarPhysics(
    { ...DEFAULT_CAR_CONFIG.tuning, gearRatio: 0.95 },
    'gt-wing',
    'day'
  );
  assert.ok(tallGears.maxSpeed > shortGears.maxSpeed);
  assert.ok(shortGears.accelForce > tallGears.accelForce);

  const dry = computeCarPhysics(DEFAULT_CAR_CONFIG.tuning, 'gt-wing', 'day');
  const rain = computeCarPhysics(DEFAULT_CAR_CONFIG.tuning, 'gt-wing', 'rain');
  assert.ok(rain.gripLat < dry.gripLat * 0.8);
  assert.ok(rain.brakeForce < dry.brakeForce * 0.82);

  const smallTank = computeCarPhysics(
    { ...DEFAULT_CAR_CONFIG.tuning, nitroCapacity: 0.0 },
    'gt-wing',
    'day'
  );
  const bigTank = computeCarPhysics(
    { ...DEFAULT_CAR_CONFIG.tuning, nitroCapacity: 1.0 },
    'gt-wing',
    'day'
  );
  assert.ok(bigTank.nitroMax > smallTank.nitroMax);
  assert.ok(smallTank.nitroRechargeRate > bigTank.nitroRechargeRate);
});

test('steering sign turns right on +1 and left on -1 in right-handed frame', () => {
  const track = compileTrack(TRACKS['desert-circuit'], 200);
  const physics = computeCarPhysics(DEFAULT_CAR_CONFIG.tuning, 'gt-wing', 'day');

  const carRight = createVehicleState('r', 'R', '#fff', true, track, 0, physics.nitroMax);
  const carLeft = createVehicleState('l', 'L', '#fff', true, track, 0, physics.nitroMax);
  carRight.vx = 0;
  carRight.vz = 25;
  carRight.heading = 0;
  carLeft.vx = 0;
  carLeft.vz = 25;
  carLeft.heading = 0;

  for (let i = 0; i < 20; i++) {
    stepVehiclePhysics(carRight, { throttle: 1, brake: 0, steer: 1, handbrake: false, nitro: false, reset: false }, physics, track, 0.016, i * 16, true);
    stepVehiclePhysics(carLeft, { throttle: 1, brake: 0, steer: -1, handbrake: false, nitro: false, reset: false }, physics, track, 0.016, i * 16, true);
  }
  // Looking down +Z: -X is right (heading < 0), +X is left (heading > 0)
  assert.ok(wrapAngle(carRight.heading) < -0.05, 'steer=+1 should decrease heading (turn right)');
  assert.ok(wrapAngle(carLeft.heading) > 0.05, 'steer=-1 should increase heading (turn left)');
});

test('nitro boosts speed and handbrake drift recharges nitro', () => {
  const track = compileTrack(TRACKS['neon-bay'], 200);
  const physics = computeCarPhysics(DEFAULT_CAR_CONFIG.tuning, 'gt-wing', 'day');

  const normalCar = createVehicleState('n', 'N', '#fff', true, track, 0, physics.nitroMax);
  const nitroCar = createVehicleState('b', 'B', '#fff', true, track, 0, physics.nitroMax);

  for (let i = 0; i < 80; i++) {
    stepVehiclePhysics(normalCar, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: false, reset: false }, physics, track, 0.02, i * 20, true);
    stepVehiclePhysics(nitroCar, { throttle: 1, brake: 0, steer: 0, handbrake: false, nitro: true, reset: false }, physics, track, 0.02, i * 20, true);
  }
  assert.ok(nitroCar.speed > normalCar.speed + 8, 'nitro should accelerate noticeably faster');
  assert.ok(nitroCar.nitro < normalCar.nitro, 'nitro should drain while active');

  // Drain nitro then drift with handbrake
  nitroCar.nitro = 10;
  for (let i = 0; i < 30; i++) {
    stepVehiclePhysics(nitroCar, { throttle: 1, brake: 0, steer: 1, handbrake: true, nitro: false, reset: false }, physics, track, 0.02, 2000 + i * 20, true);
  }
  assert.ok(nitroCar.nitro > 10, 'drifting should recharge nitro');
});

test('AI brakes for sharp corners and car collisions separate overlapping vehicles', () => {
  const track = compileTrack(TRACKS['alpine-pass'], 240);
  const physics = computeCarPhysics(DEFAULT_CAR_CONFIG.tuning, 'gt-wing', 'day');
  const player = createVehicleState('p', 'Player', '#f59e0b', true, track, 0, physics.nitroMax);
  const ai = createVehicleState('a', 'AI', '#0284c7', false, track, 1, physics.nitroMax);

  // Place AI at sharp curve moving fast
  let maxCurveIdx = 0;
  let maxCurve = 0;
  for (let i = 0; i < track.samples.length; i++) {
    const c = Math.abs(track.samples[i].curvature);
    if (c > maxCurve) {
      maxCurve = c;
      maxCurveIdx = i;
    }
  }
  const approachIdx = (maxCurveIdx - 10 + track.samples.length) % track.samples.length;
  const s = track.samples[approachIdx];
  ai.trackIndex = approachIdx;
  ai.x = s.pos.x;
  ai.z = s.pos.z;
  ai.heading = Math.atan2(s.tangent.x, s.tangent.z);
  ai.speed = 70;
  ai.vx = Math.sin(ai.heading) * 70;
  ai.vz = Math.cos(ai.heading) * 70;

  const input = computeAIInput(
    ai,
    { skill: 0.95, aggression: 0.5, preferredLane: 0, laneTimer: 2, personality: 'apex' },
    [player, ai],
    player,
    track,
    0.016
  );
  assert.ok(input.brake > 0 || input.throttle < 0.8, 'AI should brake/lift for a sharp hairpin');

  // Collision separation
  player.x = 0;
  player.z = 0;
  player.vx = 10;
  ai.x = 1.0;
  ai.z = 0;
  ai.vx = -10;
  const strength = resolveCarCollision(player, ai);
  assert.ok(strength > 0);
  assert.ok(Math.hypot(ai.x - player.x, ai.z - player.z) > 1.0);
});

test('formatTimeMs formats lap times cleanly', () => {
  assert.equal(formatTimeMs(0), '00:00.00');
  assert.equal(formatTimeMs(65432), '01:05.43');
});
