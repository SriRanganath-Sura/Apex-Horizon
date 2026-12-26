const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const ROOM_CODE_LENGTH = 6;
export const MAX_ROOM_PLAYERS = 4;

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
