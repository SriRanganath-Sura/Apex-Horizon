import { useMemo } from 'react';
import { formatTimeMs } from '../game/tuning';
import { StatusBadge } from './ConnectionBanner';
import type { CompiledTrack } from '../game/math';
import type { InputState, RaceHudSnapshot, RoomPlayer } from '../types/game';

interface RaceHUDProps {
  hud: RaceHudSnapshot;
  track: CompiledTrack;
  speedUnit: 'kmh' | 'mph';
  muted: boolean;
  roomPlayers?: RoomPlayer[];
  localPlayerId?: string | null;
  onCycleCamera: () => void;
  onToggleMute: () => void;
  onPause: () => void;
  onRestart: () => void;
  onTouchInput: (partial: Partial<InputState>) => void;
}

export function RaceHUD({
  hud,
  track,
  speedUnit,
  muted,
  roomPlayers,
  localPlayerId,
  onCycleCamera,
  onToggleMute,
  onPause,
  onRestart,
  onTouchInput,
}: RaceHUDProps) {
  const speed = speedUnit === 'mph' ? hud.speedMph : hud.speedKmh;
  const unitLabel = speedUnit === 'mph' ? 'MPH' : 'KM/H';
  const gearLabel = hud.gear === -1 ? 'R' : String(hud.gear);

  // Build SVG minimap path from compiled track spline once per track
  const minimapData = useMemo(() => {
    const pad = 18;
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const spanX = Math.max(maxX - minX, 1);
    const spanZ = Math.max(maxZ - minZ, 1);
    const scale = Math.min((120 - pad * 2) / spanX, (120 - pad * 2) / spanZ);
    const offsetX = (120 - spanX * scale) * 0.5;
    const offsetZ = (120 - spanZ * scale) * 0.5;

    const toSvg = (x: number, z: number): [number, number] => [
      offsetX + (x - minX) * scale,
      120 - (offsetZ + (z - minZ) * scale),
    ];

    const pts = track.samples
      .filter((_, i) => i % 4 === 0)
      .map((s) => {
        const [sx, sy] = toSvg(s.pos.x, s.pos.z);
        return `${sx.toFixed(1)},${sy.toFixed(1)}`;
      });

    const startPt = toSvg(track.samples[0].pos.x, track.samples[0].pos.z);
    return {
      points: pts.join(' '),
      toSvg,
      startPt,
    };
  }, [track]);

  const rpmBars = 14;
  const activeBars = Math.round(hud.rpm * rpmBars);
  const countdownNum = hud.countdown > 0 ? Math.ceil(hud.countdown) : 0;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 md:p-6">
      {/* Subtle nitro edge vignette */}
      {hud.isNitro && (
        <div
          className="pointer-events-none fixed inset-0 -z-10"
          style={{
            boxShadow: 'inset 0 0 110px rgba(56, 189, 248, 0.28)',
          }}
        />
      )}

      {/* Top row: Race telemetry (top-left) & Utility square buttons (top-right) */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-left Position, Lap & Timer cluster */}
        <div className="flex items-center gap-5 rounded-md border border-white/12 bg-[#090d14]/75 px-4 py-2.5">
          <div>
            <div className="text-[10px] font-semibold tracking-widest text-slate-400">
              POS
            </div>
            <div className="font-display text-3xl font-extrabold leading-none tabular-nums text-white hud-text-shadow">
              {hud.position}
              <span className="ml-0.5 text-xs font-bold text-slate-300">
                {hud.position === 1 ? 'ST' : hud.position === 2 ? 'ND' : hud.position === 3 ? 'RD' : 'TH'}
              </span>
              <span className="ml-1 text-base font-semibold text-slate-400">
                / {hud.totalRacers}
              </span>
            </div>
          </div>

          <div className="h-9 w-px bg-white/15" />

          <div>
            <div className="text-[10px] font-semibold tracking-widest text-slate-400">
              LAP
            </div>
            <div className="font-display text-3xl font-extrabold leading-none tabular-nums text-amber-400 hud-text-shadow">
              {hud.lap}
              <span className="text-base font-semibold text-slate-400">
                /{hud.totalLaps}
              </span>
            </div>
          </div>

          <div className="hidden h-9 w-px bg-white/15 sm:block" />

          <div className="hidden sm:block">
            <div className="text-[10px] font-semibold tracking-widest text-slate-400">
              TIME
            </div>
            <div className="font-display text-xl font-bold leading-none tabular-nums text-white">
              {formatTimeMs(hud.raceTimeMs)}
            </div>
            {hud.bestLapMs > 0 && (
              <div className="mt-1 text-[11px] tabular-nums text-slate-300">
                Best {formatTimeMs(hud.bestLapMs)}
              </div>
            )}
          </div>

          {hud.roomCode && (
            <>
              <div className="hidden h-9 w-px bg-white/15 md:block" />
              <div className="hidden md:block">
                <div className="text-[10px] font-semibold tracking-widest text-slate-400">
                  ROOM
                </div>
                <div
                  data-testid="hud-room-code"
                  className="font-display text-base font-bold leading-none tracking-widest text-amber-300 tabular-nums"
                >
                  {hud.roomCode}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Top-right compact square SVG utility buttons + live MP standings */}
        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex items-center gap-2">
            <HudIconButton label={`Camera: ${hud.cameraMode} [C]`} onClick={onCycleCamera}>
              <path d="M4 8h3l2-2h6l2 2h3v10H4V8z" stroke="currentColor" strokeWidth="1.8" fill="none" />
              <circle cx="12" cy="13" r="3" stroke="currentColor" strokeWidth="1.8" fill="none" />
            </HudIconButton>
            <HudIconButton label={muted ? 'Unmute [M]' : 'Mute [M]'} onClick={onToggleMute}>
              <path d="M11 5L6 9H3v6h3l5 4V5z" stroke="currentColor" strokeWidth="1.8" fill="none" />
              {muted ? (
                <path d="M16 9l5 6m0-6l-5 6" stroke="#ef4444" strokeWidth="2" />
              ) : (
                <path d="M16 8.5a5 5 0 010 7" stroke="currentColor" strokeWidth="1.8" fill="none" />
              )}
            </HudIconButton>
            <HudIconButton label="Restart [R]" onClick={onRestart}>
              <path d="M4 12a8 8 0 102.3-5.6L4 8.5" stroke="currentColor" strokeWidth="1.8" fill="none" />
              <path d="M4 4v4.5h4.5" stroke="currentColor" strokeWidth="1.8" fill="none" />
            </HudIconButton>
            <HudIconButton label="Pause [Esc]" onClick={onPause}>
              <rect x="6" y="5" width="4" height="14" fill="currentColor" />
              <rect x="14" y="5" width="4" height="14" fill="currentColor" />
            </HudIconButton>
          </div>

          {hud.roomCode && roomPlayers && roomPlayers.length > 0 && (
            <div
              className="hidden w-52 rounded-md border border-white/12 bg-[#090d14]/78 px-2.5 py-2 md:block"
              aria-label="Live multiplayer standings"
              data-testid="live-mp-leaderboard"
            >
              <div className="mb-1 flex items-center justify-between text-[9px] font-semibold tracking-widest text-slate-400">
                <span>DRIVERS</span>
                <span className="tabular-nums">{roomPlayers.length}</span>
              </div>
              <div className="space-y-1 text-[11px]">
                {[...roomPlayers]
                  .sort((a, b) => {
                    if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
                    if (a.finished) return -1;
                    if (b.finished) return 1;
                    return b.totalProgress - a.totalProgress;
                  })
                  .map((p, i) => {
                    const isSelf = p.id === localPlayerId;
                    const isDropped = p.status === 'disconnected' || p.status === 'left';
                    const isReconnecting = p.status === 'reconnecting';
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between gap-1.5 ${
                          isSelf
                            ? 'font-bold text-amber-300'
                            : isDropped
                            ? 'text-slate-500 opacity-65'
                            : isReconnecting
                            ? 'text-amber-200/85'
                            : 'text-slate-200'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="w-3 shrink-0 font-display text-[10px] text-slate-400 tabular-nums">
                            {i + 1}
                          </span>
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${isDropped ? 'grayscale' : ''}`}
                            style={{ backgroundColor: p.carVisuals.paintColor }}
                            aria-hidden="true"
                          />
                          <span className={`truncate ${p.status === 'left' || (p.status === 'disconnected' && !p.aiControlled) ? 'line-through' : ''}`}>
                            {p.name}
                          </span>
                        </div>
                        {p.status !== 'connected' || p.aiControlled ? (
                          <StatusBadge
                            status={p.status}
                            aiControlled={p.aiControlled}
                            dnf={!p.finished && (p.status === 'left' || (p.status === 'disconnected' && !p.aiControlled))}
                          />
                        ) : (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400"
                            title="Connected"
                            aria-label="Connected"
                          />
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Center transient cues (countdown, wrong way, banners, drift combo) */}
      <div className="pointer-events-none flex flex-col items-center justify-center gap-2">
        {countdownNum > 0 && (
          <div className="font-display text-8xl font-extrabold text-amber-400 hud-text-shadow">
            {countdownNum}
          </div>
        )}

        {hud.wrongWay && (
          <div className="rounded bg-red-600/90 px-4 py-1.5 font-display text-lg font-extrabold tracking-widest text-white">
            WRONG WAY
          </div>
        )}

        {hud.activeBanner && countdownNum === 0 && (
          <div className="font-display text-3xl font-extrabold tracking-wider text-white hud-text-shadow">
            {hud.activeBanner}
          </div>
        )}

        {hud.driftCombo > 15 && (
          <div className="font-display text-xl font-bold text-amber-300 hud-text-shadow tabular-nums">
            DRIFT +{hud.driftCombo}
          </div>
        )}
      </div>

      {/* Bottom row: Minimap (bottom-left) & Speed / Gear / RPM / Nitro (bottom-right) */}
      <div className="flex items-end justify-between gap-4">
        {/* Minimap */}
        <div className="hidden rounded-md border border-white/12 bg-[#090d14]/75 p-2 sm:block">
          <svg viewBox="0 0 120 120" className="h-28 w-28" aria-label="Track minimap">
            <polygon
              points={minimapData.points}
              fill="none"
              stroke="rgba(148,163,184,0.38)"
              strokeWidth="6"
              strokeLinejoin="round"
            />
            <polygon
              points={minimapData.points}
              fill="none"
              stroke="rgba(241,245,249,0.75)"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle cx={minimapData.startPt[0]} cy={minimapData.startPt[1]} r="3.5" fill="#f59e0b" />
            {hud.minimapRacers.map((r) => {
              const [rx, ry] = minimapData.toSvg(r.x, r.z);
              const isReconnecting = r.status === 'reconnecting';
              const isDisconnected = r.status === 'disconnected' || r.status === 'left';
              const isAiDc = Boolean(r.aiControlled);
              return (
                <g key={r.id} opacity={isReconnecting ? 0.55 : isDisconnected && !isAiDc ? 0.35 : 1}>
                  {isReconnecting && (
                    <circle
                      cx={rx}
                      cy={ry}
                      r={6}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth={1.2}
                      strokeDasharray="2 2"
                    />
                  )}
                  <circle
                    cx={rx}
                    cy={ry}
                    r={r.isPlayer ? 5 : 3.5}
                    fill={r.isPlayer ? '#f59e0b' : isDisconnected && !isAiDc ? '#64748b' : r.color}
                    stroke={r.isPlayer ? '#ffffff' : isAiDc ? '#f59e0b' : '#090d14'}
                    strokeWidth={r.isPlayer ? 1.8 : isAiDc ? 1.5 : 1}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Speedometer, Gear, RPM & Nitro Tank */}
        <div className="ml-auto w-60 rounded-md border border-white/12 bg-[#090d14]/78 px-4 py-3">
          <div className="flex items-baseline justify-between">
            <div>
              <span
                className="font-display text-5xl font-extrabold leading-none tabular-nums text-white hud-text-shadow"
                data-testid="hud-speed"
              >
                {speed}
              </span>
              <span className="ml-1.5 text-xs font-semibold text-slate-400">
                {unitLabel}
              </span>
            </div>
            <div className="flex flex-col items-end">
              <span className="text-[10px] font-semibold tracking-widest text-slate-400">
                GEAR
              </span>
              <span className="font-display text-2xl font-extrabold leading-none text-amber-400">
                {gearLabel}
              </span>
            </div>
          </div>

          {/* Segmented RPM tachometer */}
          <div className="mt-2.5 flex gap-1">
            {Array.from({ length: rpmBars }).map((_, i) => {
              const lit = i < activeBars;
              const isRedline = i >= rpmBars - 3;
              return (
                <div
                  key={i}
                  className="h-2 flex-1 rounded-[1px]"
                  style={{
                    backgroundColor: lit
                      ? isRedline
                        ? '#ef4444'
                        : i >= rpmBars - 6
                        ? '#f59e0b'
                        : '#e2e8f0'
                      : 'rgba(148,163,184,0.2)',
                  }}
                />
              );
            })}
          </div>

          {/* Nitro gauge */}
          <div className="mt-2.5 space-y-1">
            <div className="flex items-center justify-between text-[10px] font-semibold tracking-widest">
              <span className={hud.isNitro ? 'text-sky-300' : 'text-slate-400'}>
                NITRO
              </span>
              <span className="tabular-nums text-slate-300">
                {Math.round(hud.nitroRatio * 100)}%
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-sm bg-white/10">
              <div
                className="h-full transition-all duration-75"
                style={{
                  width: `${Math.round(hud.nitroRatio * 100)}%`,
                  backgroundColor: hud.isNitro ? '#38bdf8' : '#0ea5e9',
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Responsive Touch Controls (mobile / narrow screens only) */}
      <div className="pointer-events-auto fixed bottom-24 left-3 right-3 flex items-end justify-between sm:hidden">
        <div className="flex gap-2">
          <button
            type="button"
            aria-label="Steer Left"
            onPointerDown={() => onTouchInput({ steer: -1 })}
            onPointerUp={() => onTouchInput({ steer: 0 })}
            onPointerLeave={() => onTouchInput({ steer: 0 })}
            className="h-14 w-14 rounded-lg border border-white/25 bg-[#090d14]/75 font-display text-xl font-bold text-white active:bg-amber-500 active:text-slate-950"
          >
            ◀
          </button>
          <button
            type="button"
            aria-label="Steer Right"
            onPointerDown={() => onTouchInput({ steer: 1 })}
            onPointerUp={() => onTouchInput({ steer: 0 })}
            onPointerLeave={() => onTouchInput({ steer: 0 })}
            className="h-14 w-14 rounded-lg border border-white/25 bg-[#090d14]/75 font-display text-xl font-bold text-white active:bg-amber-500 active:text-slate-950"
          >
            ▶
          </button>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            aria-label="Nitro"
            onPointerDown={() => onTouchInput({ nitro: true })}
            onPointerUp={() => onTouchInput({ nitro: false })}
            onPointerLeave={() => onTouchInput({ nitro: false })}
            className="h-14 w-14 rounded-lg border border-sky-400/50 bg-sky-500/30 font-display text-xs font-extrabold text-sky-200 active:bg-sky-400 active:text-slate-950"
          >
            N2O
          </button>
          <button
            type="button"
            aria-label="Brake"
            onPointerDown={() => onTouchInput({ brake: 1 })}
            onPointerUp={() => onTouchInput({ brake: 0 })}
            onPointerLeave={() => onTouchInput({ brake: 0 })}
            className="h-14 w-14 rounded-lg border border-red-400/50 bg-red-500/25 font-display text-xs font-extrabold text-red-200 active:bg-red-500 active:text-white"
          >
            BRK
          </button>
          <button
            type="button"
            aria-label="Gas"
            onPointerDown={() => onTouchInput({ throttle: 1 })}
            onPointerUp={() => onTouchInput({ throttle: 0 })}
            onPointerLeave={() => onTouchInput({ throttle: 0 })}
            className="h-14 w-16 rounded-lg border border-amber-400/60 bg-amber-500/35 font-display text-xs font-extrabold text-amber-200 active:bg-amber-500 active:text-slate-950"
          >
            GAS
          </button>
        </div>
      </div>
    </div>
  );
}

function HudIconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.currentTarget.blur();
        onClick();
      }}
      className="flex h-10 w-10 items-center justify-center rounded-md border border-white/15 bg-[#090d14]/80 text-slate-200 transition-colors hover:border-amber-400 hover:text-white"
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}
