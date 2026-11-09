import { IKnowledgeRepository } from '../../domain/knowledge/IKnowledgeRepository';
import {
  BackupRestorePolicy,
  BackupSnapshot,
  DuplicateCheckResult,
  QuestionDuplicateDetector,
} from '../../domain/lifecycle/LifecycleDomainModels';
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';

export class LifecycleApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly knowledgeRepo: IKnowledgeRepository,
    private readonly questionRepo: IQuestionRepository,
    private readonly clock: HybridLogicalClock,
  ) {}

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

  public async restoreBatchFromTrash(trashBatchId: string): Promise<void> {
    await this.uow.execute(async (txId) => {
      const allDisciplines = await this.knowledgeRepo.listDisciplines(true);
      const allSubjects = await this.knowledgeRepo.listSubjects(true);
      const allSubtopics = await this.knowledgeRepo.listSubtopics(true);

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
    });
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

  public assertSafeBackupRestore(input: {
    targetBackup: BackupSnapshot;
    computedSha256: string;
    currentAppSchemaVersion: number;
    preRestoreSnapshotCreated: BackupSnapshot | null;
  }): void {
    BackupRestorePolicy.assertSafeToRestore(input);
  }
}
