import { RagIndexingProgress, RagIndexingStage } from '../stores/createSupportingFlowsStore';

export interface RagIndexingToastProps {
  progress: RagIndexingProgress | null;
  onDismiss: () => void;
  onOpenMaterials?: () => void;
}

const STAGE_LABELS: Record<RagIndexingStage, string> = {
  idle: 'Aguardando',
  extracting: 'Extraindo texto',
  chunking: 'Gerando chunks',
  saving: 'Salvando índice',
  done: 'Indexação concluída',
  error: 'Erro na indexação',
};

export function RagIndexingToast({
  progress,
  onDismiss,
  onOpenMaterials,
}: RagIndexingToastProps) {
  if (!progress) {
    return null;
  }

  const clampedPercent = Math.max(0, Math.min(100, Math.round(progress.percent)));
  const isError = progress.stage === 'error';
  const isDone = progress.stage === 'done';
  const canDismiss = !progress.active;
  const stageLabel = STAGE_LABELS[progress.stage];

  const barColor = isError
    ? 'var(--status-danger, #dc2626)'
    : isDone
      ? 'var(--status-success, #16a34a)'
      : 'var(--accent-primary)';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-xl border p-4 shadow-lg space-y-2.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: isError ? 'var(--status-danger, #dc2626)' : 'var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide opacity-75">
            {stageLabel}
          </p>
          <p className="text-sm font-semibold truncate" title={progress.materialTitle}>
            {progress.materialTitle}
          </p>
        </div>

        {canDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Fechar notificação de indexação"
            className="shrink-0 px-2 py-0.5 rounded text-xs font-semibold border cursor-pointer"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            Fechar
          </button>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-xs opacity-80">
          <span className="truncate">{progress.message}</span>
          <span className="shrink-0 font-mono font-semibold ml-2">{clampedPercent}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={clampedPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Progresso da indexação de ${progress.materialTitle}`}
          className="w-full h-2 rounded-full overflow-hidden"
          style={{ backgroundColor: 'var(--border-subtle)' }}
        >
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{
              width: `${clampedPercent}%`,
              backgroundColor: barColor,
            }}
          />
        </div>
      </div>

      {onOpenMaterials && (
        <div className="pt-1 flex justify-end">
          <button
            type="button"
            onClick={onOpenMaterials}
            className="text-xs font-semibold underline cursor-pointer"
            style={{ color: 'var(--accent-primary)' }}
          >
            Ver Materiais
          </button>
        </div>
      )}
    </div>
  );
}
