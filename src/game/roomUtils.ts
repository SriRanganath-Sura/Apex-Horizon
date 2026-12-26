const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const ROOM_CODE_LENGTH = 6;
export const MAX_ROOM_PLAYERS = 8;

export const DISTINCT_RACER_COLORS: string[] = [
  '#f59e0b', // amber (player primary)
  '#38bdf8', // sky blue
  '#ef4444', // crimson
  '#22c55e', // emerald
  '#a855f7', // violet
  '#ec4899', // magenta
  '#14b8a6', // teal
  '#f8fafc', // white
];

export const TELEMETRY_FLAG_BRAKING = 1;
export const TELEMETRY_FLAG_NITRO = 2;
export const TELEMETRY_FLAG_DRIFTING = 4;
export const TELEMETRY_FLAG_FINISHED = 8;

export type CompactTuple = [
  string, number, number, number, number, number, number, number,
  number, number, number, number, number, number, number, number,
];

export function encodeCompactTelemetry(t: {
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
}): CompactTuple {
  const flags =
    (t.isBraking ? TELEMETRY_FLAG_BRAKING : 0) |
    (t.isNitro ? TELEMETRY_FLAG_NITRO : 0) |
    (t.isDrifting ? TELEMETRY_FLAG_DRIFTING : 0) |
    (t.finished ? TELEMETRY_FLAG_FINISHED : 0);
  return [
    t.id,
    Math.round(t.x * 100) / 100,
    Math.round(t.y * 100) / 100,
    Math.round(t.z * 100) / 100,
    Math.round(t.vx * 100) / 100,
    Math.round(t.vz * 100) / 100,
    Math.round(t.heading * 1000) / 1000,
    Math.round(t.speed * 100) / 100,
    Math.round(t.steerAngle * 100) / 100,
    Math.round(t.wheelSpin * 100) / 100,
    Math.round(t.pitch * 1000) / 1000,
    Math.round(t.roll * 1000) / 1000,
    flags,
    Math.max(1, Math.round(t.lap)),
    Math.round(t.totalProgress * 10000) / 10000,
    Math.max(0, Math.round(t.finishTimeMs)),
  ];
}

export function decodeCompactTelemetry(raw: unknown): {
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
} | null {
  if (!Array.isArray(raw) || raw.length < 16) return null;
  const id = typeof raw[0] === 'string' ? raw[0] : '';
  const x = Number(raw[1]);
  const y = Number(raw[2]);
  const z = Number(raw[3]);
  const vx = Number(raw[4]);
  const vz = Number(raw[5]);
  const heading = Number(raw[6]);
  if (!id || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(heading)) {
    return null;
  }
  const flags = Number(raw[12]) || 0;
  return {
    id,
    x,
    y,
    z,
    vx: Number.isFinite(vx) ? vx : 0,
    vz: Number.isFinite(vz) ? vz : 0,
    heading,
    speed: Number.isFinite(Number(raw[7])) ? Number(raw[7]) : 0,
    steerAngle: Number.isFinite(Number(raw[8])) ? Number(raw[8]) : 0,
    wheelSpin: Number.isFinite(Number(raw[9])) ? Number(raw[9]) : 0,
    pitch: Number.isFinite(Number(raw[10])) ? Number(raw[10]) : 0,
    roll: Number.isFinite(Number(raw[11])) ? Number(raw[11]) : 0,
    isBraking: (flags & TELEMETRY_FLAG_BRAKING) !== 0,
    isNitro: (flags & TELEMETRY_FLAG_NITRO) !== 0,
    isDrifting: (flags & TELEMETRY_FLAG_DRIFTING) !== 0,
    lap: Math.max(1, Math.round(Number(raw[13]) || 1)),
    totalProgress: Number.isFinite(Number(raw[14])) ? Number(raw[14]) : 0,
    finished: (flags & TELEMETRY_FLAG_FINISHED) !== 0,
    finishTimeMs: Number.isFinite(Number(raw[15])) ? Math.max(0, Math.round(Number(raw[15]))) : 0,
  };
}

/**
 * Generates an unambiguous 6-character uppercase room code (no 0/O/1/I).
 */
export function generateRoomCode(existingCodes?: Set<string>): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      const idx = Math.floor(Math.random() * CODE_ALPHABET.length);
      code += CODE_ALPHABET[idx];
    }
    if (!existingCodes || !existingCodes.has(code)) {
      return code;
    }
  }
  return `R${Date.now().toString(36).slice(-5).toUpperCase()}`;
}

/**
 * Normalizes user-entered room codes or pasted invite URLs into a clean uppercase code.
 */
export function normalizeRoomCode(raw: string): string {
  if (!raw) return '';
  let input = raw.trim();
  // Support pasting a full invite link like https://app.example/?room=ABC123
  if (input.includes('room=')) {
    const match = input.match(/[?&]room=([A-Za-z0-9_-]+)/i);
    if (match?.[1]) input = match[1];
  }
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, ROOM_CODE_LENGTH);
}

export function isValidRoomCode(raw: string): boolean {
  const code = normalizeRoomCode(raw);
  return code.length === ROOM_CODE_LENGTH;
}

/**
 * Builds a shareable absolute invite URL pointing directly to the multiplayer room.
 */
export function buildInviteUrl(origin: string, code: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/?room=${encodeURIComponent(normalizeRoomCode(code))}`;
}

/**
 * Extracts a room code from a URL search string if present and valid.
 */
export function parseRoomCodeFromSearch(search: string): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const raw = params.get('room');
  if (!raw) return null;
  const normalized = normalizeRoomCode(raw);
  return normalized.length === ROOM_CODE_LENGTH ? normalized : null;
}

/**
 * Maps raw Socket.io disconnect reasons into clear, user-facing labels.
 */
export function formatDisconnectReason(raw?: string): string {
  switch (raw) {
    case 'transport close':
      return 'signal lost';
    case 'transport error':
      return 'network error';
    case 'ping timeout':
      return 'connection timed out';
    case 'client namespace disconnect':
    case 'left room':
      return 'left room';
    case 'server namespace disconnect':
      return 'disconnected by server';
    case 'timed out':
      return 'timed out';
    case 'timed out — AI took over':
      return 'timed out — AI took over';
    case 'reconnected':
      return 'reconnected';
    case 'joined':
      return 'joined';
    default:
      return raw && raw.trim().length > 0 ? raw.trim().slice(0, 48) : 'signal lost';
  }
}

/**
 * Returns true if a player connection status still occupies an active/recoverable slot.
 */
export function isActiveConnectionStatus(status?: string): boolean {
  return status === 'connected' || status === 'reconnecting';
}
