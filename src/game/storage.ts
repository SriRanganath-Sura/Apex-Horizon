import { DEFAULT_CAR_CONFIG, DEFAULT_GRAPHICS_SETTINGS } from './constants';
import type {
  CarConfig,
  GhostFrame,
  GraphicsSettings,
  LeaderboardEntry,
  PlayerProfile,
  TrackId,
} from '../types/game';

const PROFILE_KEY = 'apex-horizon-profile-v1';
const SETTINGS_KEY = 'apex-horizon-settings-v1';
const LOCAL_LB_KEY = 'apex-horizon-local-lb-v1';
const SYNC_QUEUE_KEY = 'apex-horizon-sync-queue-v1';
const GHOST_PREFIX = 'apex-horizon-ghost-v1-';

interface SyncQueueItem {
  id: string;
  type: 'leaderboard' | 'profile';
  payload: Record<string, unknown>;
  createdAt: string;
}

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota or private mode
  }
}

export function loadProfile(): PlayerProfile {
  const existing = safeRead<PlayerProfile | null>(PROFILE_KEY, null);
  if (existing && existing.id && Array.isArray(existing.cars) && existing.cars.length > 0) {
    return existing;
  }
  const fresh: PlayerProfile = {
    id: `drv-${Math.random().toString(36).slice(2, 10)}`,
    name: 'Driver',
    activeCarId: DEFAULT_CAR_CONFIG.id,
    cars: [DEFAULT_CAR_CONFIG],
    personalBests: {},
    totalRaces: 0,
    wins: 0,
    updatedAt: new Date().toISOString(),
  };
  safeWrite(PROFILE_KEY, fresh);
  return fresh;
}

export function saveProfile(profile: PlayerProfile, queueCloudSync = true): void {
  profile.updatedAt = new Date().toISOString();
  safeWrite(PROFILE_KEY, profile);
  if (queueCloudSync) {
    enqueueSync({
      id: `prof-${Date.now()}`,
      type: 'profile',
      payload: profile as unknown as Record<string, unknown>,
      createdAt: profile.updatedAt,
    });
    void flushSyncQueue();
  }
}

export function getActiveCar(profile: PlayerProfile): CarConfig {
  return (
    profile.cars.find((c) => c.id === profile.activeCarId) ??
    profile.cars[0] ??
    DEFAULT_CAR_CONFIG
  );
}

export function loadGraphicsSettings(): GraphicsSettings {
  const saved = safeRead<Partial<GraphicsSettings>>(SETTINGS_KEY, {});
  return { ...DEFAULT_GRAPHICS_SETTINGS, ...saved };
}

export function saveGraphicsSettings(settings: GraphicsSettings): void {
  safeWrite(SETTINGS_KEY, settings);
}

export function loadLocalLeaderboard(trackId?: TrackId): LeaderboardEntry[] {
  const all = safeRead<LeaderboardEntry[]>(LOCAL_LB_KEY, []);
  const filtered = trackId ? all.filter((e) => e.trackId === trackId) : all;
  return filtered.sort((a, b) => a.totalTimeMs - b.totalTimeMs);
}

export function saveLocalLeaderboardEntry(entry: LeaderboardEntry): void {
  const all = safeRead<LeaderboardEntry[]>(LOCAL_LB_KEY, []);
  all.push({ ...entry, isLocal: true });
  all.sort((a, b) => a.totalTimeMs - b.totalTimeMs);
  safeWrite(LOCAL_LB_KEY, all.slice(0, 60));
}

export function saveGhostFrames(trackId: TrackId, frames: GhostFrame[]): void {
  // Store lightweight sampled frames (max 450) in localStorage / IndexedDB
  const slim = frames.slice(0, 450);
  safeWrite(`${GHOST_PREFIX}${trackId}`, slim);
}

export function loadGhostFrames(trackId: TrackId): GhostFrame[] {
  return safeRead<GhostFrame[]>(`${GHOST_PREFIX}${trackId}`, []);
}

export function getPendingSyncCount(): number {
  return safeRead<SyncQueueItem[]>(SYNC_QUEUE_KEY, []).length;
}

function enqueueSync(item: SyncQueueItem): void {
  const queue = safeRead<SyncQueueItem[]>(SYNC_QUEUE_KEY, []);
  // Keep only latest profile sync item to avoid bloating queue
  const filtered =
    item.type === 'profile' ? queue.filter((q) => q.type !== 'profile') : queue;
  filtered.push(item);
  safeWrite(SYNC_QUEUE_KEY, filtered.slice(-40));
}

export function queueLeaderboardSync(
  entry: LeaderboardEntry,
  ghostFrames?: GhostFrame[]
): void {
  saveLocalLeaderboardEntry(entry);
  enqueueSync({
    id: entry.id,
    type: 'leaderboard',
    payload: {
      ...entry,
      ghostFrames: ghostFrames?.slice(0, 450),
    },
    createdAt: entry.createdAt,
  });
  void flushSyncQueue();
}

export async function flushSyncQueue(): Promise<{ synced: number; remaining: number }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { synced: 0, remaining: getPendingSyncCount() };
  }
  const queue = safeRead<SyncQueueItem[]>(SYNC_QUEUE_KEY, []);
  if (queue.length === 0) return { synced: 0, remaining: 0 };

  const remaining: SyncQueueItem[] = [];
  let synced = 0;

  for (const item of queue) {
    try {
      if (item.type === 'leaderboard') {
        const res = await fetch('/api/leaderboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.payload),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        synced++;
      } else if (item.type === 'profile') {
        const userId = String(item.payload.id ?? '');
        if (!userId) continue;
        const res = await fetch(`/api/profile/${encodeURIComponent(userId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.payload),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        synced++;
      }
    } catch {
      remaining.push(item);
    }
  }

  safeWrite(SYNC_QUEUE_KEY, remaining);
  return { synced, remaining: remaining.length };
}

export async function fetchLeaderboardMerged(trackId: TrackId): Promise<{
  entries: LeaderboardEntry[];
  offline: boolean;
}> {
  const localEntries = loadLocalLeaderboard(trackId);
  try {
    const res = await fetch(`/api/leaderboard?trackId=${encodeURIComponent(trackId)}`);
    if (!res.ok) throw new Error('offline');
    const data = (await res.json()) as { entries: LeaderboardEntry[] };
    const seen = new Set(data.entries.map((e) => e.id));
    const merged = [...data.entries];
    for (const loc of localEntries) {
      if (!seen.has(loc.id)) merged.push(loc);
    }
    merged.sort((a, b) => a.totalTimeMs - b.totalTimeMs);
    return { entries: merged.slice(0, 30), offline: false };
  } catch {
    return { entries: localEntries, offline: true };
  }
}
