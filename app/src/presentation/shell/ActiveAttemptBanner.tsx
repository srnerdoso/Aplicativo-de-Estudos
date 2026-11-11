import React from 'react';

/**
 * Pure helper converting seconds to HH:MM:SS with non-jittering zero padding.
 * Automatically clamps negative values to 00:00:00.
 */
export function formatRemainingClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600).toString().padStart(2, '0');
  const minutes = Math.floor((clamped % 3600) / 60).toString().padStart(2, '0');
  const seconds = (clamped % 60).toString().padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

export interface ActiveAttemptBannerProps {
  readonly simulationTitle: string;
  readonly remainingSeconds: number;
  readonly status: 'in_progress' | 'paused';
  readonly onResumeClick: () => void;
  readonly className?: string;
}

/**
 * Persistent Global Active Attempt Banner (RF-127).
 * Remains visible when the student navigates across sections during an active or paused simulation.
 */
export const ActiveAttemptBanner: React.FC<ActiveAttemptBannerProps> = ({
  simulationTitle,
  remainingSeconds,
  status,
  onResumeClick,
  className = '',
}) => {
  const isPaused = status === 'paused';
  const statusLabel = isPaused ? 'Pausado' : 'Em andamento';

  const [displaySeconds, setDisplaySeconds] = React.useState<number>(remainingSeconds);

  React.useEffect(() => {
    setDisplaySeconds(remainingSeconds);
  }, [remainingSeconds]);

  React.useEffect(() => {
    if (status !== 'in_progress') return;
    const intervalId = setInterval(() => {
      setDisplaySeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(intervalId);
  }, [status]);

  const timeFormatted = formatRemainingClock(displaySeconds);

  return (
    <aside
      role="region"
      aria-label="Simulado em andamento"
      className={`w-full flex items-center justify-between px-4 py-2.5 border-b shadow-sm transition-colors ${
        isPaused
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
          : 'bg-blue-600/10 border-blue-600/30 text-blue-900 dark:text-blue-100'
      } ${className}`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span
          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
            isPaused ? 'bg-amber-500' : 'bg-emerald-500 animate-pulse'
          }`}
          aria-hidden="true"
        />
        <div className="truncate">
          <span className="font-semibold text-sm mr-2">{simulationTitle}</span>
          <span className="text-xs opacity-75 font-medium">({statusLabel})</span>
        </div>
      </div>

      <div className="flex items-center gap-4 shrink-0">
        <div className="flex items-center gap-1.5" title="Tempo restante do simulado">
          <svg
            aria-hidden="true"
            className="w-4 h-4 opacity-70"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <polyline points="12 6 12 12 16 14" />
          </svg>
          <span
            className="tabular-clock font-mono text-sm font-bold tracking-wider"
            aria-live="polite"
          >
            {timeFormatted}
          </span>
        </div>

        <button
          type="button"
          onClick={onResumeClick}
          className="px-3 py-1 text-xs font-semibold rounded-md shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 min-h-[32px] cursor-pointer"
          style={{
            backgroundColor: 'var(--accent-primary)',
            color: 'var(--accent-primary-fg)',
          }}
        >
          {isPaused ? 'Retomar Prova' : 'Ir para Questão Ativa'}
        </button>
      </div>
    </aside>
  );
};
