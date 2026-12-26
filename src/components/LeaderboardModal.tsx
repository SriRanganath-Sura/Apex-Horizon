import { useEffect, useState } from 'react';
import { TRACK_LIST, WEATHER_PRESETS } from '../game/constants';
import { fetchLeaderboardMerged, flushSyncQueue, getPendingSyncCount } from '../game/storage';
import { formatTimeMs } from '../game/tuning';
import type { LeaderboardEntry, TrackId } from '../types/game';

interface LeaderboardModalProps {
  initialTrackId: TrackId;
  latestEntry?: LeaderboardEntry | null;
  onClose: () => void;
}

export function LeaderboardModal({
  initialTrackId,
  latestEntry,
  onClose,
}: LeaderboardModalProps) {
  const [trackId, setTrackId] = useState<TrackId>(initialTrackId);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [pendingCount, setPendingCount] = useState(getPendingSyncCount());

  const load = async (tid: TrackId) => {
    setLoading(true);
    const res = await fetchLeaderboardMerged(tid);
    setEntries(res.entries);
    setOffline(res.offline);
    setPendingCount(getPendingSyncCount());
    setLoading(false);
  };

  useEffect(() => {
    void load(trackId);
  }, [trackId, latestEntry]);

  const handleSync = async () => {
    await flushSyncQueue();
    await load(trackId);
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#06090f]/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Global Leaderboard"
    >
      <div className="flex max-h-[82vh] w-full max-w-2xl flex-col rounded-lg border border-white/15 bg-[#0c1320] p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h2 className="font-display text-xl font-extrabold tracking-wide text-white">
              Leaderboard
            </h2>
            <div className="mt-0.5 text-xs text-slate-400">
              {offline ? 'Offline cache active' : 'Live cloud rankings'}
              {pendingCount > 0 ? ` · ${pendingCount} queued` : ''}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {pendingCount > 0 && (
              <button
                type="button"
                onClick={handleSync}
                className="rounded border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25"
              >
                Sync now
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
            >
              Close
            </button>
          </div>
        </div>

        {/* Track selector tabs */}
        <div className="mt-4 flex gap-1.5" role="tablist" aria-label="Leaderboard tracks">
          {TRACK_LIST.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={trackId === t.id}
              onClick={() => setTrackId(t.id)}
              className={`flex-1 rounded-md border px-3 py-2 text-xs font-semibold transition-colors ${
                trackId === t.id
                  ? 'border-amber-400 bg-amber-500/20 text-white'
                  : 'border-white/10 bg-[#070b12] text-slate-400 hover:text-white'
              }`}
            >
              {t.name}
            </button>
          ))}
        </div>

        {/* Table */}
        <div className="mt-4 flex-1 overflow-y-auto">
          {loading ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Loading times...
            </div>
          ) : entries.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              No times recorded on this circuit yet. Finish a race to set the benchmark.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 pr-2 font-medium">#</th>
                  <th className="py-2 pr-2 font-medium">Driver</th>
                  <th className="py-2 pr-2 font-medium">Conditions</th>
                  <th className="py-2 pr-2 font-medium text-right">Best Lap</th>
                  <th className="py-2 font-medium text-right">Race Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 tabular-nums">
                {entries.map((entry, idx) => (
                  <tr
                    key={entry.id}
                    className={entry.isLocal ? 'bg-amber-500/10' : ''}
                  >
                    <td className="py-2.5 pr-2 font-display font-bold text-slate-300">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 pr-2">
                      <div className="font-semibold text-white">{entry.playerName}</div>
                      <div className="text-[11px] text-slate-400">{entry.carName}</div>
                    </td>
                    <td className="py-2.5 pr-2 text-slate-300">
                      {WEATHER_PRESETS[entry.weatherId]?.label ?? entry.weatherId}
                    </td>
                    <td className="py-2.5 pr-2 text-right font-display text-slate-200">
                      {formatTimeMs(entry.bestLapMs)}
                    </td>
                    <td className="py-2.5 text-right font-display font-bold text-amber-400">
                      {formatTimeMs(entry.totalTimeMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
