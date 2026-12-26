import { StatusBadge } from './ConnectionBanner';
import { formatTimeMs } from '../game/tuning';
import type { RaceResultsSnapshot } from '../types/game';

export function PauseModal({
  roomCode,
  onResume,
  onRestart,
  onOpenGarage,
  onReturnToLobby,
  onTitle,
}: {
  roomCode?: string;
  onResume: () => void;
  onRestart: () => void;
  onOpenGarage: () => void;
  onReturnToLobby?: () => void;
  onTitle: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#06090f]/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Race Paused"
    >
      <div className="w-full max-w-sm rounded-lg border border-white/15 bg-[#0c1320] p-6 text-center shadow-2xl">
        {roomCode && (
          <div className="mb-1 text-[11px] font-semibold tracking-widest text-amber-400 tabular-nums">
            ROOM {roomCode}
          </div>
        )}
        <h2 className="font-display text-2xl font-extrabold tracking-wider text-white">
          {roomCode ? 'Menu' : 'Paused'}
        </h2>
        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="rounded-md bg-amber-500 py-2.5 font-display text-sm font-extrabold tracking-wider text-slate-950 hover:bg-amber-400"
          >
            Resume
          </button>
          {roomCode && onReturnToLobby ? (
            <button
              type="button"
              onClick={onReturnToLobby}
              className="rounded-md border border-white/20 py-2.5 text-sm font-semibold text-white hover:border-amber-400"
            >
              Back to Lobby
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onRestart}
                className="rounded-md border border-white/20 py-2.5 text-sm font-semibold text-white hover:border-amber-400"
              >
                Restart Race
              </button>
              <button
                type="button"
                onClick={onOpenGarage}
                className="rounded-md border border-white/15 py-2.5 text-sm font-semibold text-slate-200 hover:border-white/35"
              >
                Garage
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onTitle}
            className="rounded-md py-2 text-xs font-medium text-slate-400 hover:text-white"
          >
            {roomCode ? 'Leave Room' : 'Return to Title'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ResultsModal({
  results,
  onRaceAgain,
  onNextTrack,
  onLeaderboard,
  onReturnToLobby,
  onTitle,
}: {
  results: RaceResultsSnapshot;
  onRaceAgain: () => void;
  onNextTrack: () => void;
  onLeaderboard: () => void;
  onReturnToLobby?: () => void;
  onTitle: () => void;
}) {
  const won = results.position === 1;
  const suffix =
    results.position === 1
      ? 'ST'
      : results.position === 2
      ? 'ND'
      : results.position === 3
      ? 'RD'
      : 'TH';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#06090f]/82 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Race Results"
    >
      <div className="w-full max-w-md rounded-lg border border-white/15 bg-[#0c1320] p-6 shadow-2xl">
        <div className="text-center">
          <div className="text-xs font-semibold tracking-widest text-slate-400">
            {results.roomCode ? `ROOM ${results.roomCode} · ${results.trackName}` : results.trackName}
          </div>
          <h2 className="mt-1 font-display text-4xl font-extrabold text-amber-400">
            {results.position}
            <span className="text-xl">{suffix}</span>
            <span className="ml-2 text-2xl text-white">
              {won ? 'VICTORY' : 'FINISH'}
            </span>
          </h2>
          {results.isNewRecord && (
            <div className="mt-1 text-xs font-semibold text-sky-300">
              New personal best · Ghost replay updated
            </div>
          )}
        </div>

        {/* Key race metrics */}
        <div className="mt-5 grid grid-cols-2 gap-3 tabular-nums">
          <div className="rounded-md border border-white/10 bg-[#070b12] p-3">
            <div className="text-[11px] text-slate-400">Race Time</div>
            <div className="font-display text-lg font-bold text-white">
              {formatTimeMs(results.totalTimeMs)}
            </div>
          </div>
          <div className="rounded-md border border-white/10 bg-[#070b12] p-3">
            <div className="text-[11px] text-slate-400">Best Lap</div>
            <div className="font-display text-lg font-bold text-white">
              {formatTimeMs(results.bestLapMs)}
            </div>
          </div>
          <div className="rounded-md border border-white/10 bg-[#070b12] p-3">
            <div className="text-[11px] text-slate-400">Top Speed</div>
            <div className="font-display text-lg font-bold text-white">
              {results.topSpeedKmh} km/h
            </div>
          </div>
          <div className="rounded-md border border-white/10 bg-[#070b12] p-3">
            <div className="text-[11px] text-slate-400">Drift Score</div>
            <div className="font-display text-lg font-bold text-amber-400">
              {results.driftScore.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Standings (supports up to 8 finishers cleanly) */}
        <div className="mt-4 max-h-56 divide-y divide-white/5 overflow-y-auto border-t border-b border-white/10 py-1 pr-1 text-xs tabular-nums">
          {results.standings.map((s, idx) => {
            const isDropped = s.status === 'disconnected' || s.status === 'left';
            const showBadge =
              Boolean(s.dnf) ||
              Boolean(s.aiControlled) ||
              s.status === 'reconnecting' ||
              s.status === 'disconnected' ||
              s.status === 'left';
            return (
              <div
                key={s.id}
                className={`flex items-center justify-between gap-2 py-1.5 ${
                  s.isPlayer
                    ? 'font-bold text-amber-300'
                    : s.dnf || s.status === 'left'
                    ? 'text-slate-500 opacity-70'
                    : isDropped
                    ? 'text-slate-400 opacity-85'
                    : 'text-slate-300'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="w-5 shrink-0 font-display text-slate-400">{idx + 1}.</span>
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-full border border-white/25 ${
                      s.dnf || s.status === 'left' ? 'grayscale' : ''
                    }`}
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  <span className={`truncate ${s.dnf || s.status === 'left' ? 'line-through' : ''}`}>
                    {s.name}
                  </span>
                  {showBadge && (
                    <StatusBadge
                      status={s.status}
                      aiControlled={s.aiControlled}
                      dnf={s.dnf}
                    />
                  )}
                </span>
                <span className="ml-2 shrink-0 font-display">
                  {s.dnf ? 'DNF' : formatTimeMs(s.finishTimeMs)}
                </span>
              </div>
            );
          })}
        </div>

        {/* Actions */}
        {results.roomCode && onReturnToLobby ? (
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={onReturnToLobby}
              className="rounded-md bg-amber-500 py-2.5 font-display text-sm font-extrabold tracking-wider text-slate-950 hover:bg-amber-400"
            >
              Back to Lobby
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="rounded-md border border-white/20 py-2.5 text-sm font-semibold text-white hover:border-amber-400"
            >
              Leave Room
            </button>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={onRaceAgain}
              className="rounded-md bg-amber-500 py-2.5 font-display text-sm font-extrabold tracking-wider text-slate-950 hover:bg-amber-400"
            >
              Race Again
            </button>
            <button
              type="button"
              onClick={onNextTrack}
              className="rounded-md border border-white/20 py-2.5 text-sm font-semibold text-white hover:border-amber-400"
            >
              Next Track
            </button>
            <button
              type="button"
              onClick={onLeaderboard}
              className="rounded-md border border-white/12 py-2 text-xs font-semibold text-slate-200 hover:border-white/30"
            >
              Leaderboard
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="rounded-md border border-white/12 py-2 text-xs font-semibold text-slate-300 hover:text-white"
            >
              Title
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
