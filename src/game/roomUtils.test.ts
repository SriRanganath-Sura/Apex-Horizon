import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInviteUrl,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  parseRoomCodeFromSearch,
} from './roomUtils';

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
