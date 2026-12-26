import type {
  CarConfig,
  GhostFrame,
  LeaderboardEntry,
  PlayerProfile,
  TrackId,
} from '../types/game.ts';

/**
 * MongoDB / Mongoose-compatible document schemas for Apex Horizon.
 * Used by both the full-stack Express backend (with MONGODB_URI support)
 * and the offline local persistence layer.
 */

export interface MongoUserProfileDoc {
  _id?: string;
  userId: string;
  username: string;
  activeCarId: string;
  cars: CarConfig[];
  personalBests: Partial<Record<TrackId, number>>;
  totalRaces: number;
  wins: number;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface MongoLeaderboardDoc {
  _id?: string;
  entryId: string;
  playerName: string;
  trackId: TrackId;
  weatherId: 'day' | 'sunset' | 'night' | 'rain';
  carName: string;
  totalTimeMs: number;
  bestLapMs: number;
  topSpeedKmh: number;
  driftScore: number;
  ghostFrames?: GhostFrame[];
  createdAt: Date | string;
}

export interface MongoGhostDoc {
  _id?: string;
  trackId: TrackId;
  playerName: string;
  lapTimeMs: number;
  frames: GhostFrame[];
  createdAt: Date | string;
}

/**
 * Reference Mongoose schema definitions (ready to drop into a live MongoDB cluster).
 */
export const MONGOOSE_SCHEMA_BLUEPRINT = {
  UserProfile: {
    userId: { type: 'String', required: true, unique: true, index: true },
    username: { type: 'String', required: true, trim: true, maxlength: 24 },
    activeCarId: { type: 'String', required: true },
    cars: { type: 'Array', default: [] },
    personalBests: { type: 'Map', of: 'Number', default: {} },
    totalRaces: { type: 'Number', default: 0 },
    wins: { type: 'Number', default: 0 },
  },
  LeaderboardEntry: {
    entryId: { type: 'String', required: true, unique: true },
    playerName: { type: 'String', required: true, index: true },
    trackId: { type: 'String', required: true, index: true },
    weatherId: { type: 'String', required: true },
    carName: { type: 'String', required: true },
    totalTimeMs: { type: 'Number', required: true, index: 1 },
    bestLapMs: { type: 'Number', required: true },
    topSpeedKmh: { type: 'Number', default: 0 },
    driftScore: { type: 'Number', default: 0 },
    createdAt: { type: 'Date', default: 'Date.now' },
  },
  GhostReplay: {
    trackId: { type: 'String', required: true, index: true },
    playerName: { type: 'String', required: true },
    lapTimeMs: { type: 'Number', required: true },
    frames: [{ t: 'Number', x: 'Number', y: 'Number', z: 'Number', h: 'Number' }],
  },
};

export function toPublicLeaderboardEntry(doc: MongoLeaderboardDoc): LeaderboardEntry {
  return {
    id: doc.entryId,
    playerName: doc.playerName,
    trackId: doc.trackId,
    weatherId: doc.weatherId,
    carName: doc.carName,
    totalTimeMs: doc.totalTimeMs,
    bestLapMs: doc.bestLapMs,
    topSpeedKmh: doc.topSpeedKmh,
    driftScore: doc.driftScore,
    createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : doc.createdAt.toISOString(),
    isGhostAvailable: Boolean(doc.ghostFrames && doc.ghostFrames.length > 0),
  };
}

export function toPublicProfile(doc: MongoUserProfileDoc): PlayerProfile {
  return {
    id: doc.userId,
    name: doc.username,
    activeCarId: doc.activeCarId,
    cars: doc.cars,
    personalBests: doc.personalBests,
    totalRaces: doc.totalRaces,
    wins: doc.wins,
    updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : doc.updatedAt.toISOString(),
  };
}
