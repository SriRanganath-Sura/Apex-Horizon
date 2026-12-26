import { useEffect, useState } from 'react';
import { Check, Copy, Link2, Users, X } from 'lucide-react';
import { TRACK_LIST, WEATHER_LIST, WEATHER_PRESETS } from '../game/constants';
import {
  MAX_ROOM_PLAYERS,
  buildInviteUrl,
  isValidRoomCode,
  normalizeRoomCode,
} from '../game/roomUtils';
import { StatusBadge } from './ConnectionBanner';
import type { RoomState, TrackId, WeatherId } from '../types/game';

interface MultiplayerModalProps {
  room: RoomState | null;
  localSocketId: string | null;
  connected: boolean;
  busy: boolean;
  error: string | null;
  driverName: string;
  carName: string;
  initialTrackId: TrackId;
  initialWeatherId: WeatherId;
  onChangeDriverName: (name: string) => void;
  onCreateRoom: (options: {
    trackId: TrackId;
    weatherId: WeatherId;
    includeBots: boolean;
  }) => void;
  onJoinRoom: (codeOrUrl: string) => void;
  onLeaveRoom: () => void;
  onUpdateSettings: (patch: {
    trackId?: TrackId;
    weatherId?: WeatherId;
    includeBots?: boolean;
  }) => void;
  onToggleReady: (ready: boolean) => void;
  onStartRace: () => void;
  onClearError: () => void;
  onClose: () => void;
}

export function MultiplayerModal({
  room,
  localSocketId,
  connected,
  busy,
  error,
  driverName,
  carName,
  initialTrackId,
  initialWeatherId,
  onChangeDriverName,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onUpdateSettings,
  onToggleReady,
  onStartRace,
  onClearError,
  onClose,
}: MultiplayerModalProps) {
  const [createTrack, setCreateTrack] = useState<TrackId>(initialTrackId);
  const [createWeather, setCreateWeather] = useState<WeatherId>(initialWeatherId);
  const [includeBots, setIncludeBots] = useState(true);
  const [joinInput, setJoinInput] = useState('');
  const [copiedField, setCopiedField] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    setCreateTrack(initialTrackId);
  }, [initialTrackId]);

  useEffect(() => {
    setCreateWeather(initialWeatherId);
  }, [initialWeatherId]);

  useEffect(() => {
    if (!copiedField) return;
    const t = window.setTimeout(() => setCopiedField(null), 1800);
    return () => window.clearTimeout(t);
  }, [copiedField]);

  const copyText = async (text: string, field: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
        setCopiedField(field);
      } finally {
        document.body.removeChild(ta);
      }
    }
  };

  const normalizedJoin = normalizeRoomCode(joinInput);
  const canJoin = connected && !busy && isValidRoomCode(normalizedJoin);

  const localPlayer = room?.players.find((p) => p.id === localSocketId) ?? null;
  const isHost = Boolean(room && localSocketId && room.hostId === localSocketId);
  const inviteUrl =
    room && typeof window !== 'undefined'
      ? buildInviteUrl(window.location.origin, room.code)
      : '';

  const slots = Array.from({ length: MAX_ROOM_PLAYERS }, (_, i) => {
    if (!room) return null;
    return room.players[i] ?? null;
  });

  const activeTrack = TRACK_LIST.find((t) => t.id === (room?.trackId ?? createTrack)) ?? TRACK_LIST[0];
  const readyCount = room ? room.players.filter((p) => p.ready || p.isHost).length : 0;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#06090f]/82 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Online Multiplayer"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-white/15 bg-[#0c1320] p-6 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold tracking-widest text-amber-400">
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>ONLINE MULTIPLAYER</span>
            </div>
            <h2 className="mt-1 font-display text-2xl font-extrabold tracking-wide text-white">
              {room ? `Room ${room.code}` : 'Play With Friends'}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close multiplayer menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/15 text-slate-300 transition-colors hover:border-amber-400 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Connection warning */}
        {!connected && (
          <div className="mt-4 rounded-md border border-amber-400/40 bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-200">
            Connecting to race server… Make sure you are online to create or join a room.
          </div>
        )}

        {/* Inline error */}
        {error && (
          <div
            role="alert"
            className="mt-4 flex items-center justify-between gap-3 rounded-md border border-red-400/40 bg-red-500/12 px-3.5 py-2.5 text-xs text-red-200"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={onClearError}
              className="shrink-0 font-semibold text-red-100 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* State A: Create or Join */}
        {!room && (
          <div className="mt-5 grid gap-5 md:grid-cols-2">
            {/* Create Room */}
            <div className="flex flex-col justify-between rounded-md border border-white/10 bg-[#080d16] p-4">
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-sm font-bold tracking-wider text-white">
                    Create Private Room
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Share a 6-character code or invite link with up to 7 friends.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="mp-driver-name"
                    className="block text-[11px] font-semibold tracking-wider text-slate-300"
                  >
                    Driver Name
                  </label>
                  <input
                    id="mp-driver-name"
                    type="text"
                    maxLength={24}
                    value={driverName}
                    onChange={(e) => onChangeDriverName(e.target.value)}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c1320] px-3 py-2 text-sm text-white outline-none focus:border-amber-400"
                    placeholder="Driver"
                  />
                  <div className="mt-1 text-[11px] text-slate-500">Car: {carName}</div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold tracking-wider text-slate-300">
                    Circuit
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                    {TRACK_LIST.map((t) => {
                      const active = t.id === createTrack;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setCreateTrack(t.id);
                            setCreateWeather(t.defaultWeather);
                          }}
                          className={`rounded-md border px-2 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-amber-400 bg-amber-500/20 text-white'
                              : 'border-white/12 bg-[#0c1320] text-slate-300 hover:border-white/30'
                          }`}
                        >
                          <div className="truncate font-display">{t.name.split(' ')[0]}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold tracking-wider text-slate-300">
                    Conditions
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {WEATHER_LIST.map((wid) => {
                      const active = wid === createWeather;
                      return (
                        <button
                          key={wid}
                          type="button"
                          onClick={() => setCreateWeather(wid)}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? 'border-amber-400 bg-amber-500/20 text-white'
                              : 'border-white/12 bg-[#0c1320] text-slate-300 hover:border-white/30'
                          }`}
                        >
                          {WEATHER_PRESETS[wid].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-200">
                  <input
                    type="checkbox"
                    checked={includeBots}
                    onChange={(e) => setIncludeBots(e.target.checked)}
                    className="h-4 w-4 rounded accent-amber-500"
                  />
                  <span>Fill open grid slots with AI opponents</span>
                </label>
              </div>

              <button
                type="button"
                disabled={!connected || busy}
                onClick={() =>
                  onCreateRoom({
                    trackId: createTrack,
                    weatherId: createWeather,
                    includeBots,
                  })
                }
                className="mt-5 w-full rounded-md bg-amber-500 py-2.5 font-display text-sm font-extrabold tracking-wider text-slate-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? 'Creating…' : 'Create Room'}
              </button>
            </div>

            {/* Join Room */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (canJoin) onJoinRoom(joinInput);
              }}
              className="flex flex-col justify-between rounded-md border border-white/10 bg-[#080d16] p-4"
            >
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-sm font-bold tracking-wider text-white">
                    Join With Code or Link
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Paste a friend’s invite link or type their 6-character room code.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="mp-room-code"
                    className="block text-[11px] font-semibold tracking-wider text-slate-300"
                  >
                    Room Code or Invite URL
                  </label>
                  <input
                    id="mp-room-code"
                    type="text"
                    value={joinInput}
                    onChange={(e) => {
                      setJoinInput(e.target.value);
                      if (error) onClearError();
                    }}
                    placeholder="e.g. K7M2PX or invite link"
                    autoComplete="off"
                    spellCheck={false}
                    className="mt-1 w-full rounded-md border border-white/15 bg-[#0c1320] px-3 py-2.5 font-display text-sm tracking-wider text-white outline-none placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-500 focus:border-amber-400"
                  />
                  {joinInput.trim().length > 0 && (
                    <div className="mt-1.5 text-[11px] text-slate-400 tabular-nums">
                      Parsed code:{' '}
                      <span
                        className={
                          isValidRoomCode(normalizedJoin)
                            ? 'font-display font-bold text-amber-300'
                            : 'text-red-300'
                        }
                      >
                        {normalizedJoin || '—'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="rounded-md border border-white/8 bg-[#0c1320] p-3 text-xs leading-relaxed text-slate-400">
                  Your current garage build (<span className="text-slate-200">{carName}</span>) and
                  paint finish will appear on your friends’ screens automatically.
                </div>
              </div>

              <button
                type="submit"
                disabled={!canJoin}
                className="mt-5 w-full rounded-md border border-amber-400/60 bg-amber-500/15 py-2.5 font-display text-sm font-extrabold tracking-wider text-amber-200 transition-colors hover:bg-amber-500/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy ? 'Joining…' : 'Join Room'}
              </button>
            </form>
          </div>
        )}

        {/* State B: Active Lobby */}
        {room && (
          <div className="mt-5 space-y-5">
            {/* Code + Invite Link bar */}
            <div className="grid gap-3 rounded-md border border-amber-400/25 bg-[#080d16] p-4 sm:grid-cols-[auto_1fr] sm:items-center">
              <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-start sm:gap-1">
                <span className="text-[10px] font-semibold tracking-widest text-slate-400">
                  ROOM CODE
                </span>
                <div className="flex items-center gap-2.5">
                  <span
                    data-testid="room-code"
                    className="font-display text-3xl font-extrabold tracking-[0.2em] text-amber-400 tabular-nums"
                  >
                    {room.code}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText(room.code, 'code')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#0c1320] px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition-colors hover:border-amber-400 hover:text-white"
                  >
                    {copiedField === 'code' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="mp-invite-link"
                  className="flex items-center gap-1.5 text-[10px] font-semibold tracking-widest text-slate-400"
                >
                  <Link2 className="h-3 w-3" aria-hidden="true" />
                  <span>INVITE LINK</span>
                </label>
                <div className="flex gap-2">
                  <input
                    id="mp-invite-link"
                    type="text"
                    readOnly
                    value={inviteUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="min-w-0 flex-1 rounded-md border border-white/12 bg-[#0c1320] px-3 py-1.5 text-xs text-slate-200 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void copyText(inviteUrl, 'link')}
                    className="shrink-0 whitespace-nowrap rounded-md border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 hover:text-white"
                  >
                    {copiedField === 'link' ? 'Copied Link' : 'Copy Link'}
                  </button>
                </div>
              </div>
            </div>

            {/* Track & Conditions */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-white/10 bg-[#080d16] p-3.5">
                <div className="text-[11px] font-semibold tracking-wider text-slate-400">
                  Circuit
                </div>
                {isHost ? (
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {TRACK_LIST.map((t) => {
                      const active = t.id === room.trackId;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() =>
                            onUpdateSettings({ trackId: t.id, weatherId: t.defaultWeather })
                          }
                          className={`rounded-md border px-2 py-1.5 text-left text-[11px] font-semibold transition-colors ${
                            active
                              ? 'border-amber-400 bg-amber-500/20 text-white'
                              : 'border-white/12 bg-[#0c1320] text-slate-300 hover:border-white/30'
                          }`}
                        >
                          <div className="truncate font-display">{t.name.split(' ')[0]}</div>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-1 font-display text-sm font-bold text-white">
                    {activeTrack.name} · {activeTrack.laps} laps
                  </div>
                )}
              </div>

              <div className="rounded-md border border-white/10 bg-[#080d16] p-3.5">
                <div className="text-[11px] font-semibold tracking-wider text-slate-400">
                  Conditions & Grid
                </div>
                {isHost ? (
                  <div className="mt-2 space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {WEATHER_LIST.map((wid) => {
                        const active = wid === room.weatherId;
                        return (
                          <button
                            key={wid}
                            type="button"
                            onClick={() => onUpdateSettings({ weatherId: wid })}
                            className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                              active
                                ? 'border-amber-400 bg-amber-500/20 text-white'
                                : 'border-white/12 bg-[#0c1320] text-slate-300 hover:border-white/30'
                            }`}
                          >
                            {WEATHER_PRESETS[wid].label}
                          </button>
                        );
                      })}
                    </div>
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
                      <input
                        type="checkbox"
                        checked={room.includeBots}
                        onChange={(e) => onUpdateSettings({ includeBots: e.target.checked })}
                        className="h-3.5 w-3.5 rounded accent-amber-500"
                      />
                      <span>Fill open slots with AI</span>
                    </label>
                  </div>
                ) : (
                  <div className="mt-1 text-sm font-semibold text-white">
                    {WEATHER_PRESETS[room.weatherId].label}
                    <span className="ml-2 text-xs font-normal text-slate-400">
                      {room.includeBots ? '· AI fill on' : '· Players only'}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* 8-slot Starting Grid (2 columns x 4 rows) */}
            <div>
              <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
                <span className="font-semibold tracking-wider">Starting Grid (8 Slots)</span>
                <span className="tabular-nums">
                  {readyCount}/{room.players.length} ready · {room.players.length}/{MAX_ROOM_PLAYERS} drivers
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {slots.map((p, idx) => {
                  if (!p) {
                    return (
                      <div
                        key={`open-${idx}`}
                        className="flex items-center justify-between rounded-md border border-dashed border-white/12 bg-[#080d16]/60 px-3 py-2 text-xs text-slate-500"
                      >
                        <span className="font-display font-bold text-slate-600 tabular-nums">
                          P{idx + 1}
                        </span>
                        <span>{room.includeBots ? 'AI Challenger' : 'Open Slot'}</span>
                      </div>
                    );
                  }
                  const isSelf = p.id === localSocketId;
                  const isDropped = p.status === 'disconnected' || p.status === 'left';
                  const isReconnecting = p.status === 'reconnecting';
                  const ping = p.pingMs ?? 0;
                  const pingColor =
                    ping === 0
                      ? 'text-slate-500'
                      : ping < 80
                      ? 'text-emerald-400'
                      : ping < 150
                      ? 'text-amber-300'
                      : 'text-red-400';
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 ${
                        isSelf
                          ? 'border-amber-400/50 bg-amber-500/10'
                          : isReconnecting
                          ? 'border-amber-400/40 bg-amber-500/5 opacity-85'
                          : isDropped
                          ? 'border-white/8 bg-[#080d16]/50 opacity-55'
                          : 'border-white/12 bg-[#080d16]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-display text-xs font-bold text-slate-400 tabular-nums">
                          P{idx + 1}
                        </span>
                        <span
                          className={`h-3.5 w-3.5 shrink-0 rounded-sm border border-white/25 ${
                            isDropped ? 'grayscale' : ''
                          }`}
                          style={{ backgroundColor: p.carVisuals.paintColor }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div
                            className={`truncate text-xs font-semibold ${
                              isDropped ? 'text-slate-400 line-through' : 'text-white'
                            }`}
                          >
                            {p.name}
                            {isSelf && (
                              <span className="ml-1 text-[10px] font-normal text-amber-300">
                                (You)
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 truncate text-[10px] text-slate-400">
                            <span className="truncate">{p.carName}</span>
                            {p.disconnectReason && (isReconnecting || isDropped) && (
                              <span className="shrink-0 text-amber-300/80">
                                · {p.disconnectReason}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[11px] font-semibold">
                        {p.status === 'connected' ? (
                          <>
                            <span className={`font-display text-[10px] tabular-nums ${pingColor}`}>
                              {ping > 0 ? `${ping} ms` : '—'}
                            </span>
                            {p.isHost ? (
                              <span className="text-amber-400">Host</span>
                            ) : p.ready ? (
                              <span className="text-emerald-400">Ready</span>
                            ) : (
                              <span className="text-slate-400">Waiting</span>
                            )}
                          </>
                        ) : (
                          <StatusBadge status={p.status} aiControlled={p.aiControlled} />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer actions */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
              <button
                type="button"
                onClick={onLeaveRoom}
                className="rounded-md border border-white/15 px-4 py-2.5 text-xs font-semibold text-slate-300 transition-colors hover:border-red-400/60 hover:text-red-200"
              >
                Leave Room
              </button>

              <div className="flex items-center gap-2.5">
                {!isHost && localPlayer && (
                  <button
                    type="button"
                    onClick={() => onToggleReady(!localPlayer.ready)}
                    className={`rounded-md border px-5 py-2.5 text-xs font-bold tracking-wider transition-colors ${
                      localPlayer.ready
                        ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                        : 'border-amber-400 bg-amber-500 text-slate-950 hover:bg-amber-400'
                    }`}
                  >
                    {localPlayer.ready ? 'Ready' : 'Mark Ready'}
                  </button>
                )}

                {isHost ? (
                  <button
                    type="button"
                    data-start="true"
                    disabled={busy}
                    onClick={onStartRace}
                    className="rounded-md bg-amber-500 px-7 py-2.5 font-display text-sm font-extrabold tracking-wider text-slate-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
                  >
                    {busy ? 'Starting…' : 'Start Race'}
                  </button>
                ) : (
                  <div className="text-xs text-slate-400">
                    Waiting for host to start the race…
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
