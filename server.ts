import express from 'express';
import { randomBytes, randomUUID } from 'crypto';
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
  formatDisconnectReason,
  generateRoomCode,
  isActiveConnectionStatus,
  normalizeRoomCode,
  type CompactTuple,
} from './src/game/roomUtils.ts';
import type {
  CarConfig,
  CarVisuals,
  GhostFrame,
  PlayerConnectionStatus,
  PlayerStatusEvent,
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
    pingInterval: 10000,
    pingTimeout: 20000,
    connectionStateRecovery: {
      maxDisconnectionDuration: 30000,
      skipMiddlewares: true,
    },
  });

  const store = loadStore();
  app.use(express.json({ limit: '1mb' }));

  // Reconnect grace window keyed to stable player session tokens (not socket.id)
  const RECONNECT_GRACE_MS = 25000;

  interface PlayerSession {
    code: string;
    playerId: string;
    token: string;
    socketId: string | null;
    graceTimer: NodeJS.Timeout | null;
  }

  // In-memory authoritative multiplayer rooms keyed by 6-char room code (up to 8 players)
  const rooms = new Map<string, RoomState>();
  const socketToSession = new Map<string, { code: string; playerId: string }>();
  const sessions = new Map<string, PlayerSession>(); // keyed by playerId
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

  const clearSessionGrace = (playerId: string) => {
    const s = sessions.get(playerId);
    if (s?.graceTimer) {
      clearTimeout(s.graceTimer);
      s.graceTimer = null;
    }
  };

  const deleteSession = (playerId: string) => {
    const s = sessions.get(playerId);
    if (!s) return;
    if (s.graceTimer) {
      clearTimeout(s.graceTimer);
      s.graceTimer = null;
    }
    if (s.socketId) {
      const bound = socketToSession.get(s.socketId);
      if (bound && bound.playerId === playerId) {
        socketToSession.delete(s.socketId);
      }
    }
    sessions.delete(playerId);
  };

  const emitPlayerStatus = (
    code: string,
    player: Pick<RoomPlayer, 'id' | 'name'>,
    status: PlayerConnectionStatus,
    reason?: string,
    aiControlled?: boolean
  ) => {
    const payload: PlayerStatusEvent = {
      playerId: player.id,
      name: player.name,
      status,
      reason: reason ? formatDisconnectReason(reason) : undefined,
      timestamp: Date.now(),
      aiControlled,
    };
    io.to(`mp:${code}`).emit('player:status', payload);
  };

  const reassignHostIfNeeded = (room: RoomState) => {
    const currentHost = room.players.find((p) => p.id === room.hostId);
    if (currentHost && isActiveConnectionStatus(currentHost.status)) {
      room.players.forEach((p) => {
        p.isHost = p.id === room.hostId;
      });
      return;
    }
    // Prefer a connected human, then a reconnecting human, so host control never gets stuck
    const nextHost =
      room.players.find((p) => p.status === 'connected') ??
      room.players.find((p) => p.status === 'reconnecting') ??
      room.players[0];
    if (nextHost) {
      room.hostId = nextHost.id;
      room.players.forEach((p) => {
        p.isHost = p.id === nextHost.id;
      });
    }
  };

  const cleanupRoomIfEmpty = (code: string) => {
    const room = rooms.get(code);
    if (!room) {
      dirtyRoomTelemetry.delete(code);
      lobbyDirtyAt.delete(code);
      return;
    }
    const hasActiveHuman = room.players.some((p) => isActiveConnectionStatus(p.status));
    if (!hasActiveHuman) {
      for (const p of room.players) {
        deleteSession(p.id);
      }
      rooms.delete(code);
      dirtyRoomTelemetry.delete(code);
      lobbyDirtyAt.delete(code);
    }
  };

  const checkRaceFinishedByStatus = (room: RoomState) => {
    if (room.phase !== 'racing') return;
    const connectedHumans = room.players.filter((p) => p.status === 'connected');
    if (connectedHumans.length > 0 && connectedHumans.every((p) => p.finished)) {
      room.phase = 'finished';
    }
  };

  /**
   * Transitions a player on either intentional leave (`left`) or confirmed grace-period timeout (`disconnected`).
   */
  const removeOrTransitionPlayer = (
    code: string,
    playerId: string,
    intentionalLeave: boolean,
    reason: string
  ) => {
    const room = rooms.get(code);
    clearSessionGrace(playerId);
    deleteSession(playerId);

    if (!room) {
      cleanupRoomIfEmpty(code);
      return;
    }

    const player = room.players.find((p) => p.id === playerId);
    if (!player) {
      cleanupRoomIfEmpty(code);
      return;
    }

    dirtyRoomTelemetry.get(code)?.delete(playerId);

    if (intentionalLeave) {
      const formattedReason = formatDisconnectReason(reason);
      if (room.phase === 'lobby') {
        room.players = room.players.filter((p) => p.id !== playerId);
        room.players.forEach((p, idx) => {
          p.gridSlot = idx;
        });
        reassignHostIfNeeded(room);
        emitPlayerStatus(code, player, 'left', formattedReason, false);
        io.to(`mp:${code}`).emit('room:player_left', { id: playerId });
        if (room.players.length > 0) {
          io.to(`mp:${code}`).emit('room:updated', room);
        }
        cleanupRoomIfEmpty(code);
        return;
      }

      if (room.phase === 'racing') {
        player.status = 'left';
        player.disconnectReason = formattedReason;
        player.disconnectedAtMs = Date.now();
        player.aiControlled = false;
        reassignHostIfNeeded(room);
        checkRaceFinishedByStatus(room);
        emitPlayerStatus(code, player, 'left', formattedReason, false);
        if (!player.finished) {
          io.to(`mp:${code}`).emit('room:player_left', { id: playerId });
        }
        io.to(`mp:${code}`).emit('room:updated', room);
        cleanupRoomIfEmpty(code);
        return;
      }

      // Post-race (`finished`): preserve row & recorded finish time
      player.status = 'left';
      player.disconnectReason = formattedReason;
      player.disconnectedAtMs = Date.now();
      player.aiControlled = false;
      reassignHostIfNeeded(room);
      emitPlayerStatus(code, player, 'left', formattedReason, false);
      io.to(`mp:${code}`).emit('room:updated', room);
      cleanupRoomIfEmpty(code);
      return;
    }

    // Confirmed disconnect after grace period expiration
    if (room.phase === 'lobby') {
      room.players = room.players.filter((p) => p.id !== playerId);
      room.players.forEach((p, idx) => {
        p.gridSlot = idx;
      });
      reassignHostIfNeeded(room);
      emitPlayerStatus(code, player, 'disconnected', 'timed out', false);
      io.to(`mp:${code}`).emit('room:player_left', { id: playerId });
      if (room.players.length > 0) {
        io.to(`mp:${code}`).emit('room:updated', room);
      }
      cleanupRoomIfEmpty(code);
      return;
    }

    if (room.phase === 'racing') {
      player.status = 'disconnected';
      player.disconnectedAtMs = Date.now();
      if (player.finished) {
        // Already crossed the finish line: preserve finish time cleanly
        player.disconnectReason = 'timed out';
        player.aiControlled = false;
        emitPlayerStatus(code, player, 'disconnected', 'timed out', false);
      } else {
        // Mid-race confirmed drop: hand vehicle over to AI driver (marked AI/DC)
        player.disconnectReason = 'timed out — AI took over';
        player.aiControlled = true;
        emitPlayerStatus(code, player, 'disconnected', 'timed out — AI took over', true);
      }
      reassignHostIfNeeded(room);
      checkRaceFinishedByStatus(room);
      io.to(`mp:${code}`).emit('room:updated', room);
      cleanupRoomIfEmpty(code);
      return;
    }

    // Post-race (`finished`): preserve recorded finish time and mark row Disconnected
    player.status = 'disconnected';
    player.disconnectReason = 'timed out';
    player.disconnectedAtMs = Date.now();
    player.aiControlled = false;
    reassignHostIfNeeded(room);
    emitPlayerStatus(code, player, 'disconnected', 'timed out', false);
    io.to(`mp:${code}`).emit('room:updated', room);
    cleanupRoomIfEmpty(code);
  };

  const leaveSocketCurrentRoom = (socketId: string) => {
    const binding = socketToSession.get(socketId);
    if (!binding) return;
    socketToSession.delete(socketId);
    removeOrTransitionPlayer(binding.code, binding.playerId, true, 'left room');
  };

  const getActiveSessionContext = (socketId: string): { code: string; playerId: string; room: RoomState; player: RoomPlayer } | null => {
    const binding = socketToSession.get(socketId);
    if (!binding) return null;
    const room = rooms.get(binding.code);
    if (!room) {
      socketToSession.delete(socketId);
      return null;
    }
    const player = room.players.find((p) => p.id === binding.playerId);
    if (!player) {
      socketToSession.delete(socketId);
      return null;
    }
    return { code: binding.code, playerId: binding.playerId, room, player };
  };

  // Fixed 20 Hz server tick: batch all dirty compact telemetry tuples per room into one WebSocket frame
  const TICK_MS = 50;
  const tickTimer = setInterval(() => {
    try {
      const now = Date.now();
      dirtyRoomTelemetry.forEach((queue, code) => {
        try {
          if (queue.size === 0) return;
          const room = rooms.get(code);
          if (!room || room.phase !== 'racing') {
            queue.clear();
            return;
          }
          // Only broadcast telemetry for active connected human players (not AI/DC or left)
          const batch: CompactTuple[] = [];
          queue.forEach((tuple, pId) => {
            const pl = room.players.find((p) => p.id === pId);
            if (pl && !pl.aiControlled && pl.status !== 'left') {
              batch.push(tuple);
            }
          });
          queue.clear();
          if (batch.length > 0) {
            io.to(`mp:${code}`).emit('room:snapshot', batch);
          }
        } catch (err) {
          console.error(`[tick] room ${code} snapshot error:`, err);
          queue.clear();
        }
      });

      // Throttled lobby ping refresh (max once per 2.5s per room)
      lobbyDirtyAt.forEach((lastAt, code) => {
        try {
          if (now - lastAt < 2500) return;
          lobbyDirtyAt.delete(code);
          const room = rooms.get(code);
          if (room && room.phase === 'lobby') {
            io.to(`mp:${code}`).emit('room:updated', room);
          }
        } catch (err) {
          console.error(`[tick] lobby refresh ${code} error:`, err);
          lobbyDirtyAt.delete(code);
        }
      });
    } catch (err) {
      console.error('[tick] loop error:', err);
    }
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
        playerCount: room.players.filter((p) => isActiveConnectionStatus(p.status)).length,
        maxPlayers: MAX_ROOM_PLAYERS,
      },
    });
  });

  // Safe wrapper so one malformed payload or disconnect race never crashes the socket handler or room loop
  const safeOn = <T extends unknown[]>(label: string, fn: (...args: T) => void) => {
    return (...args: T) => {
      try {
        fn(...args);
      } catch (err) {
        console.error(`[socket:${label}] error:`, err);
      }
    };
  };

  // Socket.io real-time multiplayer rooms & leaderboard broadcast
  io.on('connection', (socket) => {
    socket.on(
      'room:create',
      safeOn(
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
          ack?: (res: { ok: boolean; room?: RoomState; playerId?: string; reconnectToken?: string; error?: string }) => void
        ) => {
          const prev = socketToSession.get(socket.id);
          if (prev) socket.leave(`mp:${prev.code}`);
          leaveSocketCurrentRoom(socket.id);

          const existingCodes = new Set(rooms.keys());
          const code = generateRoomCode(existingCodes);
          const trackId: TrackId = payload?.trackId && VALID_TRACKS.has(payload.trackId) ? payload.trackId : 'neon-bay';
          const weatherId: WeatherId = payload?.weatherId && VALID_WEATHERS.has(payload.weatherId) ? payload.weatherId : 'night';
          const playerId = randomUUID();
          const token = randomBytes(16).toString('hex');

          const host: RoomPlayer = {
            id: playerId,
            name: sanitizeString(payload?.name, 24, 'Host'),
            carName: sanitizeString(payload?.carName, 32, 'Valkyrie GT-R'),
            carVisuals: sanitizeVisuals(payload?.carVisuals),
            isHost: true,
            ready: true,
            gridSlot: 0,
            finished: false,
            finishTimeMs: 0,
            totalProgress: 0,
            status: 'connected',
            aiControlled: false,
          };

          const room: RoomState = {
            code,
            hostId: playerId,
            trackId,
            weatherId,
            includeBots: payload?.includeBots !== false,
            phase: 'lobby',
            raceStartAtMs: 0,
            players: [host],
          };

          rooms.set(code, room);
          sessions.set(playerId, { code, playerId, token, socketId: socket.id, graceTimer: null });
          socketToSession.set(socket.id, { code, playerId });
          socket.join(`mp:${code}`);
          ack?.({ ok: true, room, playerId, reconnectToken: token });
        }
      )
    );

    socket.on(
      'room:join',
      safeOn(
        'room:join',
        (
          payload: {
            code?: string;
            name?: string;
            carName?: string;
            carVisuals?: CarVisuals;
          },
          ack?: (res: { ok: boolean; room?: RoomState; playerId?: string; reconnectToken?: string; error?: string }) => void
        ) => {
          const code = normalizeRoomCode(payload?.code ?? '');
          const room = rooms.get(code);
          if (!room) {
            ack?.({ ok: false, error: 'Room code not found. Double-check the 6-character code.' });
            return;
          }

          // Idempotent rejoin if this socket is already bound to a player in this room
          const ctx = getActiveSessionContext(socket.id);
          if (ctx && ctx.code === code) {
            ctx.player.name = sanitizeString(payload?.name, 24, ctx.player.name);
            ctx.player.carVisuals = sanitizeVisuals(payload?.carVisuals);
            ctx.player.status = 'connected';
            ctx.player.disconnectReason = undefined;
            ctx.player.disconnectedAtMs = undefined;
            socket.join(`mp:${code}`);
            const sess = sessions.get(ctx.playerId);
            ack?.({ ok: true, room, playerId: ctx.playerId, reconnectToken: sess?.token });
            return;
          }

          const activePlayers = room.players.filter((p) => isActiveConnectionStatus(p.status));
          if (activePlayers.length >= MAX_ROOM_PLAYERS) {
            ack?.({ ok: false, error: `This room is full (${MAX_ROOM_PLAYERS}/${MAX_ROOM_PLAYERS} players).` });
            return;
          }
          if (room.phase === 'racing') {
            ack?.({ ok: false, error: 'Race is already in progress. Try again after it finishes.' });
            return;
          }

          const prev = socketToSession.get(socket.id);
          if (prev) socket.leave(`mp:${prev.code}`);
          leaveSocketCurrentRoom(socket.id);

          const playerId = randomUUID();
          const token = randomBytes(16).toString('hex');
          const player: RoomPlayer = {
            id: playerId,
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
            status: 'connected',
            aiControlled: false,
          };

          room.players.push(player);
          sessions.set(playerId, { code, playerId, token, socketId: socket.id, graceTimer: null });
          socketToSession.set(socket.id, { code, playerId });
          socket.join(`mp:${code}`);
          io.to(`mp:${code}`).emit('room:updated', room);
          emitPlayerStatus(code, player, 'connected', 'joined', false);
          ack?.({ ok: true, room, playerId, reconnectToken: token });
        }
      )
    );

    socket.on(
      'room:resume',
      safeOn(
        'room:resume',
        (
          payload: { code?: string; playerId?: string; reconnectToken?: string },
          ack?: (res: { ok: boolean; room?: RoomState; playerId?: string; error?: string }) => void
        ) => {
          const code = normalizeRoomCode(payload?.code ?? '');
          const playerId = typeof payload?.playerId === 'string' ? payload.playerId : '';
          const reconnectToken = typeof payload?.reconnectToken === 'string' ? payload.reconnectToken : '';

          if (!code || !playerId || !reconnectToken) {
            ack?.({ ok: false, error: 'Missing reconnect credentials.' });
            return;
          }

          const session = sessions.get(playerId);
          const room = rooms.get(code);
          if (!session || !room || session.code !== code || session.token !== reconnectToken) {
            ack?.({ ok: false, error: 'Reconnect window expired or room no longer exists.' });
            return;
          }

          const player = room.players.find((p) => p.id === playerId);
          if (!player || player.status === 'left') {
            deleteSession(playerId);
            ack?.({ ok: false, error: 'Player slot is no longer available.' });
            return;
          }

          // Cancel pending disconnect grace timer and reclaim exact room slot
          clearSessionGrace(playerId);
          if (session.socketId && session.socketId !== socket.id) {
            const oldBinding = socketToSession.get(session.socketId);
            if (oldBinding?.playerId === playerId) {
              socketToSession.delete(session.socketId);
            }
          }
          session.socketId = socket.id;
          socketToSession.set(socket.id, { code, playerId });
          socket.join(`mp:${code}`);

          const wasReconnecting = player.status !== 'connected';
          player.status = 'connected';
          player.disconnectReason = undefined;
          player.disconnectedAtMs = undefined;
          player.aiControlled = false;
          reassignHostIfNeeded(room);

          io.to(`mp:${code}`).emit('room:updated', room);
          if (wasReconnecting) {
            emitPlayerStatus(code, player, 'connected', 'reconnected', false);
          }
          ack?.({ ok: true, room, playerId });
        }
      )
    );

    socket.on(
      'room:leave',
      safeOn('room:leave', () => {
        const prev = socketToSession.get(socket.id);
        if (prev) socket.leave(`mp:${prev.code}`);
        leaveSocketCurrentRoom(socket.id);
      })
    );

    socket.on(
      'room:settings',
      safeOn(
        'room:settings',
        (payload: { trackId?: TrackId; weatherId?: WeatherId; includeBots?: boolean }) => {
          const ctx = getActiveSessionContext(socket.id);
          if (!ctx || ctx.room.hostId !== ctx.playerId || ctx.room.phase !== 'lobby') return;
          if (payload?.trackId && VALID_TRACKS.has(payload.trackId)) ctx.room.trackId = payload.trackId;
          if (payload?.weatherId && VALID_WEATHERS.has(payload.weatherId)) ctx.room.weatherId = payload.weatherId;
          if (typeof payload?.includeBots === 'boolean') ctx.room.includeBots = payload.includeBots;
          io.to(`mp:${ctx.code}`).emit('room:updated', ctx.room);
        }
      )
    );

    socket.on(
      'room:ready',
      safeOn('room:ready', (ready: boolean) => {
        const ctx = getActiveSessionContext(socket.id);
        if (!ctx) return;
        ctx.player.ready = Boolean(ready);
        io.to(`mp:${ctx.code}`).emit('room:updated', ctx.room);
      })
    );

    socket.on(
      'room:update_car',
      safeOn(
        'room:update_car',
        (payload: { name?: string; carName?: string; carVisuals?: CarVisuals }) => {
          const ctx = getActiveSessionContext(socket.id);
          if (!ctx) return;
          if (payload?.name) ctx.player.name = sanitizeString(payload.name, 24, ctx.player.name);
          if (payload?.carName) ctx.player.carName = sanitizeString(payload.carName, 32, ctx.player.carName);
          if (payload?.carVisuals) ctx.player.carVisuals = sanitizeVisuals(payload.carVisuals);
          io.to(`mp:${ctx.code}`).emit('room:updated', ctx.room);
        }
      )
    );

    socket.on(
      'room:start',
      safeOn('room:start', (ack?: (res: { ok: boolean; error?: string }) => void) => {
        const ctx = getActiveSessionContext(socket.id);
        if (!ctx) {
          ack?.({ ok: false, error: 'Not in a room.' });
          return;
        }
        if (ctx.room.hostId !== ctx.playerId) {
          ack?.({ ok: false, error: 'Only the host can start the race.' });
          return;
        }
        // Drop any stale disconnected/left rows before launching a fresh race
        ctx.room.players = ctx.room.players.filter((p) => isActiveConnectionStatus(p.status));
        ctx.room.phase = 'racing';
        ctx.room.raceStartAtMs = Date.now() + 300;
        dirtyRoomTelemetry.set(ctx.code, new Map());
        ctx.room.players.forEach((p, idx) => {
          p.gridSlot = idx;
          p.finished = false;
          p.finishTimeMs = 0;
          p.totalProgress = -0.02 * (idx + 1);
          p.aiControlled = false;
          p.disconnectReason = undefined;
          p.disconnectedAtMs = undefined;
        });
        io.to(`mp:${ctx.code}`).emit('room:race_start', ctx.room);
        ack?.({ ok: true });
      })
    );

    socket.on(
      'room:return_lobby',
      safeOn('room:return_lobby', () => {
        const ctx = getActiveSessionContext(socket.id);
        if (!ctx) return;
        // Audit: NEVER close sockets or evict connected/reconnecting players on rematch/lobby return
        ctx.room.players = ctx.room.players.filter((p) => isActiveConnectionStatus(p.status));
        if (ctx.room.players.length === 0) {
          cleanupRoomIfEmpty(ctx.code);
          return;
        }
        ctx.room.phase = 'lobby';
        dirtyRoomTelemetry.delete(ctx.code);
        ctx.room.players.forEach((p, idx) => {
          p.gridSlot = idx;
          p.finished = false;
          p.finishTimeMs = 0;
          p.totalProgress = 0;
          p.ready = true;
          p.aiControlled = false;
          if (p.status === 'connected') {
            p.disconnectReason = undefined;
            p.disconnectedAtMs = undefined;
          }
        });
        reassignHostIfNeeded(ctx.room);
        io.to(`mp:${ctx.code}`).emit('room:updated', ctx.room);
      })
    );

    socket.on(
      'room:ping',
      safeOn('room:ping', (ack?: (ts: number) => void) => {
        ack?.(Date.now());
      })
    );

    socket.on(
      'room:ping_report',
      safeOn('room:ping_report', (rttMs: unknown) => {
        const ctx = getActiveSessionContext(socket.id);
        if (!ctx) return;
        const clamped = Math.max(1, Math.min(999, Math.round(Number(rttMs) || 0)));
        const isInitial = !ctx.player.pingMs;
        if (isInitial || Math.abs((ctx.player.pingMs ?? 0) - clamped) >= 2) {
          ctx.player.pingMs = clamped;
          if (isInitial && ctx.room.phase === 'lobby') {
            io.to(`mp:${ctx.code}`).emit('room:updated', ctx.room);
          } else if (!lobbyDirtyAt.has(ctx.code)) {
            lobbyDirtyAt.set(ctx.code, Date.now() - 2000);
          }
        }
      })
    );

    socket.on(
      'room:telemetry',
      safeOn('room:telemetry', (raw: unknown) => {
        const ctx = getActiveSessionContext(socket.id);
        if (!ctx || ctx.room.phase !== 'racing') return;
        if (ctx.player.aiControlled || ctx.player.status === 'left') return;

        const decoded = decodeCompactTelemetry(raw);
        if (!decoded) return;
        // Enforce sender identity strictly from authenticated session playerId (not socket.id)
        const compact = encodeCompactTelemetry({
          ...decoded,
          id: ctx.playerId,
        });

        ctx.player.totalProgress = decoded.totalProgress;
        if (decoded.finished && !ctx.player.finished) {
          ctx.player.finished = true;
          ctx.player.finishTimeMs = decoded.finishTimeMs;
          checkRaceFinishedByStatus(ctx.room);
          io.to(`mp:${ctx.code}`).emit('room:updated', ctx.room);
        }

        let queue = dirtyRoomTelemetry.get(ctx.code);
        if (!queue) {
          queue = new Map();
          dirtyRoomTelemetry.set(ctx.code, queue);
        }
        queue.set(ctx.playerId, compact);
      })
    );

    socket.on(
      'disconnect',
      safeOn('disconnect', (reason: string) => {
        const binding = socketToSession.get(socket.id);
        if (!binding) return;
        socketToSession.delete(socket.id);

        const { code, playerId } = binding;
        const session = sessions.get(playerId);
        const room = rooms.get(code);
        if (!session || !room) {
          deleteSession(playerId);
          return;
        }
        // Ignore stale disconnect if a newer socket already resumed this session
        if (session.socketId && session.socketId !== socket.id) {
          return;
        }

        const player = room.players.find((p) => p.id === playerId);
        if (!player || player.status === 'left') {
          deleteSession(playerId);
          cleanupRoomIfEmpty(code);
          return;
        }

        // Intentional client namespace disconnect -> immediate clean leave
        if (reason === 'client namespace disconnect') {
          removeOrTransitionPlayer(code, playerId, true, 'left room');
          return;
        }

        // Temporary drop -> enter grace period so brief Wi-Fi hiccups or refreshes reclaim exact slot
        const friendlyReason = formatDisconnectReason(reason);
        session.socketId = null;
        player.status = 'reconnecting';
        player.disconnectReason = friendlyReason;
        player.disconnectedAtMs = Date.now();
        dirtyRoomTelemetry.get(code)?.delete(playerId);
        reassignHostIfNeeded(room);

        emitPlayerStatus(code, player, 'reconnecting', friendlyReason, false);
        io.to(`mp:${code}`).emit('room:updated', room);

        clearSessionGrace(playerId);
        session.graceTimer = setTimeout(() => {
          try {
            removeOrTransitionPlayer(code, playerId, false, 'timed out');
          } catch (err) {
            console.error(`[grace-timer] error for ${playerId}:`, err);
          }
        }, RECONNECT_GRACE_MS);
        if (typeof session.graceTimer.unref === 'function') session.graceTimer.unref();
      })
    );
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
