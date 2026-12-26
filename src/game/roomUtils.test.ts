import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DISTINCT_RACER_COLORS,
  MAX_ROOM_PLAYERS,
  buildInviteUrl,
  decodeCompactTelemetry,
  encodeCompactTelemetry,
  formatDisconnectReason,
  generateRoomCode,
  isActiveConnectionStatus,
  isValidRoomCode,
  normalizeRoomCode,
  parseRoomCodeFromSearch,
} from './roomUtils';
import { TRACKS } from './constants';
import { compileTrack } from './math';
import { CAR_COLLISION_RADIUS, createVehicleState } from './physics';

test('generateRoomCode creates unique 6-char unambiguous uppercase codes', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 50; i++) {
    const code = generateRoomCode(seen);
    assert.equal(code.length, 6);
    assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(seen.has(code), false);
    seen.add(code);
  }
});

test('normalizeRoomCode handles raw input, whitespace, dashes, and pasted invite links', () => {
  assert.equal(normalizeRoomCode('k7m-9qx'), 'K7M9QX');
  assert.equal(normalizeRoomCode('  ab cd 23  '), 'ABCD23');
  assert.equal(
    normalizeRoomCode('https://example.com/?room=z8p4nq&foo=1'),
    'Z8P4NQ'
  );
  assert.equal(isValidRoomCode('K7M9QX'), true);
  assert.equal(isValidRoomCode('ABC'), false);
});

test('buildInviteUrl and parseRoomCodeFromSearch round-trip cleanly', () => {
  const url = buildInviteUrl('https://apex-horizon.example/', 'k7m9qx');
  assert.equal(url, 'https://apex-horizon.example/?room=K7M9QX');
  assert.equal(parseRoomCodeFromSearch('?room=K7M9QX'), 'K7M9QX');
  assert.equal(parseRoomCodeFromSearch('?autostart=1'), null);
  assert.equal(parseRoomCodeFromSearch('?room=BAD'), null);
});

test('8-player capacity and distinct minimap colors are configured', () => {
  assert.equal(MAX_ROOM_PLAYERS, 8);
  assert.equal(DISTINCT_RACER_COLORS.length, 8);
  assert.equal(new Set(DISTINCT_RACER_COLORS).size, 8);
});

test('compact telemetry tuple encodes/decodes flags and rejects malformed packets', () => {
  const sample = {
    id: 'sock-42',
    x: 12.345,
    y: 1.234,
    z: -88.912,
    vx: 14.567,
    vz: -42.123,
    heading: 2.3456,
    speed: 44.567,
    steerAngle: -0.234,
    wheelSpin: 19.876,
    pitch: 0.0456,
    roll: -0.0234,
    isBraking: true,
    isNitro: true,
    isDrifting: false,
    lap: 2,
    totalProgress: 1.45678,
    finished: false,
    finishTimeMs: 0,
  };
  const encoded = encodeCompactTelemetry(sample);
  assert.equal(Array.isArray(encoded), true);
  assert.equal(encoded.length, 16);
  const decoded = decodeCompactTelemetry(encoded);
  assert.ok(decoded);
  assert.equal(decoded.id, 'sock-42');
  assert.equal(decoded.x, 12.35);
  assert.equal(decoded.vx, 14.57);
  assert.equal(decoded.vz, -42.12);
  assert.equal(decoded.isBraking, true);
  assert.equal(decoded.isNitro, true);
  assert.equal(decoded.isDrifting, false);
  assert.equal(decoded.finished, false);
  assert.equal(decoded.lap, 2);
  assert.equal(decodeCompactTelemetry({ bad: true }), null);
  assert.equal(decodeCompactTelemetry(['', NaN]), null);
});

test('all 8 staggered starting grid slots spawn without overlap on every track', () => {
  const minSafeDist = CAR_COLLISION_RADIUS * 2;
  for (const trackDef of Object.values(TRACKS)) {
    const compiled = compileTrack(trackDef);
    const cars = Array.from({ length: 8 }, (_, slot) =>
      createVehicleState(`c${slot}`, `Driver ${slot}`, '#fff', slot === 0, compiled, slot, 100)
    );
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) {
        const dx = cars[i].x - cars[j].x;
        const dz = cars[i].z - cars[j].z;
        const dist = Math.hypot(dx, dz);
        assert.ok(
          dist > minSafeDist + 1.5,
          `Track ${trackDef.id} slots ${i} and ${j} too close: ${dist.toFixed(2)}m`
        );
      }
    }
  }
});

test('formatDisconnectReason and isActiveConnectionStatus map states accurately', () => {
  assert.equal(formatDisconnectReason('transport close'), 'signal lost');
  assert.equal(formatDisconnectReason('ping timeout'), 'connection timed out');
  assert.equal(formatDisconnectReason('client namespace disconnect'), 'left room');
  assert.equal(formatDisconnectReason('reconnected'), 'reconnected');
  assert.equal(formatDisconnectReason(''), 'signal lost');

  assert.equal(isActiveConnectionStatus('connected'), true);
  assert.equal(isActiveConnectionStatus('reconnecting'), true);
  assert.equal(isActiveConnectionStatus('disconnected'), false);
  assert.equal(isActiveConnectionStatus('left'), false);
  assert.equal(isActiveConnectionStatus(undefined), false);
});

