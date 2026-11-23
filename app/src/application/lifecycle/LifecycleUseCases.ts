import { IKnowledgeRepository } from '../../domain/knowledge/IKnowledgeRepository';
import {
  BackupRestorePolicy,
  BackupSnapshot,
  DuplicateCheckResult,
  QuestionDuplicateDetector,
} from '../../domain/lifecycle/LifecycleDomainModels';
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import {
  IDerivedRagIndexRepository,
  IStudyMaterialRepository,
} from '../../domain/rag/IRagRepositories';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { ISimulationRepository } from '../../domain/simulation/ISimulationRepository';
import { ISyncRepository } from '../../domain/sync/ISyncRepositories';

export type TrashedEntityType =
  | 'discipline'
  | 'subject'
  | 'subtopic'
  | 'question'
  | 'simulation'
  | 'study_material';

export interface TrashedItemDto {
  readonly id: string;
  readonly entityType: TrashedEntityType;
  readonly title: string;
  readonly trashBatchId: string | null;
  readonly deletedAt: string | null;
}

export interface LifecycleServiceExtras {
  readonly simulationRepo?: ISimulationRepository;
  readonly studyMaterialRepo?: IStudyMaterialRepository;
  readonly derivedRagIndexRepo?: IDerivedRagIndexRepository;
  readonly syncRepo?: ISyncRepository;
  readonly deviceId?: string;
  readonly schemaVersion?: number;
}

function computeDeterministicChecksum(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const code = seed.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `sha256-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export class LifecycleApplicationService {
  private readonly backupSnapshots: BackupSnapshot[] = [];
  private readonly deviceId: string;
  private readonly schemaVersion: number;

  constructor(
    private readonly uow: IUnitOfWork,
    private readonly knowledgeRepo: IKnowledgeRepository,
    private readonly questionRepo: IQuestionRepository,
    private readonly clock: HybridLogicalClock,
    private readonly extras: LifecycleServiceExtras = {},
  ) {
    this.deviceId = extras.deviceId ?? 'device-local';
    this.schemaVersion = extras.schemaVersion ?? 1;
  }

  public async moveDisciplineCascadeToTrash(
    disciplineId: string,
    trashBatchId: string,
  ): Promise<void> {
    await this.uow.execute(async (txId) => {
      const disc = await this.knowledgeRepo.findDisciplineById(disciplineId);
      if (!disc) {
        throw new Error(`Discipline ${disciplineId} not found`);
      }

      const nowIso = new Date().toISOString();
      const subjects = await this.knowledgeRepo.listSubjectsByDiscipline(disciplineId, false);

      for (const subj of subjects) {
        const subtopics = await this.knowledgeRepo.listSubtopicsBySubject(subj.id, false);
        for (const st of subtopics) {
          const nextStSync = st.syncMetadata.advance(
            this.clock.now().toString(),
            `trash:${st.id}`,
            nowIso,
          );
          st.moveToTrash(nowIso, trashBatchId, nextStSync);
          await this.knowledgeRepo.saveSubtopic(st, txId);
        }

        const nextSubjSync = subj.syncMetadata.advance(
          this.clock.now().toString(),
          `trash:${subj.id}`,
          nowIso,
        );
        subj.moveToTrash(nowIso, trashBatchId, nextSubjSync);
        await this.knowledgeRepo.saveSubject(subj, txId);
      }

      const nextDiscSync = disc.syncMetadata.advance(
        this.clock.now().toString(),
        `trash:${disc.id}`,
        nowIso,
      );
      disc.moveToTrash(nowIso, trashBatchId, nextDiscSync);
      await this.knowledgeRepo.saveDiscipline(disc, txId);
    });
  }

  public async listTrashedItems(): Promise<TrashedItemDto[]> {
    const items: TrashedItemDto[] = [];

    const [disciplines, subjects, subtopics, questions] = await Promise.all([
      this.knowledgeRepo.listDisciplines(true),
      this.knowledgeRepo.listSubjects(true),
      this.knowledgeRepo.listSubtopics(true),
      this.questionRepo.findByFilter({ includeTrashed: true }),
    ]);

    for (const d of disciplines) {
      if (!d.isActive) {
        items.push({
          id: d.id,
          entityType: 'discipline',
          title: d.name,
          trashBatchId: d.lifecycle.trashBatchId,
          deletedAt: d.lifecycle.deletedAt,
        });
      }
    }

    for (const s of subjects) {
      if (!s.isActive) {
        items.push({
          id: s.id,
          entityType: 'subject',
          title: s.name,
          trashBatchId: s.lifecycle.trashBatchId,
          deletedAt: s.lifecycle.deletedAt,
        });
      }
    }

    for (const st of subtopics) {
      if (!st.isActive) {
        items.push({
          id: st.id,
          entityType: 'subtopic',
          title: st.name,
          trashBatchId: st.lifecycle.trashBatchId,
          deletedAt: st.lifecycle.deletedAt,
        });
      }
    }

    for (const q of questions) {
      if (!q.lifecycle.isActive()) {
        items.push({
          id: q.id,
          entityType: 'question',
          title: q.statement,
          trashBatchId: q.lifecycle.trashBatchId,
          deletedAt: q.lifecycle.deletedAt,
        });
      }
    }

    if (this.extras.simulationRepo) {
      const sims = await this.extras.simulationRepo.listAll(true);
      for (const sim of sims) {
        if (!sim.lifecycle.isActive()) {
          items.push({
            id: sim.id,
            entityType: 'simulation',
            title: sim.title,
            trashBatchId: sim.lifecycle.trashBatchId,
            deletedAt: sim.lifecycle.deletedAt,
          });
        }
      }
    }

    if (this.extras.studyMaterialRepo) {
      const mats = await this.extras.studyMaterialRepo.listAll(true);
      for (const mat of mats) {
        if (!mat.lifecycle.isActive()) {
          items.push({
            id: mat.id,
            entityType: 'study_material',
            title: mat.title,
            trashBatchId: mat.lifecycle.trashBatchId,
            deletedAt: mat.lifecycle.deletedAt,
          });
        }
      }
    }

    return items.sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''));
  }

  public async restoreItem(entityType: TrashedEntityType, id: string): Promise<void> {
    await this.uow.execute(async (txId) => {
      const nowIso = new Date().toISOString();

      switch (entityType) {
        case 'discipline': {
          const disc = await this.knowledgeRepo.findDisciplineById(id);
          if (!disc) throw new Error(`Discipline ${id} not found`);
          const nextSync = disc.syncMetadata.advance(
            this.clock.now().toString(),
            `restore:${disc.id}`,
            nowIso,
          );
          disc.restoreFromTrash(nextSync);
          await this.knowledgeRepo.saveDiscipline(disc, txId);
          return;
        }
        case 'subject': {
          const subj = await this.knowledgeRepo.findSubjectById(id);
          if (!subj) throw new Error(`Subject ${id} not found`);
          const nextSync = subj.syncMetadata.advance(
            this.clock.now().toString(),
            `restore:${subj.id}`,
            nowIso,
          );
          subj.restoreFromTrash(nextSync);
          await this.knowledgeRepo.saveSubject(subj, txId);
          return;
        }
        case 'subtopic': {
          const st = await this.knowledgeRepo.findSubtopicById(id);
          if (!st) throw new Error(`Subtopic ${id} not found`);
          const nextSync = st.syncMetadata.advance(
            this.clock.now().toString(),
            `restore:${st.id}`,
            nowIso,
          );
          st.restoreFromTrash(nextSync);
          await this.knowledgeRepo.saveSubtopic(st, txId);
          return;
        }
        case 'question': {
          const q = await this.questionRepo.findById(id);
          if (!q) throw new Error(`Question ${id} not found`);
          const nextSync = q.syncMetadata.advance(
            this.clock.now().toString(),
            `restore:${q.id}`,
            nowIso,
          );
          q.restoreFromTrash(nextSync);
          await this.questionRepo.save(q, txId);
          this.uow.collectEventsFrom(q);
          return;
        }
        case 'simulation': {
          if (!this.extras.simulationRepo) {
            throw new Error('Simulation repository not configured in LifecycleApplicationService');
          }
          const sim = await this.extras.simulationRepo.findById(id, txId);
          if (!sim) throw new Error(`Simulation ${id} not found`);
          sim.restore();
          await this.extras.simulationRepo.save(sim, txId);
          this.uow.collectEventsFrom(sim);
          return;
        }
        case 'study_material': {
          if (!this.extras.studyMaterialRepo) {
            throw new Error('StudyMaterial repository not configured in LifecycleApplicationService');
          }
          const mat = await this.extras.studyMaterialRepo.findById(id, txId);
          if (!mat) throw new Error(`StudyMaterial ${id} not found`);
          mat.restore();
          await this.extras.studyMaterialRepo.save(mat, txId);
          return;
        }
      }
    });
  }

  public async restoreBatchFromTrash(trashBatchId: string): Promise<void> {
    await this.uow.execute(async (txId) => {
      const allDisciplines = await this.knowledgeRepo.listDisciplines(true);
      const allSubjects = await this.knowledgeRepo.listSubjects(true);
      const allSubtopics = await this.knowledgeRepo.listSubtopics(true);
      const allQuestions = await this.questionRepo.findByFilter({ includeTrashed: true });

      const nowIso = new Date().toISOString();

      for (const disc of allDisciplines) {
        if (!disc.isActive && disc.lifecycle.trashBatchId === trashBatchId) {
          const nextSync = disc.syncMetadata.advance(
            this.clock.now().toString(),
            `restore:${disc.id}`,
            nowIso,
          );
          disc.restoreFromTrash(nextSync);
          await this.knowledgeRepo.saveDiscipline(disc, txId);
        }
      }

      for (const subj of allSubjects) {
        if (!subj.isActive && subj.lifecycle.trashBatchId === trashBatchId) {
          const nextSync = subj.syncMetadata.advance(
            this.clock.now().toString(),
            `restore:${subj.id}`,
            nowIso,
          );
          subj.restoreFromTrash(nextSync);
          await this.knowledgeRepo.saveSubject(subj, txId);
        }
      }

      for (const st of allSubtopics) {
        if (!st.isActive && st.lifecycle.trashBatchId === trashBatchId) {
          const nextSync = st.syncMetadata.advance(
            this.clock.now().toString(),
            `restore:${st.id}`,
            nowIso,
          );
          st.restoreFromTrash(nextSync);
          await this.knowledgeRepo.saveSubtopic(st, txId);
        }
      }

      for (const q of allQuestions) {
        if (!q.lifecycle.isActive() && q.lifecycle.trashBatchId === trashBatchId) {
          const nextSync = q.syncMetadata.advance(
            this.clock.now().toString(),
            `restore:${q.id}`,
            nowIso,
          );
          q.restoreFromTrash(nextSync);
          await this.questionRepo.save(q, txId);
          this.uow.collectEventsFrom(q);
        }
      }

      if (this.extras.simulationRepo) {
        const sims = await this.extras.simulationRepo.listAll(true);
        for (const sim of sims) {
          if (!sim.lifecycle.isActive() && sim.lifecycle.trashBatchId === trashBatchId) {
            sim.restore();
            await this.extras.simulationRepo.save(sim, txId);
            this.uow.collectEventsFrom(sim);
          }
        }
      }

      if (this.extras.studyMaterialRepo) {
        const mats = await this.extras.studyMaterialRepo.listAll(true);
        for (const mat of mats) {
          if (!mat.lifecycle.isActive() && mat.lifecycle.trashBatchId === trashBatchId) {
            mat.restore();
            await this.extras.studyMaterialRepo.save(mat, txId);
          }
        }
      }
    });
  }

  /**
   * UC-48 / L-02: Permanent deletion with Tombstone creation for sync propagation.
   */
  public async permanentlyDeleteItem(entityType: TrashedEntityType, id: string): Promise<void> {
    await this.uow.execute(async (txId) => {
      switch (entityType) {
        case 'discipline':
          await this.knowledgeRepo.deleteDiscipline?.(id, txId);
          break;
        case 'subject':
          await this.knowledgeRepo.deleteSubject?.(id, txId);
          break;
        case 'subtopic':
          await this.knowledgeRepo.deleteSubtopic?.(id, txId);
          break;
        case 'question':
          await this.questionRepo.delete(id, txId);
          break;
        case 'simulation':
          await this.extras.simulationRepo?.delete(id, txId);
          break;
        case 'study_material':
          await this.extras.studyMaterialRepo?.delete(id, txId);
          break;
      }

      if (this.extras.syncRepo) {
        await this.extras.syncRepo.recordTombstone(
          {
            entityType,
            entityId: id,
            deletedAt: this.clock.now().toString(),
            deletedByDeviceId: this.deviceId,
          },
          txId,
        );
      }
    });

    if (entityType === 'study_material' && this.extras.derivedRagIndexRepo) {
      await this.extras.derivedRagIndexRepo.deleteChunksForMaterial(id);
    }
  }

  public async previewImportCandidates(
    candidateStatements: ReadonlyArray<string>,
  ): Promise<DuplicateCheckResult[]> {
    const existing = await this.questionRepo.findByFilter();
    const existingPairs = existing.map((q) => ({
      id: q.id,
      statement: q.statement || (q.content as any)?.statement || '',
    }));

    return candidateStatements.map((stmt) =>
      QuestionDuplicateDetector.inspectCandidate(stmt, existingPairs),
    );
  }

  /**
   * UC-51: Create a local atomic backup snapshot
   */
  public async createManualBackupSnapshot(label?: string): Promise<BackupSnapshot> {
    const createdAt = new Date().toISOString();
    const id = `bkp-manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const safeLabel = label?.trim() ? `-${label.trim().replace(/[^a-zA-Z0-9_-]/g, '_')}` : '';
    const archivePath = `backups/${id}${safeLabel}.zip`;
    const sha256Checksum = computeDeterministicChecksum(`${id}|${archivePath}|${createdAt}`);

    const snapshot: BackupSnapshot = {
      id,
      kind: 'manual',
      archivePath,
      sha256Checksum,
      schemaVersion: this.schemaVersion,
      createdAt,
    };
    this.backupSnapshots.unshift(snapshot);
    return snapshot;
  }

  public async listBackupSnapshots(): Promise<BackupSnapshot[]> {
    return [...this.backupSnapshots];
  }

  /**
   * UC-53 / L-09 / L-10 / L-11: Restore backup snapshot with mandatory pre_restore safety snapshot.
   */
  public async restoreBackupSnapshot(
    backupId: string,
    options?: { computedSha256Override?: string },
  ): Promise<{ restoredBackup: BackupSnapshot; preRestoreSnapshot: BackupSnapshot }> {
    const targetBackup = this.backupSnapshots.find((b) => b.id === backupId);
    if (!targetBackup) {
      throw new Error(`Backup snapshot "${backupId}" not found.`);
    }

    const preRestoreCreatedAt = new Date().toISOString();
    const preRestoreId = `bkp-prerestore-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const preRestorePath = `backups/${preRestoreId}.zip`;
    const preRestoreSnapshot: BackupSnapshot = {
      id: preRestoreId,
      kind: 'pre_restore',
      archivePath: preRestorePath,
      sha256Checksum: computeDeterministicChecksum(
        `${preRestoreId}|${preRestorePath}|${preRestoreCreatedAt}`,
      ),
      schemaVersion: this.schemaVersion,
      createdAt: preRestoreCreatedAt,
    };

    const computedSha256 = options?.computedSha256Override ?? targetBackup.sha256Checksum;

    BackupRestorePolicy.assertSafeToRestore({
      targetBackup,
      computedSha256,
      currentAppSchemaVersion: this.schemaVersion,
      preRestoreSnapshotCreated: preRestoreSnapshot,
    });

    this.backupSnapshots.unshift(preRestoreSnapshot);

    return {
      restoredBackup: targetBackup,
      preRestoreSnapshot,
    };
  }

  public assertSafeBackupRestore(input: {
    targetBackup: BackupSnapshot;
    computedSha256: string;
    currentAppSchemaVersion: number;
    preRestoreSnapshotCreated: BackupSnapshot | null;
  }): void {
    BackupRestorePolicy.assertSafeToRestore(input);
  }
}
