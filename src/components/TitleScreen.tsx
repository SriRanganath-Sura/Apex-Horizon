import { TRACK_LIST, WEATHER_LIST, WEATHER_PRESETS } from '../game/constants';
import { formatTimeMs } from '../game/tuning';
import type { TrackId, WeatherId } from '../types/game';

interface TitleScreenProps {
  trackId: TrackId;
  weatherId: WeatherId;
  personalBestMs?: number;
  driverName: string;
  carName: string;
  syncPendingCount: number;
  online: boolean;
  onSelectTrack: (id: TrackId) => void;
  onSelectWeather: (id: WeatherId) => void;
  onStartRace: () => void;
  onOpenGarage: () => void;
  onOpenMultiplayer: () => void;
  onOpenLeaderboard: () => void;
  onOpenSettings: () => void;
}

export function TitleScreen({
  trackId,
  weatherId,
  personalBestMs,
  driverName,
  carName,
  syncPendingCount,
  online,
  onSelectTrack,
  onSelectWeather,
  onStartRace,
  onOpenGarage,
  onOpenMultiplayer,
  onOpenLeaderboard,
  onOpenSettings,
}: TitleScreenProps) {
  const activeTrack = TRACK_LIST.find((t) => t.id === trackId) ?? TRACK_LIST[0];

  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 md:p-10">
      {/* Measured scrim for guaranteed contrast on left & bottom without hiding 3D car */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'linear-gradient(105deg, rgba(6,10,18,0.82) 0%, rgba(6,10,18,0.42) 44%, rgba(6,10,18,0.08) 76%, rgba(6,10,18,0.3) 100%)',
        }}
      />

      {/* Top row: subtle driver info & secondary utility actions */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-3 text-xs tracking-wide text-slate-200/90 hud-text-shadow">
          <span className="font-semibold text-white">{driverName}</span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span>{carName}</span>
          {!online && (
            <>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="text-amber-300">Offline mode</span>
            </>
          )}
          {syncPendingCount > 0 && online && (
            <>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span className="text-amber-300">{syncPendingCount} pending sync</span>
            </>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenLeaderboard}
            className="whitespace-nowrap shrink-0 rounded-md border border-white/15 bg-[#0b111c]/85 px-4 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-amber-400/60 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            Leaderboard
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="whitespace-nowrap shrink-0 rounded-md border border-white/15 bg-[#0b111c]/85 px-4 py-2 text-xs font-semibold text-slate-100 transition-colors hover:border-amber-400/60 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            Settings
          </button>
        </div>
      </div>

      {/* Left-third hero lockup leaving right/center 3D showcase clear */}
      <div className="pointer-events-auto max-w-md space-y-6">
        <div>
          {/* Bespoke inline SVG motorsport emblem */}
          <svg
            viewBox="0 0 420 96"
            className="w-full max-w-[380px] drop-shadow-[0_6px_24px_rgba(0,0,0,0.65)]"
            role="img"
            aria-label="Apex Horizon"
          >
            <path d="M4 18 L48 18 L34 40 L4 40 Z" fill="#f59e0b" />
            <path d="M56 18 L72 18 L58 40 L42 40 Z" fill="#f8fafc" />
            <text
              x="4"
              y="76"
              fill="#f8fafc"
              fontFamily="Oxanium, sans-serif"
              fontWeight="800"
              fontSize="48"
              letterSpacing="3"
            >
              APEX
            </text>
            <text
              x="146"
              y="76"
              fill="#f59e0b"
              fontFamily="Oxanium, sans-serif"
              fontWeight="700"
              fontSize="40"
              letterSpacing="2"
            >
              HORIZON
            </text>
            <line x1="4" y1="88" x2="365" y2="88" stroke="#f59e0b" strokeWidth="2.5" strokeOpacity="0.85" />
          </svg>

          <p className="mt-3 text-sm leading-relaxed text-slate-200/90 hud-text-shadow">
            {activeTrack.description}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-300 tabular-nums hud-text-shadow">
            <span>{activeTrack.region}</span>
            <span aria-hidden="true">·</span>
            <span>{activeTrack.distanceLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{activeTrack.laps} laps</span>
            {personalBestMs ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">Best {formatTimeMs(personalBestMs)}</span>
              </>
            ) : null}
          </div>
        </div>

        {/* Track selector */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-300">Circuit</div>
          <div className="grid grid-cols-3 gap-1.5" role="tablist" aria-label="Select track">
            {TRACK_LIST.map((t) => {
              const active = t.id === trackId;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectTrack(t.id)}
                  className={`rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    active
                      ? 'border-amber-400 bg-amber-500/20 text-white'
                      : 'border-white/12 bg-[#0b111c]/78 text-slate-300 hover:border-white/30 hover:text-white'
                  }`}
                >
                  <div className="truncate font-display text-xs font-bold leading-tight">
                    {t.name.split(' ')[0]}
                  </div>
                  <div className="truncate text-[11px] text-slate-300/80">
                    {t.distanceLabel}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Weather & Time selector */}
        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-300">Conditions</div>
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Select weather and time">
            {WEATHER_LIST.map((wid) => {
              const active = wid === weatherId;
              return (
                <button
                  key={wid}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectWeather(wid)}
                  className={`whitespace-nowrap shrink-0 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 ${
                    active
                      ? 'border-amber-400 bg-amber-500/20 text-white'
                      : 'border-white/12 bg-[#0b111c]/78 text-slate-300 hover:border-white/30 hover:text-white'
                  }`}
                >
                  {WEATHER_PRESETS[wid].label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Primary actions (<= 3 menu buttons) */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            data-start="true"
            onClick={onStartRace}
            className="whitespace-nowrap shrink-0 rounded-md bg-amber-500 px-8 py-3 font-display text-sm font-extrabold tracking-wider text-slate-950 transition-transform hover:bg-amber-400 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
          >
            Race
          </button>
          <button
            type="button"
            onClick={onOpenMultiplayer}
            className="whitespace-nowrap shrink-0 rounded-md border border-amber-400/55 bg-[#0b111c]/88 px-5 py-3 font-display text-sm font-bold tracking-wider text-amber-300 transition-colors hover:border-amber-300 hover:bg-amber-500/15 hover:text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            Multiplayer
          </button>
          <button
            type="button"
            onClick={onOpenGarage}
            className="whitespace-nowrap shrink-0 rounded-md border border-white/25 bg-[#0b111c]/88 px-5 py-3 font-display text-sm font-bold tracking-wider text-white transition-colors hover:border-amber-400 hover:text-amber-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400"
          >
            Garage
          </button>
        </div>
      </div>

      {/* Flat borderless bottom control hint line */}
      <div className="text-xs tracking-wide text-slate-300/90 hud-text-shadow">
        WASD / Arrows Drive · Shift Nitro · Space Drift · C Camera · R Reset · Esc Pause
      </div>
    </div>
  );
}
