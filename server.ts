import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { Server as SocketIOServer } from 'socket.io';
import {
  MONGOOSE_SCHEMA_BLUEPRINT,
  toPublicLeaderboardEntry,
  toPublicProfile,
  type MongoLeaderboardDoc,
  type MongoUserProfileDoc,
} from './src/server/schema.ts';
import {
  MAX_ROOM_PLAYERS,
  decodeCompactTelemetry,
  encodeCompactTelemetry,
  generateRoomCode,
  normalizeRoomCode,
  type CompactTuple,
} from './src/game/roomUtils.ts';
import type {
  CarConfig,
  CarVisuals,
  GhostFrame,
  RoomPlayer,
  RoomState,
  TrackId,
  WeatherId,
} from './src/types/game.ts';

interface PersistentStore {
  profiles: Record<string, MongoUserProfileDoc>;
  leaderboards: MongoLeaderboardDoc[];
  ghosts: Partial<Record<TrackId, { playerName: string; lapTimeMs: number; frames: GhostFrame[] }>>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const SEED_LEADERBOARD: MongoLeaderboardDoc[] = [
  {
    entryId: 'seed-nb-1',
    playerName: 'K. Takahashi',
    trackId: 'neon-bay',
    weatherId: 'night',
    carName: 'Apex GT-R',
    totalTimeMs: 112450,
    bestLapMs: 36120,
    topSpeedKmh: 318,
    driftScore: 4820,
    createdAt: '2026-11-18T21:14:00.000Z',
  },
  {
    entryId: 'seed-nb-2',
    playerName: 'M. Vega',
    trackId: 'neon-bay',
    weatherId: 'night',
    carName: 'Valkyrie GT-R',
    totalTimeMs: 116890,
    bestLapMs: 37980,
    topSpeedKmh: 309,
    driftScore: 3910,
    createdAt: '2026-11-22T02:40:00.000Z',
  },
  {
    entryId: 'seed-nb-3',
    playerName: 'S. Park',
    trackId: 'neon-bay',
    weatherId: 'rain',
    carName: 'Valkyrie GT-R',
    totalTimeMs: 121340,
    bestLapMs: 39450,
    topSpeedKmh: 296,
    driftScore: 5340,
    createdAt: '2026-12-01T19:05:00.000Z',
  },
  {
    entryId: 'seed-ap-1',
    playerName: 'E. Lindqvist',
    trackId: 'alpine-pass',
    weatherId: 'sunset',
    carName: 'Valkyrie GT-R',
    totalTimeMs: 119200,
    bestLapMs: 38820,
    topSpeedKmh: 294,
    driftScore: 4120,
    createdAt: '2026-11-19T16:30:00.000Z',
  },
  {
    entryId: 'seed-ap-2',
    playerName: 'L. Rossi',
    trackId: 'alpine-pass',
    weatherId: 'day',
    carName: 'Valkyrie GT-R',
    totalTimeMs: 124610,
    bestLapMs: 40590,
    topSpeedKmh: 287,
    driftScore: 3280,
    createdAt: '2026-11-28T11:20:00.000Z',
  },
  {
    entryId: 'seed-dc-1',
    playerName: 'M. Vega',
    trackId: 'desert-circuit',
    weatherId: 'day',
    carName: 'Valkyrie GT-R',
    totalTimeMs: 108930,
    bestLapMs: 34880,
    topSpeedKmh: 332,
    driftScore: 2640,
    createdAt: '2026-11-25T14:50:00.000Z',
  },
  {
    entryId: 'seed-dc-2',
    playerName: 'A. Moreau',
    trackId: 'desert-circuit',
    weatherId: 'sunset',
    carName: 'Valkyrie GT-R',
    totalTimeMs: 113420,
    bestLapMs: 36740,
    topSpeedKmh: 325,
    driftScore: 2950,
    createdAt: '2026-12-03T18:10:00.000Z',
  },
];

function loadStore(): PersistentStore {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf-8')) as PersistentStore;
      if (Array.isArray(parsed.leaderboards) && parsed.profiles) {
        return parsed;
      }
    }
  } catch {
    // Fall back to clean seed store
  }
  return {
    profiles: {},
    leaderboards: [...SEED_LEADERBOARD],
    ghosts: {},
  };
}

function saveStore(store: PersistentStore): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf-8');
  } catch {
    // Non-fatal in read-only environments
  }
}

const VALID_TRACKS = new Set<TrackId>(['neon-bay', 'alpine-pass', 'desert-circuit']);
const VALID_WEATHERS = new Set<WeatherId>(['day', 'sunset', 'night', 'rain']);

function sanitizeString(value: unknown, maxLen: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: '*' },
    path: '/socket.io',
  });

  const store = loadStore();
  app.use(express.json({ limit: '1mb' }));

  // In-memory authoritative multiplayer rooms keyed by 6-char room code (up to 8 players)
  const rooms = new Map<string, RoomState>();
  const socketToRoom = new Map<string, string>();
  // Per-room dirty compact telemetry queue flushed at a fixed 20 Hz server tick
  const dirtyRoomTelemetry = new Map<string, Map<string, CompactTuple>>();
  const lobbyDirtyAt = new Map<string, number>();

  const sanitizeVisuals = (raw: unknown): CarVisuals => {
    const v = (raw ?? {}) as Partial<CarVisuals>;
    const validFinishes = new Set(['metallic', 'matte', 'pearl']);
    const validRims = new Set(['split-spoke', 'turbo-fan', 'mesh-gt', 'blade-5']);
    const validSpoilers = new Set(['none', 'ducktail', 'gt-wing', 'hyper-aero']);
    return {
      paintColor: typeof v.paintColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.paintColor) ? v.paintColor : '#f59e0b',
      accentColor: typeof v.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.accentColor) ? v.accentColor : '#111827',
      finish: v.finish && validFinishes.has(v.finish) ? v.finish : 'metallic',
      rimStyle: v.rimStyle && validRims.has(v.rimStyle) ? v.rimStyle : 'split-spoke',
      rimColor: typeof v.rimColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.rimColor) ? v.rimColor : '#cbd5e1',
      caliperColor: typeof v.caliperColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.caliperColor) ? v.caliperColor : '#ef4444',
      spoiler: v.spoiler && validSpoilers.has(v.spoiler) ? v.spoiler : 'gt-wing',
      windowTint: typeof v.windowTint === 'number' && Number.isFinite(v.windowTint) ? Math.max(0, Math.min(1, v.windowTint)) : 0.72,
    };
  };

  const leaveCurrentRoom = (socketId: string) => {
    const prevCode = socketToRoom.get(socketId);
    if (!prevCode) return;
    socketToRoom.delete(socketId);

    const room = rooms.get(prevCode);
    if (!room) return;
    room.players = room.players.filter((p) => p.id !== socketId);
    dirtyRoomTelemetry.get(prevCode)?.delete(socketId);

    if (room.players.length === 0) {
      rooms.delete(prevCode);
      dirtyRoomTelemetry.delete(prevCode);
      lobbyDirtyAt.delete(prevCode);
      return;
    }

    // Reassign host if former host left
    if (room.hostId === socketId) {
      room.hostId = room.players[0].id;
      room.players.forEach((p, idx) => {
        p.isHost = idx === 0;
        if (room.phase === 'lobby') p.gridSlot = idx;
      });
    } else if (room.phase === 'lobby') {
      room.players.forEach((p, idx) => {
        p.gridSlot = idx;
      });
    }

    // If a mid-race disconnect leaves only finished drivers, conclude race cleanly
    if (room.phase === 'racing' && room.players.every((pl) => pl.finished)) {
      room.phase = 'finished';
    }

    io.to(`mp:${prevCode}`).emit('room:updated', room);
    io.to(`mp:${prevCode}`).emit('room:player_left', { id: socketId });
  };

  // Fixed 20 Hz server tick: batch all dirty compact telemetry tuples per room into one WebSocket frame
  const TICK_MS = 50;
  const tickTimer = setInterval(() => {
    const now = Date.now();
    dirtyRoomTelemetry.forEach((queue, code) => {
      if (queue.size === 0) return;
      const room = rooms.get(code);
      if (!room || room.phase !== 'racing') {
        queue.clear();
        return;
      }
      const batch = Array.from(queue.values());
      queue.clear();
      io.to(`mp:${code}`).emit('room:snapshot', batch);
    });

    // Throttled lobby ping refresh (max once per 2.5s per room)
    lobbyDirtyAt.forEach((lastAt, code) => {
      if (now - lastAt < 2500) return;
      lobbyDirtyAt.delete(code);
      const room = rooms.get(code);
      if (room && room.phase === 'lobby') {
        io.to(`mp:${code}`).emit('room:updated', room);
      }
    });
  }, TICK_MS);
  if (typeof tickTimer.unref === 'function') tickTimer.unref();

  // REST check for invite link preview / validation
  app.get('/api/rooms/:code', (req, res) => {
    const code = normalizeRoomCode(req.params.code);
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Room not found' });
      return;
    }
    res.json({
      room: {
        code: room.code,
        trackId: room.trackId,
        weatherId: room.weatherId,
        phase: room.phase,
        playerCount: room.players.length,
        maxPlayers: MAX_ROOM_PLAYERS,
      },
    });
  });

  // Socket.io real-time multiplayer rooms & leaderboard broadcast
  io.on('connection', (socket) => {
    socket.on(
      'room:create',
      (
        payload: {
          name?: string;
          carName?: string;
          carVisuals?: CarVisuals;
          trackId?: TrackId;
          weatherId?: WeatherId;
          includeBots?: boolean;
        },
        ack?: (res: { ok: boolean; room?: RoomState; error?: string }) => void
      ) => {
        leaveCurrentRoom(socket.id);
        const existingCodes = new Set(rooms.keys());
        const code = generateRoomCode(existingCodes);
        const trackId: TrackId = payload?.trackId && VALID_TRACKS.has(payload.trackId) ? payload.trackId : 'neon-bay';
        const weatherId: WeatherId = payload?.weatherId && VALID_WEATHERS.has(payload.weatherId) ? payload.weatherId : 'night';

        const host: RoomPlayer = {
          id: socket.id,
          name: sanitizeString(payload?.name, 24, 'Host'),
          carName: sanitizeString(payload?.carName, 32, 'Valkyrie GT-R'),
          carVisuals: sanitizeVisuals(payload?.carVisuals),
          isHost: true,
          ready: true,
          gridSlot: 0,
          finished: false,
          finishTimeMs: 0,
          totalProgress: 0,
        };

        const room: RoomState = {
          code,
          hostId: socket.id,
          trackId,
          weatherId,
          includeBots: payload?.includeBots !== false,
          phase: 'lobby',
          raceStartAtMs: 0,
          players: [host],
        };

        rooms.set(code, room);
        socketToRoom.set(socket.id, code);
        socket.join(`mp:${code}`);
        ack?.({ ok: true, room });
      }
    );

    socket.on(
      'room:join',
      (
        payload: {
          code?: string;
          name?: string;
          carName?: string;
          carVisuals?: CarVisuals;
        },
        ack?: (res: { ok: boolean; room?: RoomState; error?: string }) => void
      ) => {
        const code = normalizeRoomCode(payload?.code ?? '');
        const room = rooms.get(code);
        if (!room) {
          ack?.({ ok: false, error: 'Room code not found. Double-check the 6-character code.' });
          return;
        }
        // Idempotent rejoin if already in room
        const existing = room.players.find((p) => p.id === socket.id);
        if (existing) {
          existing.name = sanitizeString(payload?.name, 24, existing.name);
          existing.carVisuals = sanitizeVisuals(payload?.carVisuals);
          socket.join(`mp:${code}`);
          ack?.({ ok: true, room });
          return;
        }
        if (room.players.length >= MAX_ROOM_PLAYERS) {
          ack?.({ ok: false, error: `This room is full (${MAX_ROOM_PLAYERS}/${MAX_ROOM_PLAYERS} players).` });
          return;
        }
        if (room.phase === 'racing') {
          ack?.({ ok: false, error: 'Race is already in progress. Try again after it finishes.' });
          return;
        }

        leaveCurrentRoom(socket.id);

        const player: RoomPlayer = {
          id: socket.id,
          name: sanitizeString(payload?.name, 24, 'Driver'),
          carName: sanitizeString(payload?.carName, 32, 'Valkyrie GT-R'),
          carVisuals: sanitizeVisuals(payload?.carVisuals),
          isHost: false,
          ready: true,
          gridSlot: room.players.length,
          pingMs: 0,
          finished: false,
          finishTimeMs: 0,
          totalProgress: 0,
        };

        room.players.push(player);
        socketToRoom.set(socket.id, code);
        socket.join(`mp:${code}`);
        io.to(`mp:${code}`).emit('room:updated', room);
        ack?.({ ok: true, room });
      }
    );

    socket.on('room:leave', () => {
      const prevCode = socketToRoom.get(socket.id);
      if (prevCode) socket.leave(`mp:${prevCode}`);
      leaveCurrentRoom(socket.id);
    });

    socket.on(
      'room:settings',
      (payload: { trackId?: TrackId; weatherId?: WeatherId; includeBots?: boolean }) => {
        const code = socketToRoom.get(socket.id);
        if (!code) return;
        const room = rooms.get(code);
        if (!room || room.hostId !== socket.id || room.phase !== 'lobby') return;
        if (payload?.trackId && VALID_TRACKS.has(payload.trackId)) room.trackId = payload.trackId;
        if (payload?.weatherId && VALID_WEATHERS.has(payload.weatherId)) room.weatherId = payload.weatherId;
        if (typeof payload?.includeBots === 'boolean') room.includeBots = payload.includeBots;
        io.to(`mp:${code}`).emit('room:updated', room);
      }
    );

    socket.on('room:ready', (ready: boolean) => {
      const code = socketToRoom.get(socket.id);
      if (!code) return;
      const room = rooms.get(code);
      if (!room) return;
      const p = room.players.find((x) => x.id === socket.id);
      if (!p) return;
      p.ready = Boolean(ready);
      io.to(`mp:${code}`).emit('room:updated', room);
    });

    socket.on(
      'room:update_car',
      (payload: { name?: string; carName?: string; carVisuals?: CarVisuals }) => {
        const code = socketToRoom.get(socket.id);
        if (!code) return;
        const room = rooms.get(code);
        if (!room) return;
        const p = room.players.find((x) => x.id === socket.id);
        if (!p) return;
        if (payload?.name) p.name = sanitizeString(payload.name, 24, p.name);
        if (payload?.carName) p.carName = sanitizeString(payload.carName, 32, p.carName);
        if (payload?.carVisuals) p.carVisuals = sanitizeVisuals(payload.carVisuals);
        io.to(`mp:${code}`).emit('room:updated', room);
      }
    );

    socket.on('room:start', (ack?: (res: { ok: boolean; error?: string }) => void) => {
      const code = socketToRoom.get(socket.id);
      if (!code) {
        ack?.({ ok: false, error: 'Not in a room.' });
        return;
      }
      const room = rooms.get(code);
      if (!room) {
        ack?.({ ok: false, error: 'Room closed.' });
        return;
      }
      if (room.hostId !== socket.id) {
        ack?.({ ok: false, error: 'Only the host can start the race.' });
        return;
      }
      room.phase = 'racing';
      room.raceStartAtMs = Date.now() + 300;
      dirtyRoomTelemetry.set(code, new Map());
      room.players.forEach((p, idx) => {
        p.gridSlot = idx;
        p.finished = false;
        p.finishTimeMs = 0;
        p.totalProgress = -0.02 * (idx + 1);
      });
      io.to(`mp:${code}`).emit('room:race_start', room);
      ack?.({ ok: true });
    });

    socket.on('room:return_lobby', () => {
      const code = socketToRoom.get(socket.id);
      if (!code) return;
      const room = rooms.get(code);
      if (!room) return;
      room.phase = 'lobby';
      dirtyRoomTelemetry.delete(code);
      room.players.forEach((p, idx) => {
        p.gridSlot = idx;
        p.finished = false;
        p.finishTimeMs = 0;
        p.totalProgress = 0;
        p.ready = true;
      });
      io.to(`mp:${code}`).emit('room:updated', room);
    });

    socket.on('room:ping', (ack?: (ts: number) => void) => {
      ack?.(Date.now());
    });

    socket.on('room:ping_report', (rttMs: unknown) => {
      const code = socketToRoom.get(socket.id);
      if (!code) return;
      const room = rooms.get(code);
      if (!room) return;
      const p = room.players.find((x) => x.id === socket.id);
      if (!p) return;
      const clamped = Math.max(1, Math.min(999, Math.round(Number(rttMs) || 0)));
      const isInitial = !p.pingMs;
      if (isInitial || Math.abs((p.pingMs ?? 0) - clamped) >= 2) {
        p.pingMs = clamped;
        if (isInitial && room.phase === 'lobby') {
          io.to(`mp:${code}`).emit('room:updated', room);
        } else if (!lobbyDirtyAt.has(code)) {
          lobbyDirtyAt.set(code, Date.now() - 2000);
        }
      }
    });

    socket.on('room:telemetry', (raw: unknown) => {
      const code = socketToRoom.get(socket.id);
      if (!code) return;
      const room = rooms.get(code);
      if (!room || room.phase !== 'racing') return;
      const p = room.players.find((x) => x.id === socket.id);
      if (!p) return;

      const decoded = decodeCompactTelemetry(raw);
      if (!decoded) return;
      // Enforce sender identity strictly from authenticated socket ID
      const compact = encodeCompactTelemetry({
        ...decoded,
        id: socket.id,
      });

      p.totalProgress = decoded.totalProgress;
      if (decoded.finished && !p.finished) {
        p.finished = true;
        p.finishTimeMs = decoded.finishTimeMs;
        if (room.players.every((pl) => pl.finished)) {
          room.phase = 'finished';
        }
        io.to(`mp:${code}`).emit('room:updated', room);
      }

      let queue = dirtyRoomTelemetry.get(code);
      if (!queue) {
        queue = new Map();
        dirtyRoomTelemetry.set(code, queue);
      }
      queue.set(socket.id, compact);
    });

    socket.on('disconnect', () => {
      leaveCurrentRoom(socket.id);
    });
  });

  // Health & schema metadata endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      engine: process.env.MONGODB_URI ? 'mongodb' : 'local-persistent-json',
      leaderboardsCount: store.leaderboards.length,
      schemas: Object.keys(MONGOOSE_SCHEMA_BLUEPRINT),
    });
  });

  // Get leaderboard (optionally filtered by track)
  app.get('/api/leaderboard', (req, res) => {
    const trackId = req.query.trackId as string | undefined;
    let items = store.leaderboards;
    if (trackId && VALID_TRACKS.has(trackId as TrackId)) {
      items = items.filter((e) => e.trackId === trackId);
    }
    const sorted = [...items]
      .sort((a, b) => a.totalTimeMs - b.totalTimeMs)
      .slice(0, 50)
      .map(toPublicLeaderboardEntry);
    res.json({ entries: sorted });
  });

  // Submit race result & optional ghost replay
  app.post('/api/leaderboard', (req, res) => {
    const body = req.body ?? {};
    const trackId = body.trackId as TrackId;
    const weatherId = body.weatherId as WeatherId;
    if (!VALID_TRACKS.has(trackId) || !VALID_WEATHERS.has(weatherId)) {
      res.status(400).json({ error: 'Invalid trackId or weatherId' });
      return;
    }

    const totalTimeMs = Number(body.totalTimeMs);
    const bestLapMs = Number(body.bestLapMs);
    if (!Number.isFinite(totalTimeMs) || totalTimeMs < 5000 || !Number.isFinite(bestLapMs) || bestLapMs < 2000) {
      res.status(400).json({ error: 'Invalid lap or race duration' });
      return;
    }

    const entryId = sanitizeString(body.id, 64, `lb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const exists = store.leaderboards.find((e) => e.entryId === entryId);
    if (exists) {
      res.json({ entry: toPublicLeaderboardEntry(exists), duplicate: true });
      return;
    }

    const doc: MongoLeaderboardDoc = {
      entryId,
      playerName: sanitizeString(body.playerName, 24, 'Driver'),
      trackId,
      weatherId,
      carName: sanitizeString(body.carName, 32, 'Valkyrie GT-R'),
      totalTimeMs: Math.round(totalTimeMs),
      bestLapMs: Math.round(bestLapMs),
      topSpeedKmh: Math.max(0, Math.min(500, Math.round(Number(body.topSpeedKmh) || 0))),
      driftScore: Math.max(0, Math.round(Number(body.driftScore) || 0)),
      createdAt: new Date().toISOString(),
    };

    store.leaderboards.push(doc);

    // Save ghost if faster than existing track ghost
    if (Array.isArray(body.ghostFrames) && body.ghostFrames.length > 4) {
      const existingGhost = store.ghosts[trackId];
      if (!existingGhost || doc.bestLapMs < existingGhost.lapTimeMs) {
        const sanitizedFrames: GhostFrame[] = body.ghostFrames
          .slice(0, 600)
          .filter(
            (f: GhostFrame) =>
              Number.isFinite(f?.t) &&
              Number.isFinite(f?.x) &&
              Number.isFinite(f?.y) &&
              Number.isFinite(f?.z) &&
              Number.isFinite(f?.h)
          );
        if (sanitizedFrames.length > 4) {
          store.ghosts[trackId] = {
            playerName: doc.playerName,
            lapTimeMs: doc.bestLapMs,
            frames: sanitizedFrames,
          };
          doc.ghostFrames = sanitizedFrames;
        }
      }
    }

    saveStore(store);

    const publicEntry = toPublicLeaderboardEntry(doc);
    io.emit('leaderboard:update', publicEntry);
    res.status(201).json({ entry: publicEntry });
  });

  // Get best ghost replay for a track
  app.get('/api/ghosts/:trackId', (req, res) => {
    const trackId = req.params.trackId as TrackId;
    if (!VALID_TRACKS.has(trackId)) {
      res.status(400).json({ error: 'Invalid trackId' });
      return;
    }
    const ghost = store.ghosts[trackId] ?? null;
    res.json({ ghost });
  });

  // Profile & custom car builds cloud save
  app.get('/api/profile/:userId', (req, res) => {
    const userId = sanitizeString(req.params.userId, 64, '');
    if (!userId || !store.profiles[userId]) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    res.json({ profile: toPublicProfile(store.profiles[userId]) });
  });

  app.put('/api/profile/:userId', (req, res) => {
    const userId = sanitizeString(req.params.userId, 64, '');
    if (!userId) {
      res.status(400).json({ error: 'Invalid userId' });
      return;
    }
    const body = req.body ?? {};
    const existing = store.profiles[userId];
    const now = new Date().toISOString();

    const cars: CarConfig[] = Array.isArray(body.cars) ? body.cars.slice(0, 8) : existing?.cars ?? [];
    const doc: MongoUserProfileDoc = {
      userId,
      username: sanitizeString(body.name, 24, existing?.username ?? 'Driver'),
      activeCarId: sanitizeString(body.activeCarId, 48, existing?.activeCarId ?? 'apex-gt-r'),
      cars,
      personalBests:
        typeof body.personalBests === 'object' && body.personalBests !== null
          ? body.personalBests
          : existing?.personalBests ?? {},
      totalRaces: Math.max(0, Math.round(Number(body.totalRaces) || existing?.totalRaces || 0)),
      wins: Math.max(0, Math.round(Number(body.wins) || existing?.wins || 0)),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    store.profiles[userId] = doc;
    saveStore(store);
    res.json({ profile: toPublicProfile(doc) });
  });

  // Mount Vite middleware in development, static dist in production (including Cloud Run)
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE);
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Apex Horizon server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
