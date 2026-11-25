import { useEffect, useRef, useState } from 'react';
import { TrashedEntityType, TrashedItemDto } from '../../application/lifecycle/LifecycleUseCases';
import {
  BackupKind,
  BackupSnapshot,
  ImportConflictAction,
  ImportFormat,
  ImportPreviewItem,
} from '../../domain/lifecycle/LifecycleDomainModels';

export interface LifecycleBackupPanelProps {
  readonly trashedItems: ReadonlyArray<TrashedItemDto>;
  readonly backupSnapshots: ReadonlyArray<BackupSnapshot>;
  readonly isProcessing: boolean;
  readonly error: string | null;
  readonly successMessage: string | null;
  readonly trashRetentionDays?: number;
  readonly onRestoreItem: (entityType: TrashedEntityType, id: string) => Promise<void>;
  readonly onRestoreBatch: (trashBatchId: string) => Promise<void>;
  readonly onPermanentlyDeleteItem: (entityType: TrashedEntityType, id: string) => Promise<void>;
  readonly onPurgeExpiredTrash?: () => Promise<void>;
  readonly onCreateManualBackup: (label?: string) => Promise<void>;
  readonly onRestoreBackup: (backupId: string) => Promise<void>;
  readonly onPreviewImport?: (format: ImportFormat, rawContent: string) => Promise<ImportPreviewItem[]>;
  readonly onCommitImport?: (
    items: ReadonlyArray<ImportPreviewItem>,
    resolutions: Record<number, ImportConflictAction>,
  ) => Promise<void>;
  readonly onExportData?: (format: ImportFormat) => Promise<string>;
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
    case 'attempt':
      return 'Tentativa';
    case 'study_material':
      return 'Material RAG';
    case 'skill':
      return 'Skill de IA';
    case 'ai_conversation':
      return 'Conversa de IA';
    default:
      return type;
  }
}

export function formatBackupKind(kind: BackupKind): string {
  switch (kind) {
    case 'auto':
      return 'Automático (auto)';
    case 'manual':
      return 'Manual (manual)';
    case 'pre_restore':
      return 'Pré-restauração (pre_restore)';
    default:
      return kind;
  }
}

export function requestBackupRestore(snapshot: BackupSnapshot): BackupSnapshot {
  return snapshot;
}

export function cancelBackupRestore(): null {
  return null;
}

export async function confirmBackupRestore(
  snapshot: BackupSnapshot | null,
  onRestoreBackup: (backupId: string) => Promise<void>,
): Promise<boolean> {
  if (!snapshot) {
    return false;
  }
  await onRestoreBackup(snapshot.id);
  return true;
}

export interface BackupRestoreConfirmDialogProps {
  readonly snapshot: BackupSnapshot | null;
  readonly isProcessing: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void | Promise<void>;
}

export function BackupRestoreConfirmDialog({
  snapshot,
  isProcessing,
  onCancel,
  onConfirm,
}: BackupRestoreConfirmDialogProps) {
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!snapshot) return;
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isProcessing) {
        event.preventDefault();
        onCancel();
      }
    };

    globalThis.addEventListener?.('keydown', handleKeyDown);
    return () => {
      globalThis.removeEventListener?.('keydown', handleKeyDown);
    };
  }, [snapshot, isProcessing, onCancel]);

  if (!snapshot) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.6)' }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !isProcessing) {
          onCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-restore-confirm-title"
        aria-describedby="backup-restore-confirm-description"
        className="w-full max-w-lg rounded-xl border shadow-xl overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          borderColor: 'var(--border-strong)',
        }}
      >
        <header
          className="px-5 py-4 border-b"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <h2 id="backup-restore-confirm-title" className="text-base font-bold">
            Confirmar restauração de backup
          </h2>
        </header>

        <div id="backup-restore-confirm-description" className="p-5 space-y-4 text-sm">
          <p className="leading-relaxed">
            Você tem certeza de que deseja restaurar este backup? Esta ação{' '}
            <strong>substituirá os dados atuais</strong> do aplicativo pelo estado armazenado no
            snapshot selecionado.
          </p>

          <div
            className="p-3 rounded-lg border text-xs space-y-1.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <p className="break-all">
              <span className="font-semibold">ID do snapshot:</span>{' '}
              <span className="font-mono">{snapshot.id}</span>
            </p>
            <p className="break-all">
              <span className="font-semibold">Arquivo:</span>{' '}
              <span className="font-mono">{snapshot.archivePath}</span>
            </p>
            <p>
              <span className="font-semibold">Tipo de gatilho:</span>{' '}
              {formatBackupKind(snapshot.kind)}
            </p>
            <p>
              <span className="font-semibold">Criado em:</span>{' '}
              {new Date(snapshot.createdAt).toLocaleString()}
            </p>
          </div>

          <p
            className="text-xs px-3 py-2 rounded-md border leading-relaxed"
            style={{
              borderColor: 'var(--status-danger, #ef4444)',
              color: 'var(--text-primary)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            <strong>Proteção automática (RF-116 / RN-25):</strong> antes de aplicar a restauração,
            um snapshot de segurança <code className="font-mono">pre_restore</code> do estado atual
            será criado automaticamente.
          </p>
        </div>

        <footer
          className="px-5 py-3 border-t flex items-center justify-end gap-2"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={isProcessing}
            onClick={onCancel}
            className="px-4 py-2 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              borderColor: 'var(--border-strong)',
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isProcessing}
            onClick={() => void onConfirm()}
            className="px-4 py-2 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
            style={{
              backgroundColor: 'var(--status-danger, #dc2626)',
              color: 'var(--status-danger-fg, #ffffff)',
            }}
          >
            {isProcessing ? 'Restaurando...' : 'Confirmar Restauração'}
          </button>
        </footer>
      </div>
    </div>
  );
}

export function LifecycleBackupPanel({
  trashedItems,
  backupSnapshots,
  isProcessing,
  error,
  successMessage,
  trashRetentionDays = 30,
  onRestoreItem,
  onRestoreBatch,
  onPermanentlyDeleteItem,
  onPurgeExpiredTrash,
  onCreateManualBackup,
  onRestoreBackup,
  onPreviewImport,
  onCommitImport,
  onExportData,
}: LifecycleBackupPanelProps) {
  const [backupLabel, setBackupLabel] = useState('');
  const [pendingRestoreSnapshot, setPendingRestoreSnapshot] = useState<BackupSnapshot | null>(null);
  const [importFormat, setImportFormat] = useState<ImportFormat>('json');
  const [importRawText, setImportRawText] = useState('');
  const [importPreview, setImportPreview] = useState<ImportPreviewItem[]>([]);
  const [conflictResolutions, setConflictResolutions] = useState<Record<number, ImportConflictAction>>({});
  const [exportedOutput, setExportedOutput] = useState<string | null>(null);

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
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="lb-trash-heading" className="text-base font-semibold">
              Lixeira ({trashedItems.length})
            </h3>
            <p className="text-xs opacity-75 mt-0.5">
              Itens excluídos preservam lote (TrashBatchId) para restauração integral ou exclusão permanente com Tombstone (L-02). Retenção: {trashRetentionDays} dias.
            </p>
          </div>
          {onPurgeExpiredTrash && (
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => void onPurgeExpiredTrash()}
              className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              Expurgar Expirados ({trashRetentionDays}d)
            </button>
          )}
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
                  onClick={() => setPendingRestoreSnapshot(requestBackupRestore(snap))}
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

      {/* Seção 3 — Importação e Exportação CSV/JSON (UC-49 / UC-50 / DL-02..DL-04) */}
      {(onPreviewImport || onExportData) && (
        <section
          aria-labelledby="lb-import-export-heading"
          className="p-5 rounded-xl border bg-surface space-y-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            <h3 id="lb-import-export-heading" className="text-base font-semibold">
              Importação e Exportação (JSON / CSV)
            </h3>
            <p className="text-xs opacity-75 mt-0.5">
              Detecta duplicidades exatas e prováveis (Jaccard ≥ 0,85 — L-04) antes de importar e exporta sem credenciais (L-10).
            </p>
          </div>

          {onPreviewImport && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="lb-import-format" className="text-xs font-medium opacity-80">
                  Formato:
                </label>
                <select
                  id="lb-import-format"
                  value={importFormat}
                  onChange={(e) => setImportFormat(e.target.value as ImportFormat)}
                  disabled={isProcessing}
                  className="px-2 py-1 rounded-md border text-xs bg-transparent"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <option value="json">JSON</option>
                  <option value="csv">CSV</option>
                </select>
              </div>

              <textarea
                aria-label="Conteúdo para importação"
                rows={4}
                value={importRawText}
                onChange={(e) => setImportRawText(e.target.value)}
                disabled={isProcessing}
                placeholder={
                  importFormat === 'csv'
                    ? 'statement,kind,difficulty,option_a,option_b,correct_option_id'
                    : '[{"statement": "...", "kind": "single_choice", "difficulty": "medium"}]'
                }
                className="w-full px-3 py-2 rounded-md border text-xs font-mono bg-transparent"
                style={{ borderColor: 'var(--border-subtle)' }}
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isProcessing || !importRawText.trim()}
                  onClick={async () => {
                    const preview = await onPreviewImport(importFormat, importRawText);
                    setImportPreview(preview);
                    const initialResolutions: Record<number, ImportConflictAction> = {};
                    for (const item of preview) {
                      if (item.duplicateCheck.status !== 'new') {
                        initialResolutions[item.index] = 'skip';
                      }
                    }
                    setConflictResolutions(initialResolutions);
                  }}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
                  style={{ borderColor: 'var(--accent-primary)', color: 'var(--accent-primary)' }}
                >
                  Analisar Duplicidades
                </button>

                {onCommitImport && importPreview.length > 0 && (
                  <button
                    type="button"
                    disabled={isProcessing}
                    onClick={async () => {
                      await onCommitImport(importPreview, conflictResolutions);
                      setImportPreview([]);
                      setImportRawText('');
                    }}
                    className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      color: 'var(--accent-primary-fg)',
                    }}
                  >
                    Confirmar Importação ({importPreview.length})
                  </button>
                )}
              </div>

              {importPreview.length > 0 && (
                <ul className="divide-y text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                  {importPreview.map((item) => (
                    <li key={item.index} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{item.record.statement}</p>
                        <p className="opacity-70">
                          Status: <strong>{item.duplicateCheck.status}</strong>
                          {item.duplicateCheck.matchedQuestionId
                            ? ` (similaridade ${(item.duplicateCheck.similarity * 100).toFixed(0)}%)`
                            : ''}
                        </p>
                      </div>
                      {item.duplicateCheck.status !== 'new' && (
                        <select
                          aria-label={`Resolução para item ${item.index}`}
                          value={conflictResolutions[item.index] ?? 'skip'}
                          onChange={(e) =>
                            setConflictResolutions((prev) => ({
                              ...prev,
                              [item.index]: e.target.value as ImportConflictAction,
                            }))
                          }
                          className="px-2 py-1 rounded-md border text-xs bg-transparent"
                          style={{ borderColor: 'var(--border-strong)' }}
                        >
                          <option value="skip">Ignorar</option>
                          <option value="replace_existing">Substituir Existente</option>
                          <option value="keep_both">Manter Ambos</option>
                        </select>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {onExportData && (
            <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={async () => setExportedOutput(await onExportData('json'))}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  Exportar JSON
                </button>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={async () => setExportedOutput(await onExportData('csv'))}
                  className="px-3 py-1.5 rounded-md text-xs font-semibold border cursor-pointer disabled:opacity-50"
                  style={{ borderColor: 'var(--border-strong)' }}
                >
                  Exportar CSV
                </button>
              </div>
              {exportedOutput !== null && (
                <textarea
                  readOnly
                  aria-label="Dados exportados"
                  rows={4}
                  value={exportedOutput}
                  className="w-full px-3 py-2 rounded-md border text-xs font-mono bg-transparent"
                  style={{ borderColor: 'var(--border-subtle)' }}
                />
              )}
            </div>
          )}
        </section>
      )}

      <BackupRestoreConfirmDialog
        snapshot={pendingRestoreSnapshot}
        isProcessing={isProcessing}
        onCancel={() => setPendingRestoreSnapshot(cancelBackupRestore())}
        onConfirm={async () => {
          const snapshotToRestore = pendingRestoreSnapshot;
          try {
            await confirmBackupRestore(snapshotToRestore, onRestoreBackup);
          } finally {
            setPendingRestoreSnapshot(cancelBackupRestore());
          }
        }}
      />
    </div>
  );
}
