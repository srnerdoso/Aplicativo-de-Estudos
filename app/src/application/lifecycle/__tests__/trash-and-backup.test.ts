import { describe, it, expect } from 'vitest';
import { createStudyAppCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { InvariantViolationException } from '../../../domain/shared/DomainException';

describe('Issue #43: Trash, Restore, Permanent Delete with Tombstone & Atomic Backup (BC-06)', () => {
  it('moves Discipline (cascade D-06/L-04), Question, Simulation, and StudyMaterial (M-06/RN-10) to trash and lists them via LifecycleApplicationService', async () => {
    const root = createStudyAppCompositionRoot('dev-trash-1');

    // 1. Create Discipline + Subject
    await root.knowledgeApp.createDiscipline({ id: 'disc-1', name: 'Direito Civil' });
    await root.knowledgeApp.createSubject({
      id: 'subj-1',
      disciplineId: 'disc-1',
      name: 'Obrigações',
    });

    // 2. Create Question
    await root.questionApp.createQuestion({
      id: 'q-1',
      statement: 'O que é mora?',
      kind: 'true_false',
      difficulty: 'easy',
      trueFalseValue: true,
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });

    // 3. Create Simulation
    await root.simulationApp.createManualSimulation({
      id: 'sim-1',
      title: 'Simulado Civil',
      questionIds: ['q-1'],
    });

    // 4. Register & Index RAG Material
    await root.ragApp.registerAndIndexMaterial({
      id: 'mat-1',
      title: 'Apostila Civil',
      format: 'md',
      filePath: 'materials/civil.md',
      contentSha256: 'sha256-civil-1',
      fileSizeBytes: 120,
      associations: [],
      extractedText: 'Obrigações solidárias e divisíveis no Código Civil.',
    });
    expect(await root.ragApp.listMaterialChunks('mat-1')).not.toHaveLength(0);

    // Move all to trash
    await root.lifecycleApp.moveDisciplineCascadeToTrash('disc-1', 'batch-disc-1');
    await root.questionApp.trashQuestion('q-1', 'batch-q-1');
    await root.simulationApp.deleteSimulation('sim-1', 'batch-sim-1');
    await root.ragApp.trashMaterial('mat-1', 'batch-mat-1');

    // M-06 / RN-10: derived RAG chunks must be purged immediately
    expect(await root.ragApp.listMaterialChunks('mat-1')).toHaveLength(0);

    // Active lists should be empty
    expect(await root.knowledgeApp.listDisciplines()).toHaveLength(0);
    expect((await root.questionApp.queryQuestions()).items).toHaveLength(0);
    expect(await root.simulationApp.listSimulations()).toHaveLength(0);
    expect(await root.ragApp.listActiveMaterials()).toHaveLength(0);

    // Trashed list should contain all 5 items (discipline, subject, question, simulation, study_material)
    const trashed = await root.lifecycleApp.listTrashedItems();
    expect(trashed.length).toBeGreaterThanOrEqual(5);
    expect(trashed.some((t) => t.entityType === 'discipline' && t.id === 'disc-1' && t.trashBatchId === 'batch-disc-1')).toBe(true);
    expect(trashed.some((t) => t.entityType === 'subject' && t.id === 'subj-1' && t.trashBatchId === 'batch-disc-1')).toBe(true);
    expect(trashed.some((t) => t.entityType === 'question' && t.id === 'q-1' && t.trashBatchId === 'batch-q-1')).toBe(true);
    expect(trashed.some((t) => t.entityType === 'simulation' && t.id === 'sim-1' && t.trashBatchId === 'batch-sim-1')).toBe(true);
    expect(trashed.some((t) => t.entityType === 'study_material' && t.id === 'mat-1' && t.trashBatchId === 'batch-mat-1')).toBe(true);
  });

  it('restores individual items and cascade batches from trash (UC-47)', async () => {
    const root = createStudyAppCompositionRoot('dev-restore-1');

    await root.knowledgeApp.createDiscipline({ id: 'disc-r', name: 'Constitucional' });
    await root.questionApp.createQuestion({
      id: 'q-r',
      statement: 'Controle de constitucionalidade.',
      kind: 'true_false',
      difficulty: 'medium',
      trueFalseValue: true,
      classifications: [{ disciplineId: 'disc-r', isPrimary: true }],
    });
    await root.simulationApp.createManualSimulation({
      id: 'sim-r',
      title: 'Simulado Const',
      questionIds: ['q-r'],
    });

    await root.lifecycleApp.moveDisciplineCascadeToTrash('disc-r', 'batch-r-disc');
    await root.questionApp.trashQuestion('q-r', 'batch-r-q');
    await root.simulationApp.deleteSimulation('sim-r', 'batch-r-sim');

    await root.lifecycleApp.restoreBatchFromTrash('batch-r-disc');
    await root.lifecycleApp.restoreItem('question', 'q-r');
    await root.lifecycleApp.restoreItem('simulation', 'sim-r');

    expect(await root.knowledgeApp.listDisciplines()).toHaveLength(1);
    expect((await root.questionApp.queryQuestions()).items).toHaveLength(1);
    expect(await root.simulationApp.listSimulations()).toHaveLength(1);
    expect(await root.lifecycleApp.listTrashedItems()).toHaveLength(0);
  });

  it('permanently deletes trashed items and records a Tombstone (UC-48 / L-02)', async () => {
    const root = createStudyAppCompositionRoot('dev-purge-1');

    await root.questionApp.createQuestion({
      id: 'q-purge',
      statement: 'Questão para exclusão permanente',
      kind: 'true_false',
      difficulty: 'easy',
      trueFalseValue: false,
      classifications: [{ disciplineId: 'disc-1', isPrimary: true }],
    });

    await root.questionApp.trashQuestion('q-purge', 'batch-purge');
    await root.lifecycleApp.permanentlyDeleteItem('question', 'q-purge');

    expect(await root.repositories.question.findById('q-purge')).toBeNull();
    const tombstones = await root.repositories.sync.listTombstones();
    expect(tombstones.some((t) => t.entityType === 'questions' && t.entityId === 'q-purge')).toBe(true);
  });

  it('creates manual backup snapshots (UC-51) and restores with mandatory pre_restore snapshot (UC-53 / L-09 / L-10)', async () => {
    const root = createStudyAppCompositionRoot('dev-backup-1');

    const snap = await root.lifecycleApp.createManualBackupSnapshot();
    expect(snap.kind).toBe('manual');
    expect(snap.sha256Checksum).toBeTruthy();

    const listBefore = await root.lifecycleApp.listBackupSnapshots();
    expect(listBefore.some((b) => b.id === snap.id)).toBe(true);

    const restoreResult = await root.lifecycleApp.restoreBackupSnapshot(snap.id);
    expect(restoreResult.restoredBackup.id).toBe(snap.id);
    expect(restoreResult.preRestoreSnapshot.kind).toBe('pre_restore');

    const listAfter = await root.lifecycleApp.listBackupSnapshots();
    expect(listAfter.some((b) => b.kind === 'pre_restore')).toBe(true);

    // Corrupted checksum must be rejected (L-09)
    await expect(
      root.lifecycleApp.restoreBackupSnapshot(snap.id, { computedSha256Override: 'corrupted-hash' })
    ).rejects.toThrow(InvariantViolationException);
  });
});
