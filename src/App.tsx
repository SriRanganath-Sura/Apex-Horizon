/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  ConnectionToastStack,
  LocalReconnectBanner,
  type ConnectionToast,
} from './components/ConnectionBanner';
import { GaragePanel } from './components/GaragePanel';
import { LeaderboardModal } from './components/LeaderboardModal';
import { MultiplayerModal } from './components/MultiplayerModal';
import { RaceHUD } from './components/RaceHUD';
import { SettingsModal } from './components/SettingsModal';
import { PauseModal, ResultsModal } from './components/StatusModals';
import { TitleScreen } from './components/TitleScreen';
import { TRACK_LIST } from './game/constants';
import { RacingEngine } from './game/RacingEngine';
import {
  decodeCompactTelemetry,
  encodeCompactTelemetry,
  isValidRoomCode,
  normalizeRoomCode,
  parseRoomCodeFromSearch,
} from './game/roomUtils';
import {
  flushSyncQueue,
  getActiveCar,
  getPendingSyncCount,
  loadGraphicsSettings,
  loadProfile,
  queueLeaderboardSync,
  saveGraphicsSettings,
  saveProfile,
} from './game/storage';
import type {
  CarConfig,
  GameScreen,
  GhostFrame,
  GraphicsSettings,
  InputState,
  LeaderboardEntry,
  PlayerProfile,
  PlayerStatusEvent,
  RaceHudSnapshot,
  RaceResultsSnapshot,
  RemoteTelemetry,
  RoomState,
  TrackId,
  WeatherId,
} from './types/game';

const MP_SESSION_KEY = 'apex_horizon_mp_session';

interface StoredMpSession {
  code: string;
  playerId: string;
  reconnectToken: string;
}

function loadStoredMpSession(): StoredMpSession | null {
  try {
    const raw = window.sessionStorage.getItem(MP_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredMpSession>;
    if (
      typeof parsed.code === 'string' &&
      typeof parsed.playerId === 'string' &&
      typeof parsed.reconnectToken === 'string'
    ) {
      return {
        code: parsed.code,
        playerId: parsed.playerId,
        reconnectToken: parsed.reconnectToken,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredMpSession(session: StoredMpSession | null): void {
  try {
    if (!session) {
      window.sessionStorage.removeItem(MP_SESSION_KEY);
    } else {
      window.sessionStorage.setItem(MP_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Non-fatal in private browsing contexts
  }
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const socketRef = useRef<Socket | null>(null);

  const [profile, setProfile] = useState<PlayerProfile>(() => loadProfile());
  const [settings, setSettings] = useState<GraphicsSettings>(() => loadGraphicsSettings());
  const [trackId, setTrackId] = useState<TrackId>('neon-bay');
  const [weatherId, setWeatherId] = useState<WeatherId>('night');
  const [screen, setScreen] = useState<GameScreen>('title');
  const [hud, setHud] = useState<RaceHudSnapshot | null>(null);
  const [results, setResults] = useState<RaceResultsSnapshot | null>(null);
  const [latestLbEntry, setLatestLbEntry] = useState<LeaderboardEntry | null>(null);
  const [muted, setMuted] = useState(false);
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingSync, setPendingSync] = useState(() => getPendingSyncCount());
  const [webglError, setWebglError] = useState<string | null>(null);

  // Online multiplayer room state
  const [room, setRoom] = useState<RoomState | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [roomBusy, setRoomBusy] = useState(false);
  const [mpConnected, setMpConnected] = useState(false);
  const [localConnStatus, setLocalConnStatus] = useState<'connected' | 'reconnecting' | 'offline'>('connected');
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [connectionToasts, setConnectionToasts] = useState<ConnectionToast[]>([]);

  // Refs to keep callbacks fresh inside the mounted once-only Three.js engine
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const roomRef = useRef<RoomState | null>(null);
  roomRef.current = room;
  const localPlayerIdRef = useRef<string | null>(null);
  localPlayerIdRef.current = localPlayerId;
  const pendingInviteRef = useRef<string | null>(null);
  const toastTimersRef = useRef<number[]>([]);

  const activeCar = getActiveCar(profile);

  const handleRaceFinished = useCallback(
    (res: RaceResultsSnapshot, ghostFrames: GhostFrame[]) => {
      const currentProfile = profileRef.current;
      const car = getActiveCar(currentProfile);
      const prevBest = currentProfile.personalBests[res.trackId];
      const isNewRecord = !prevBest || res.totalTimeMs < prevBest;

      const updatedProfile: PlayerProfile = {
        ...currentProfile,
        totalRaces: currentProfile.totalRaces + 1,
        wins: currentProfile.wins + (res.position === 1 ? 1 : 0),
        personalBests: isNewRecord
          ? { ...currentProfile.personalBests, [res.trackId]: res.totalTimeMs }
          : currentProfile.personalBests,
      };
      setProfile(updatedProfile);
      saveProfile(updatedProfile, true);

      const entry: LeaderboardEntry = {
        id: `lb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        playerName: updatedProfile.name,
        trackId: res.trackId,
        weatherId: res.weatherId,
        carName: car.name,
        totalTimeMs: res.totalTimeMs,
        bestLapMs: res.bestLapMs,
        topSpeedKmh: res.topSpeedKmh,
        driftScore: res.driftScore,
        createdAt: new Date().toISOString(),
        isLocal: true,
      };
      queueLeaderboardSync(entry, ghostFrames);
      setLatestLbEntry(entry);
      setPendingSync(getPendingSyncCount());
      setResults({ ...res, isNewRecord });
      setScreen('gameover');
    },
    []
  );

  // Mount Three.js RacingEngine exactly once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const searchParams = new URLSearchParams(window.location.search);
    const autostart = searchParams.get('autostart') === '1';
    const rawInviteParam = searchParams.get('room');
    const parsedInvite = parseRoomCodeFromSearch(window.location.search);
    if (parsedInvite) {
      pendingInviteRef.current = parsedInvite;
    }

    const engine = new RacingEngine(
      container,
      'neon-bay',
      'night',
      getActiveCar(profileRef.current),
      loadGraphicsSettings(),
      {
        onHudUpdate: (snap) => setHud(snap),
        onRaceFinished: handleRaceFinished,
        onLocalTelemetry: (telemetry: RemoteTelemetry) => {
          socketRef.current?.emit('room:telemetry', encodeCompactTelemetry(telemetry));
        },
        onWebglError: (msg) => setWebglError(msg),
      }
    );
    engineRef.current = engine;

    if (autostart) {
      setScreen('playing');
      engine.setScreen('playing', true);
    } else if (rawInviteParam) {
      setScreen('multiplayer');
      engine.setScreen('multiplayer');
      if (!parsedInvite) {
        setRoomError('Invalid invite link or room code. Enter a 6-character code to join.');
      }
    } else {
      document.body.dataset.state = 'title';
    }

    const pushConnectionToast = (ev: PlayerStatusEvent) => {
      // Avoid noisy toast for our own initial join
      if (ev.playerId === localPlayerIdRef.current && ev.reason === 'joined') return;
      let message = `${ev.name} updated`;
      if (ev.status === 'reconnecting') {
        message = `${ev.name} disconnected (${ev.reason || 'signal lost'}) — holding slot…`;
      } else if (ev.status === 'disconnected') {
        message = ev.aiControlled
          ? `${ev.name} timed out — AI took over`
          : `${ev.name} disconnected (${ev.reason || 'timed out'})`;
      } else if (ev.status === 'left') {
        message = `${ev.name} left the room`;
      } else if (ev.status === 'connected') {
        message = ev.reason === 'reconnected' ? `${ev.name} reconnected` : `${ev.name} joined the grid`;
      }
      const id = `${ev.playerId}-${ev.timestamp}-${Math.random().toString(36).slice(2, 6)}`;
      setConnectionToasts((prev) => [...prev.slice(-2), { id, playerName: ev.name, status: ev.status, message, timestamp: ev.timestamp }]);
      const timer = window.setTimeout(() => {
        setConnectionToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
      toastTimersRef.current.push(timer);
    };

    // Connect Socket.io with automatic exponential backoff reconnection
    try {
      const socket = io({
        path: '/socket.io',
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 600,
        reconnectionDelayMax: 5000,
        randomizationFactor: 0.4,
        timeout: 8000,
      });
      socketRef.current = socket;

      const attemptAutoJoinInvite = () => {
        const autoJoinCode = pendingInviteRef.current;
        if (!autoJoinCode) return;
        pendingInviteRef.current = null;
        setRoomBusy(true);
        setRoomError(null);
        const curProfile = profileRef.current;
        const car = getActiveCar(curProfile);
        socket.emit(
          'room:join',
          {
            code: autoJoinCode,
            name: curProfile.name,
            carName: car.name,
            carVisuals: car.visuals,
          },
          (res: { ok: boolean; room?: RoomState; playerId?: string; reconnectToken?: string; error?: string }) => {
            setRoomBusy(false);
            if (res?.ok && res.room) {
              const pid = res.playerId ?? socket.id ?? null;
              setLocalPlayerId(pid);
              localPlayerIdRef.current = pid;
              if (pid && res.reconnectToken) {
                saveStoredMpSession({
                  code: res.room.code,
                  playerId: pid,
                  reconnectToken: res.reconnectToken,
                });
              }
              setRoom(res.room);
              setTrackId(res.room.trackId);
              setWeatherId(res.room.weatherId);
              engine.setTrack(res.room.trackId, false);
              engine.setWeather(res.room.weatherId);
              setScreen('multiplayer');
              engine.setScreen('multiplayer');
            } else {
              setRoomError(res?.error || 'Could not join that room.');
              setScreen('multiplayer');
              engine.setScreen('multiplayer');
            }
          }
        );
      };

      socket.on('connect', () => {
        setMpConnected(true);
        setLocalConnStatus('connected');
        setReconnectAttempt(0);

        // Priority 1: resume an existing room slot using stored session token
        const stored = loadStoredMpSession();
        if (stored && (!pendingInviteRef.current || pendingInviteRef.current === stored.code)) {
          socket.emit(
            'room:resume',
            stored,
            (res: { ok: boolean; room?: RoomState; playerId?: string; error?: string }) => {
              if (res?.ok && res.room) {
                pendingInviteRef.current = null;
                const pid = res.playerId ?? stored.playerId;
                setLocalPlayerId(pid);
                localPlayerIdRef.current = pid;
                setRoom(res.room);
                setRoomError(null);
                if (res.room.phase === 'lobby' && screenRef.current !== 'playing') {
                  setTrackId(res.room.trackId);
                  setWeatherId(res.room.weatherId);
                  engine.setTrack(res.room.trackId, false);
                  engine.setWeather(res.room.weatherId);
                  setScreen('multiplayer');
                  engine.setScreen('multiplayer');
                }
                // Sync all remote player statuses into the live engine
                for (const p of res.room.players) {
                  engine.setRemotePlayerStatus(p.id, p.status, p.aiControlled);
                }
              } else {
                saveStoredMpSession(null);
                if (roomRef.current) {
                  setRoomError(res?.error || 'Your previous session expired.');
                }
                attemptAutoJoinInvite();
              }
            }
          );
          return;
        }

        // Priority 2: auto-join invite link
        attemptAutoJoinInvite();
      });

      socket.on('disconnect', (reason: string) => {
        setMpConnected(false);
        // Never freeze the race canvas on disconnect — show non-blocking reconnect banner
        if (reason !== 'io client disconnect') {
          setLocalConnStatus('reconnecting');
        }
      });

      socket.io.on('reconnect_attempt', (attempt: number) => {
        setLocalConnStatus('reconnecting');
        setReconnectAttempt(attempt);
      });

      socket.io.on('reconnect_error', () => {
        setLocalConnStatus('reconnecting');
      });

      socket.io.on('reconnect_failed', () => {
        setLocalConnStatus('offline');
      });

      socket.on('player:status', (ev: PlayerStatusEvent) => {
        if (!ev || !ev.playerId) return;
        pushConnectionToast(ev);
        engine.setRemotePlayerStatus(ev.playerId, ev.status, ev.aiControlled);
      });

      socket.on('room:updated', (nextRoom: RoomState) => {
        setRoom(nextRoom);
        if (nextRoom.phase === 'lobby') {
          setTrackId(nextRoom.trackId);
          setWeatherId(nextRoom.weatherId);
          engine.setTrack(nextRoom.trackId, false);
          engine.setWeather(nextRoom.weatherId);
          if (screenRef.current === 'playing' || screenRef.current === 'paused' || screenRef.current === 'gameover') {
            setResults(null);
            setScreen('multiplayer');
            engine.setScreen('multiplayer');
          }
        } else {
          // Keep live remote statuses synchronized even if a single status event was missed
          for (const p of nextRoom.players) {
            if (p.id !== localPlayerIdRef.current) {
              engine.setRemotePlayerStatus(p.id, p.status, p.aiControlled);
            }
          }
          if (screenRef.current === 'gameover') {
            // Preserve recorded finish times and update disconnect/DNF badges live
            setResults((prev) => {
              if (!prev || prev.roomCode !== nextRoom.code) return prev;
              const myId = localPlayerIdRef.current;
              const prevById = new Map(prev.standings.map((s) => [s.id, s]));
              const updatedStandings = [...nextRoom.players]
                .sort((a, b) => {
                  if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
                  if (a.finished) return -1;
                  if (b.finished) return 1;
                  return b.totalProgress - a.totalProgress;
                })
                .map((p) => {
                  const prevRow = prevById.get(p.id);
                  const finishTimeMs = p.finished
                    ? p.finishTimeMs
                    : prevRow?.finishTimeMs ?? prev.totalTimeMs;
                  const dnf =
                    !p.finished &&
                    (p.status === 'left' || (p.status === 'disconnected' && !p.aiControlled));
                  return {
                    id: p.id,
                    name: p.name,
                    isPlayer: p.id === myId,
                    color: p.carVisuals.paintColor,
                    finishTimeMs,
                    totalProgress: p.totalProgress,
                    status: p.status,
                    aiControlled: p.aiControlled,
                    dnf,
                  };
                });
              return { ...prev, standings: updatedStandings };
            });
          }
        }
      });

      socket.on('room:race_start', (startedRoom: RoomState) => {
        setRoom(startedRoom);
        setRoomError(null);
        setResults(null);
        setTrackId(startedRoom.trackId);
        setWeatherId(startedRoom.weatherId);
        setScreen('playing');
        engine.startMultiplayerRace(startedRoom, localPlayerIdRef.current || socket.id || '');
      });

      socket.on('room:snapshot', (batch: unknown) => {
        if (!Array.isArray(batch)) return;
        for (const item of batch) {
          const decoded = decodeCompactTelemetry(item);
          if (decoded) engine.applyRemoteTelemetry(decoded);
        }
      });

      socket.on('room:player_left', ({ id }: { id: string }) => {
        engine.removeRemotePlayer(id);
      });

      socket.on('leaderboard:update', (entry: LeaderboardEntry) => {
        setLatestLbEntry(entry);
      });
    } catch {
      // Offline / socket unavailable
    }

    // Sync offline queue on boot & when coming back online
    void flushSyncQueue().then((r) => setPendingSync(r.remaining));

    const handleOnline = () => {
      setOnline(true);
      engine.setSyncStatus(getPendingSyncCount(), true);
      void flushSyncQueue().then((r) => {
        setPendingSync(r.remaining);
        engine.setSyncStatus(r.remaining, true);
      });
    };
    const handleOffline = () => {
      setOnline(false);
      engine.setSyncStatus(getPendingSyncCount(), false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      toastTimersRef.current.forEach((id) => window.clearTimeout(id));
      toastTimersRef.current = [];
      socketRef.current?.disconnect();
      socketRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, [handleRaceFinished]);

  // Measure real RTT latency every 2.5s while inside a multiplayer room lobby
  useEffect(() => {
    if (!room || !mpConnected || room.phase !== 'lobby') return;
    const measurePing = () => {
      const sock = socketRef.current;
      if (!sock || !sock.connected) return;
      const start = performance.now();
      sock.emit('room:ping', () => {
        const rtt = Math.max(1, Math.round(performance.now() - start));
        sock.emit('room:ping_report', rtt);
      });
    };
    measurePing();
    const id = window.setInterval(measurePing, 2500);
    return () => window.clearInterval(id);
  }, [room?.code, room?.phase, mpConnected]);

  // Global keyboard shortcuts (Enter/Space on title, Esc/P pause, C camera, M mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      const cur = screenRef.current;

      if (cur === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        setScreen('playing');
        engineRef.current?.setScreen('playing');
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (cur === 'playing') {
          e.preventDefault();
          setScreen('paused');
          engineRef.current?.setScreen('paused');
        } else if (cur === 'paused') {
          e.preventDefault();
          setScreen('playing');
          engineRef.current?.setScreen('playing');
        } else if (
          cur === 'settings' ||
          cur === 'leaderboard' ||
          cur === 'garage' ||
          cur === 'multiplayer'
        ) {
          e.preventDefault();
          setScreen('title');
          engineRef.current?.setScreen('title');
        }
        return;
      }

      if (e.code === 'KeyC' && cur === 'playing') {
        engineRef.current?.cycleCamera();
      }
      if (e.code === 'KeyM') {
        const nextMuted = engineRef.current?.toggleMute() ?? false;
        setMuted(nextMuted);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const navigate = useCallback((next: GameScreen) => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setScreen(next);
    engineRef.current?.setScreen(next);
  }, []);

  const handleSelectTrack = useCallback((id: TrackId) => {
    setTrackId(id);
    const t = TRACK_LIST.find((x) => x.id === id);
    if (t) {
      setWeatherId(t.defaultWeather);
    }
    engineRef.current?.setTrack(id, true);
  }, []);

  const handleSelectWeather = useCallback((id: WeatherId) => {
    setWeatherId(id);
    engineRef.current?.setWeather(id);
  }, []);

  const handleChangeCar = useCallback((nextCar: CarConfig) => {
    setProfile((prev) => {
      const updatedCars = prev.cars.map((c) => (c.id === nextCar.id ? nextCar : c));
      const updated: PlayerProfile = {
        ...prev,
        cars: updatedCars.length > 0 ? updatedCars : [nextCar],
      };
      saveProfile(updated, true);
      return updated;
    });
    engineRef.current?.updatePlayerCar(nextCar);
    if (roomRef.current) {
      socketRef.current?.emit('room:update_car', {
        carName: nextCar.name,
        carVisuals: nextCar.visuals,
      });
    }
  }, []);

  const handleChangeSettings = useCallback((next: GraphicsSettings) => {
    setSettings(next);
    saveGraphicsSettings(next);
    engineRef.current?.updateGraphics(next);
  }, []);

  const handleChangeDriverName = useCallback((name: string) => {
    setProfile((prev) => {
      const updated = { ...prev, name };
      saveProfile(updated, true);
      return updated;
    });
    if (roomRef.current) {
      socketRef.current?.emit('room:update_car', { name });
    }
  }, []);

  const setUrlRoomCode = useCallback((code: string | null) => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('room', code);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState({}, '', url.pathname + url.search);
  }, []);

  const handleCreateRoom = useCallback(
    (options: { trackId: TrackId; weatherId: WeatherId; includeBots: boolean }) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        setRoomError('Not connected to the multiplayer server yet.');
        return;
      }
      setRoomBusy(true);
      setRoomError(null);
      const curProfile = profileRef.current;
      const car = getActiveCar(curProfile);
      socket.emit(
        'room:create',
        {
          name: curProfile.name,
          carName: car.name,
          carVisuals: car.visuals,
          trackId: options.trackId,
          weatherId: options.weatherId,
          includeBots: options.includeBots,
        },
        (res: { ok: boolean; room?: RoomState; playerId?: string; reconnectToken?: string; error?: string }) => {
          setRoomBusy(false);
          if (res?.ok && res.room) {
            const pid = res.playerId ?? socket.id ?? null;
            setLocalPlayerId(pid);
            localPlayerIdRef.current = pid;
            if (pid && res.reconnectToken) {
              saveStoredMpSession({
                code: res.room.code,
                playerId: pid,
                reconnectToken: res.reconnectToken,
              });
            }
            setRoom(res.room);
            setTrackId(res.room.trackId);
            setWeatherId(res.room.weatherId);
            engineRef.current?.setTrack(res.room.trackId, false);
            engineRef.current?.setWeather(res.room.weatherId);
            setUrlRoomCode(res.room.code);
          } else {
            setRoomError(res?.error || 'Could not create room.');
          }
        }
      );
    },
    [setUrlRoomCode]
  );

  const handleJoinRoom = useCallback(
    (codeOrUrl: string) => {
      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        setRoomError('Not connected to the multiplayer server yet.');
        return;
      }
      const code = normalizeRoomCode(codeOrUrl);
      if (!isValidRoomCode(code)) {
        setRoomError('Enter a valid 6-character room code or paste an invite link.');
        return;
      }
      setRoomBusy(true);
      setRoomError(null);
      const curProfile = profileRef.current;
      const car = getActiveCar(curProfile);
      socket.emit(
        'room:join',
        {
          code,
          name: curProfile.name,
          carName: car.name,
          carVisuals: car.visuals,
        },
        (res: { ok: boolean; room?: RoomState; playerId?: string; reconnectToken?: string; error?: string }) => {
          setRoomBusy(false);
          if (res?.ok && res.room) {
            const pid = res.playerId ?? socket.id ?? null;
            setLocalPlayerId(pid);
            localPlayerIdRef.current = pid;
            if (pid && res.reconnectToken) {
              saveStoredMpSession({
                code: res.room.code,
                playerId: pid,
                reconnectToken: res.reconnectToken,
              });
            }
            setRoom(res.room);
            setTrackId(res.room.trackId);
            setWeatherId(res.room.weatherId);
            engineRef.current?.setTrack(res.room.trackId, false);
            engineRef.current?.setWeather(res.room.weatherId);
            setUrlRoomCode(res.room.code);
          } else {
            setRoomError(res?.error || 'Room not found.');
          }
        }
      );
    },
    [setUrlRoomCode]
  );

  const handleLeaveRoom = useCallback(() => {
    saveStoredMpSession(null);
    socketRef.current?.emit('room:leave');
    setRoom(null);
    setLocalPlayerId(null);
    localPlayerIdRef.current = null;
    setRoomError(null);
    setResults(null);
    setUrlRoomCode(null);
    engineRef.current?.leaveMultiplayer();
    setScreen('title');
    engineRef.current?.setScreen('title');
  }, [setUrlRoomCode]);

  const handleManualReconnect = useCallback(() => {
    const socket = socketRef.current;
    if (!socket) return;
    setLocalConnStatus('reconnecting');
    setReconnectAttempt((a) => a + 1);
    if (!socket.connected) {
      socket.connect();
    }
  }, []);

  const handleUpdateRoomSettings = useCallback(
    (patch: { trackId?: TrackId; weatherId?: WeatherId; includeBots?: boolean }) => {
      socketRef.current?.emit('room:settings', patch);
    },
    []
  );

  const handleToggleReady = useCallback((ready: boolean) => {
    socketRef.current?.emit('room:ready', ready);
  }, []);

  const handleStartMultiplayerRace = useCallback(() => {
    const socket = socketRef.current;
    if (!socket || !roomRef.current) return;
    setRoomBusy(true);
    setRoomError(null);
    socket.emit('room:start', (res: { ok: boolean; error?: string }) => {
      setRoomBusy(false);
      if (!res?.ok) {
        setRoomError(res?.error || 'Could not start race.');
      }
    });
  }, []);

  const handleReturnToLobby = useCallback(() => {
    socketRef.current?.emit('room:return_lobby');
    setResults(null);
    setScreen('multiplayer');
    engineRef.current?.setScreen('multiplayer');
  }, []);

  const handleRestart = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setScreen('playing');
    engineRef.current?.restartRace();
  }, []);

  const handleNextTrack = useCallback(() => {
    const idx = TRACK_LIST.findIndex((t) => t.id === trackId);
    const next = TRACK_LIST[(idx + 1) % TRACK_LIST.length];
    setTrackId(next.id);
    setWeatherId(next.defaultWeather);
    engineRef.current?.setTrack(next.id, true);
    setScreen('playing');
    engineRef.current?.setScreen('playing');
  }, [trackId]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = engineRef.current?.toggleMute() ?? false;
    setMuted(nextMuted);
  }, []);

  const handleTouchInput = useCallback((partial: Partial<InputState>) => {
    engineRef.current?.setTouchInput(partial);
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#090d14]">
      {/* Dedicated isolated WebGL mount container */}
      <div ref={mountRef} className="fixed inset-0 h-full w-full" />

      {webglError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#090d14] p-6 text-center">
          <div className="max-w-sm space-y-3 rounded-lg border border-white/15 bg-[#0c1320] p-6">
            <h1 className="font-display text-xl font-bold text-white">Graphics Unavailable</h1>
            <p className="text-sm text-slate-300">{webglError}</p>
          </div>
        </div>
      )}

      {screen === 'title' && (
        <TitleScreen
          trackId={trackId}
          weatherId={weatherId}
          personalBestMs={profile.personalBests[trackId]}
          driverName={profile.name}
          carName={activeCar.name}
          syncPendingCount={pendingSync}
          online={online}
          onSelectTrack={handleSelectTrack}
          onSelectWeather={handleSelectWeather}
          onStartRace={() => navigate('playing')}
          onOpenGarage={() => navigate('garage')}
          onOpenMultiplayer={() => navigate('multiplayer')}
          onOpenLeaderboard={() => navigate('leaderboard')}
          onOpenSettings={() => navigate('settings')}
        />
      )}

      {screen === 'garage' && (
        <GaragePanel
          car={activeCar}
          weatherId={weatherId}
          onChangeCar={handleChangeCar}
          onBack={() => navigate('title')}
          onRace={() => navigate('playing')}
        />
      )}

      <LocalReconnectBanner
        status={localConnStatus}
        attempt={reconnectAttempt}
        roomCode={room?.code}
        onReconnect={handleManualReconnect}
      />
      <ConnectionToastStack toasts={connectionToasts} inRace={screen === 'playing'} />

      {screen === 'playing' && hud && engineRef.current && (
        <RaceHUD
          hud={hud}
          track={engineRef.current.getCompiledTrack()}
          speedUnit={settings.speedUnit}
          muted={muted}
          roomPlayers={room?.players}
          localPlayerId={localPlayerId}
          onCycleCamera={() => engineRef.current?.cycleCamera()}
          onToggleMute={handleToggleMute}
          onPause={() => navigate('paused')}
          onRestart={handleRestart}
          onTouchInput={handleTouchInput}
        />
      )}

      {screen === 'paused' && (
        <PauseModal
          roomCode={room?.code}
          onResume={() => navigate('playing')}
          onRestart={handleRestart}
          onOpenGarage={() => navigate('garage')}
          onReturnToLobby={room ? handleReturnToLobby : undefined}
          onTitle={() => (room ? handleLeaveRoom() : navigate('title'))}
        />
      )}

      {screen === 'gameover' && results && (
        <ResultsModal
          results={results}
          onRaceAgain={handleRestart}
          onNextTrack={handleNextTrack}
          onLeaderboard={() => navigate('leaderboard')}
          onReturnToLobby={results.roomCode ? handleReturnToLobby : undefined}
          onTitle={() => (results.roomCode ? handleLeaveRoom() : navigate('title'))}
        />
      )}

      {screen === 'multiplayer' && (
        <MultiplayerModal
          room={room}
          localSocketId={localPlayerId}
          connected={mpConnected}
          busy={roomBusy}
          error={roomError}
          driverName={profile.name}
          carName={activeCar.name}
          initialTrackId={trackId}
          initialWeatherId={weatherId}
          onChangeDriverName={handleChangeDriverName}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onUpdateSettings={handleUpdateRoomSettings}
          onToggleReady={handleToggleReady}
          onStartRace={handleStartMultiplayerRace}
          onClearError={() => setRoomError(null)}
          onClose={() => navigate('title')}
        />
      )}

      {screen === 'settings' && (
        <SettingsModal
          settings={settings}
          driverName={profile.name}
          onChangeSettings={handleChangeSettings}
          onChangeDriverName={handleChangeDriverName}
          onClose={() => navigate('title')}
        />
      )}

      {screen === 'leaderboard' && (
        <LeaderboardModal
          initialTrackId={trackId}
          latestEntry={latestLbEntry}
          onClose={() => navigate('title')}
        />
      )}
    </div>
  );
}
