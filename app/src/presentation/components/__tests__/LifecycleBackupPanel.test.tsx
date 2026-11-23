import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { BackupSnapshot } from '../../../domain/lifecycle/LifecycleDomainModels';
import {
  BackupRestoreConfirmDialog,
  LifecycleBackupPanel,
  cancelBackupRestore,
  confirmBackupRestore,
  formatBackupKind,
  requestBackupRestore,
} from '../LifecycleBackupPanel';

function makeSnapshot(overrides: Partial<BackupSnapshot> = {}): BackupSnapshot {
  return {
    id: 'snap-2026-11-23-001',
    kind: 'manual',
    archivePath: '/backups/studyapp-2026-11-23-manual.zip',
    sha256Checksum: 'abcdef1234567890',
    schemaVersion: 3,
    createdAt: '2026-11-23T18:00:00.000Z',
    ...overrides,
  };
}

describe('LifecycleBackupPanel — Confirmação antes de restaurar backup (#46)', () => {
  describe('Fluxo de estado de confirmação (bloqueio sem confirmação, cancelamento e confirmação)', () => {
    it('solicitar restauração armazena o snapshot pendente sem disparar onRestoreBackup imediatamente', () => {
      const snap = makeSnapshot();
      const onRestoreBackup = vi.fn().mockResolvedValue(undefined);

      const pending = requestBackupRestore(snap);

      expect(pending).toEqual(snap);
      expect(onRestoreBackup).not.toHaveBeenCalled();
    });

    it('cancelar restauração limpa o snapshot pendente sem disparar onRestoreBackup', () => {
      const onRestoreBackup = vi.fn().mockResolvedValue(undefined);

      const pending = cancelBackupRestore();

      expect(pending).toBeNull();
      expect(onRestoreBackup).not.toHaveBeenCalled();
    });

    it('confirmar restauração invoca onRestoreBackup exatamente uma vez com snap.id', async () => {
      const snap = makeSnapshot({ id: 'snap-target-42' });
      const onRestoreBackup = vi.fn().mockResolvedValue(undefined);

      const executed = await confirmBackupRestore(snap, onRestoreBackup);

      expect(executed).toBe(true);
      expect(onRestoreBackup).toHaveBeenCalledTimes(1);
      expect(onRestoreBackup).toHaveBeenCalledWith('snap-target-42');
    });

    it('confirmar restauração sem snapshot selecionado não invoca onRestoreBackup', async () => {
      const onRestoreBackup = vi.fn().mockResolvedValue(undefined);

      const executed = await confirmBackupRestore(null, onRestoreBackup);

      expect(executed).toBe(false);
      expect(onRestoreBackup).not.toHaveBeenCalled();
    });

    it('formata os tipos de gatilho de backup de forma legível', () => {
      expect(formatBackupKind('auto')).toBe('Automático (auto)');
      expect(formatBackupKind('manual')).toBe('Manual (manual)');
      expect(formatBackupKind('pre_restore')).toBe('Pré-restauração (pre_restore)');
    });
  });

  describe('Renderização do painel e do diálogo acessível', () => {
    it('não renderiza o diálogo de confirmação inicialmente no LifecycleBackupPanel', () => {
      const html = renderToStaticMarkup(
        <LifecycleBackupPanel
          trashedItems={[]}
          backupSnapshots={[makeSnapshot()]}
          isProcessing={false}
          error={null}
          successMessage={null}
          onRestoreItem={vi.fn()}
          onRestoreBatch={vi.fn()}
          onPermanentlyDeleteItem={vi.fn()}
          onCreateManualBackup={vi.fn()}
          onRestoreBackup={vi.fn()}
        />,
      );

      expect(html).toContain('Restaurar Backup');
      expect(html).not.toContain('role="dialog"');
      expect(html).not.toContain('Confirmar Restauração');
    });

    it('retorna marcação vazia quando BackupRestoreConfirmDialog recebe snapshot null', () => {
      const html = renderToStaticMarkup(
        <BackupRestoreConfirmDialog
          snapshot={null}
          isProcessing={false}
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
        />,
      );

      expect(html).toBe('');
    });

    it('exibe diálogo acessível com detalhes da snapshot, alerta de substituição, aviso de pre_restore e botões claros', () => {
      const snap = makeSnapshot({
        id: 'snap-abc-123',
        kind: 'auto',
        archivePath: '/backups/auto-2026-11-23.zip',
        createdAt: '2026-11-23T18:30:00.000Z',
      });

      const html = renderToStaticMarkup(
        <BackupRestoreConfirmDialog
          snapshot={snap}
          isProcessing={false}
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
        />,
      );

      // Acessibilidade do diálogo
      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('aria-labelledby="backup-restore-confirm-title"');
      expect(html).toContain('aria-describedby="backup-restore-confirm-description"');

      // Detalhes identificadores da snapshot
      expect(html).toContain('snap-abc-123');
      expect(html).toContain('/backups/auto-2026-11-23.zip');
      expect(html).toContain('Automático (auto)');
      expect(html).toContain(new Date(snap.createdAt).toLocaleString());

      // Alerta de substituição e garantia de pre_restore (RF-116 / RN-25)
      expect(html).toContain('substituirá os dados atuais');
      expect(html).toContain('pre_restore');
      expect(html).toContain('RF-116');
      expect(html).toContain('RN-25');

      // Botões claros de ação
      expect(html).toContain('Cancelar');
      expect(html).toContain('Confirmar Restauração');

      // Tokens de tema (claro, escuro e alto contraste)
      expect(html).toContain('var(--bg-surface)');
      expect(html).toContain('var(--text-primary)');
      expect(html).toContain('var(--border-strong)');
      expect(html).toContain('var(--status-danger');
    });

    it('desabilita os botões do diálogo enquanto isProcessing for true', () => {
      const snap = makeSnapshot();

      const html = renderToStaticMarkup(
        <BackupRestoreConfirmDialog
          snapshot={snap}
          isProcessing={true}
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
        />,
      );

      expect(html).toContain('Restaurando...');
      expect(html).toContain('disabled=""');
    });
  });
});
