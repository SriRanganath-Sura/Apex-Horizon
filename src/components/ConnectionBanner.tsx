import { RefreshCw, Wifi, WifiOff, UserMinus } from 'lucide-react';
import type { PlayerConnectionStatus } from '../types/game';

export interface ConnectionToast {
  id: string;
  playerName: string;
  status: PlayerConnectionStatus;
  message: string;
  timestamp: number;
}

export function StatusBadge({
  status,
  aiControlled,
  dnf,
}: {
  status?: PlayerConnectionStatus;
  aiControlled?: boolean;
  dnf?: boolean;
}) {
  if (dnf) {
    return (
      <span className="inline-flex shrink-0 items-center rounded border border-red-400/40 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-red-300">
        DNF
      </span>
    );
  }
  if (aiControlled) {
    return (
      <span className="inline-flex shrink-0 items-center rounded border border-amber-400/45 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-amber-300">
        AI/DC
      </span>
    );
  }
  if (status === 'reconnecting') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-400/45 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-amber-300">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" aria-hidden="true" />
        Reconnecting…
      </span>
    );
  }
  if (status === 'disconnected') {
    return (
      <span className="inline-flex shrink-0 items-center rounded border border-red-400/40 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-red-300">
        Disconnected
      </span>
    );
  }
  if (status === 'left') {
    return (
      <span className="inline-flex shrink-0 items-center rounded border border-slate-500/40 bg-slate-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-slate-400">
        Left
      </span>
    );
  }
  if (status === 'connected') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-400/35 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-emerald-300">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
        Connected
      </span>
    );
  }
  return null;
}

export function ConnectionToastStack({
  toasts,
  inRace = false,
}: {
  toasts: ConnectionToast[];
  inRace?: boolean;
}) {
  if (toasts.length === 0) return null;
  const posClass = inRace
    ? 'left-4 top-24 md:left-6 md:top-24'
    : 'right-4 top-4 md:right-6 md:top-6';
  return (
    <div
      className={`pointer-events-none fixed z-40 flex max-w-xs flex-col gap-2 ${posClass}`}
      role="status"
      aria-live="polite"
      data-testid="connection-toasts"
    >
      {toasts.map((t) => {
        const style =
          t.status === 'connected'
            ? 'border-emerald-400/45 bg-[#0c1320] text-emerald-200'
            : t.status === 'reconnecting'
            ? 'border-amber-400/50 bg-[#0c1320] text-amber-200'
            : t.status === 'disconnected'
            ? 'border-red-400/50 bg-[#0c1320] text-red-200'
            : 'border-slate-500/45 bg-[#0c1320] text-slate-300';

        const Icon =
          t.status === 'connected'
            ? Wifi
            : t.status === 'reconnecting'
            ? RefreshCw
            : t.status === 'left'
            ? UserMinus
            : WifiOff;

        return (
          <div
            key={t.id}
            className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-xs font-medium shadow-lg ${style}`}
          >
            <Icon
              className={`h-3.5 w-3.5 shrink-0 ${t.status === 'reconnecting' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span className="leading-snug">{t.message}</span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Non-blocking top banner shown when the local player loses Socket.io connection.
 * Never freezes or obscures the 3D racing canvas.
 */
export function LocalReconnectBanner({
  status,
  attempt,
  roomCode,
  onReconnect,
}: {
  status: 'connected' | 'reconnecting' | 'offline';
  attempt: number;
  roomCode?: string;
  onReconnect: () => void;
}) {
  if (status === 'connected' || !roomCode) return null;

  return (
    <div
      className="pointer-events-auto fixed left-1/2 top-4 z-40 flex -translate-x-1/2 items-center gap-3 rounded-md border border-amber-400/60 bg-[#0c1320] px-4 py-2 text-xs text-amber-100 shadow-xl"
      role="alert"
      data-testid="local-reconnect-banner"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
      <div className="leading-tight">
        <div className="font-semibold text-white">
          {status === 'reconnecting'
            ? `Reconnecting to room ${roomCode}…${attempt > 0 ? ` (attempt ${attempt})` : ''}`
            : `Connection lost — room ${roomCode}`}
        </div>
        <div className="text-[11px] text-amber-200/80">
          Your car keeps running locally. Slot held for 25s.
        </div>
      </div>
      <button
        type="button"
        onClick={onReconnect}
        className="ml-1 inline-flex shrink-0 items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-[11px] font-bold tracking-wider text-slate-950 transition-colors hover:bg-amber-400"
      >
        <RefreshCw className="h-3 w-3" aria-hidden="true" />
        Reconnect
      </button>
    </div>
  );
}
