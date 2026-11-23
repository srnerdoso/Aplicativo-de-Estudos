import { useState } from 'react';
import { TrashedEntityType, TrashedItemDto } from '../../application/lifecycle/LifecycleUseCases';
import { BackupSnapshot } from '../../domain/lifecycle/LifecycleDomainModels';

export interface LifecycleBackupPanelProps {
  readonly trashedItems: ReadonlyArray<TrashedItemDto>;
  readonly backupSnapshots: ReadonlyArray<BackupSnapshot>;
  readonly isProcessing: boolean;
  readonly error: string | null;
  readonly successMessage: string | null;
  readonly onRestoreItem: (entityType: TrashedEntityType, id: string) => Promise<void>;
  readonly onRestoreBatch: (trashBatchId: string) => Promise<void>;
  readonly onPermanentlyDeleteItem: (entityType: TrashedEntityType, id: string) => Promise<void>;
  readonly onCreateManualBackup: (label?: string) => Promise<void>;
  readonly onRestoreBackup: (backupId: string) => Promise<void>;
}

function formatEntityType(type: TrashedEntityType): string {
  switch (type) {
    case 'discipline':
      return 'Disciplina';
    case 'subject':
      return 'Assunto';
    case 'subtopic':
      return 'Subtópico';
    case 'question':
      return 'Questão';
    case 'simulation':
      return 'Simulado';
    case 'study_material':
      return 'Material RAG';
    default:
      return type;
  }
}

export function LifecycleBackupPanel({
  trashedItems,
  backupSnapshots,
  isProcessing,
  error,
  successMessage,
  onRestoreItem,
  onRestoreBatch,
  onPermanentlyDeleteItem,
  onCreateManualBackup,
  onRestoreBackup,
}: LifecycleBackupPanelProps) {
  const [backupLabel, setBackupLabel] = useState('');

  return (
    <div className="space-y-6">
      {error && (
        <p
          role="alert"
          className="text-xs px-3 py-2 rounded-md border"
          style={{
            borderColor: 'var(--status-danger, #ef4444)',
            color: 'var(--status-danger, #ef4444)',
          }}
        >
          {error}
        </p>
      )}

      {successMessage && (
        <p
          role="status"
          className="text-xs px-3 py-2 rounded-md border"
          style={{
            borderColor: 'var(--status-success, #16a34a)',
            color: 'var(--status-success, #16a34a)',
          }}
        >
          {successMessage}
        </p>
      )}

      {/* Seção 1 — Lixeira (UC-47 / UC-48) */}
      <section
        aria-labelledby="lb-trash-heading"
        className="p-5 rounded-xl border bg-surface space-y-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <h3 id="lb-trash-heading" className="text-base font-semibold">
            Lixeira ({trashedItems.length})
          </h3>
          <p className="text-xs opacity-75 mt-0.5">
            Itens excluídos preservam lote (TrashBatchId) para restauração integral ou exclusão permanente com Tombstone (L-02).
          </p>
        </div>

        {trashedItems.length === 0 ? (
          <p className="text-xs opacity-65">A lixeira está vazia.</p>
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {trashedItems.map((item) => (
              <li
                key={`${item.entityType}-${item.id}`}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="px-2 py-0.5 rounded-full text-[11px] font-semibold border"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      {formatEntityType(item.entityType)}
                    </span>
                    <p className="text-sm font-medium truncate">{item.title}</p>
                  </div>
                  <p className="text-xs opacity-65">
                    {item.trashBatchId ? `Lote: ${item.trashBatchId}` : 'Sem lote'}
                    {item.deletedAt ? ` · Excluído em: ${new Date(item.deletedAt).toLocaleString()}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => onRestoreItem(item.entityType, item.id)}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
                    style={{
                      borderColor: 'var(--accent-primary)',
                      color: 'var(--accent-primary)',
                    }}
                  >
                    Restaurar
                  </button>
                  {item.trashBatchId && item.entityType === 'discipline' && (
                    <button
                      type="button"
                      disabled={isProcessing}
                      onClick={() => onRestoreBatch(item.trashBatchId!)}
                      className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      Restaurar Lote
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={() => onPermanentlyDeleteItem(item.entityType, item.id)}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
                    style={{
                      borderColor: 'var(--status-danger, #ef4444)',
                      color: 'var(--status-danger, #ef4444)',
                    }}
                  >
                    Excluir Permanentemente
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Seção 2 — Backup Atômico Local (UC-51 / UC-53) */}
      <section
        aria-labelledby="lb-backup-heading"
        className="p-5 rounded-xl border bg-surface space-y-4"
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <div>
          <h3 id="lb-backup-heading" className="text-base font-semibold">
            Backup Atômico Local ({backupSnapshots.length})
          </h3>
          <p className="text-xs opacity-75 mt-0.5">
            Crie snapshots locais verificados por SHA-256 (L-09). Toda restauração gera automaticamente um snapshot de segurança pré-restauração (L-10).
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[200px] max-w-sm space-y-1">
            <label htmlFor="lb-backup-label" className="block text-xs font-medium opacity-80">
              Rótulo do backup (opcional)
            </label>
            <input
              id="lb-backup-label"
              type="text"
              value={backupLabel}
              onChange={(e) => setBackupLabel(e.target.value)}
              disabled={isProcessing}
              placeholder="Ex.: antes-revisao-final"
              className="w-full px-3 py-2 rounded-md border text-sm bg-transparent"
              style={{ borderColor: 'var(--border-subtle)' }}
            />
          </div>
          <button
            type="button"
            disabled={isProcessing}
            onClick={async () => {
              await onCreateManualBackup(backupLabel || undefined);
              setBackupLabel('');
            }}
            className="px-4 py-2 rounded-md text-sm font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-primary-fg)',
            }}
          >
            {isProcessing ? 'Processando...' : 'Criar Backup Manual'}
          </button>
        </div>

        {backupSnapshots.length === 0 ? (
          <p className="text-xs opacity-65">Nenhum snapshot de backup criado ainda.</p>
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {backupSnapshots.map((snap) => (
              <li
                key={snap.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span
                      className="px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase border"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      {snap.kind}
                    </span>
                    <span className="text-sm font-medium truncate">{snap.archivePath}</span>
                  </div>
                  <p className="text-xs opacity-65 font-mono">
                    {snap.sha256Checksum} · Schema v{snap.schemaVersion} ·{' '}
                    {new Date(snap.createdAt).toLocaleString()}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => onRestoreBackup(snap.id)}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  Restaurar Backup
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
