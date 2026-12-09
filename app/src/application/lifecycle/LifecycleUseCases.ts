import { IConversationRepository, ISkillRepository } from '../../domain/ai/IAiRepositories';
import { Conversation, Skill } from '../../domain/ai/AiDomainModels';
import { IKnowledgeRepository } from '../../domain/knowledge/IKnowledgeRepository';
import { IBackupArchiveStoragePort } from '../../domain/lifecycle/IBackupArchiveStoragePort';
import {
  BackupStatePayload,
  IBackupStatePort,
} from '../../domain/lifecycle/IBackupStatePort';
import {
  assertImportConflictsResolved,
  BackupRestorePolicy,
  BackupSnapshot,
  DuplicateCheckResult,
  ExportSelection,
  ImportConflictAction,
  ImportedQuestionRecord,
  ImportFormat,
  ImportPreviewItem,
  parseCsvQuestionImport,
  parseJsonQuestionImport,
  QuestionDuplicateDetector,
  serializeQuestionsToCsv,
  TrashRetentionPolicy,
} from '../../domain/lifecycle/LifecycleDomainModels';
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import { Question } from '../../domain/question/Question';
import {
  MultipleChoiceContent,
  OpenEndedContent,
  QuestionContent,
  SingleChoiceContent,
  TrueFalseContent,
} from '../../domain/question/QuestionContent';
import {
  IDerivedRagIndexRepository,
  IStudyMaterialRepository,
} from '../../domain/rag/IRagRepositories';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { LifecycleState } from '../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { IAttemptRepository } from '../../domain/simulation/IAttemptRepository';
import { ISimulationRepository } from '../../domain/simulation/ISimulationRepository';
import { IMaterialFileCleanupPort, ISyncRepository } from '../../domain/sync/ISyncRepositories';
import { mapTrashedEntityTypeToSyncType } from '../../domain/sync/SyncDomainModels';

export type TrashedEntityType =
  | 'discipline'
  | 'subject'
  | 'subtopic'
  | 'question'
  | 'simulation'
  | 'attempt'
  | 'study_material'
  | 'skill'
  | 'ai_conversation';

export interface TrashedItemDto {
  readonly id: string;
  readonly entityType: TrashedEntityType;
  readonly title: string;
  readonly trashBatchId: string | null;
  readonly deletedAt: string | null;
}

export interface PurgeTrashResult {
  readonly purgedCount: number;
  readonly purgedItems: ReadonlyArray<{ entityType: TrashedEntityType; id: string }>;
}

export interface ImportCommitResult {
  readonly createdCount: number;
  readonly replacedCount: number;
  readonly skippedCount: number;
  readonly createdIds: ReadonlyArray<string>;
  readonly replacedIds: ReadonlyArray<string>;
}

export interface LifecycleServiceExtras {
  readonly simulationRepo?: ISimulationRepository;
  readonly attemptRepo?: IAttemptRepository;
  readonly studyMaterialRepo?: IStudyMaterialRepository;
  readonly derivedRagIndexRepo?: IDerivedRagIndexRepository;
  readonly skillRepo?: ISkillRepository;
  readonly conversationRepo?: IConversationRepository;
  readonly syncRepo?: ISyncRepository;
  readonly deviceId?: string;
  readonly schemaVersion?: number;
  readonly trashRetentionDays?: number;
  readonly backupRetentionDays?: number;
  readonly backupStatePort?: IBackupStatePort;
  readonly backupArchiveStorage?: IBackupArchiveStoragePort;
  readonly materialFileCleanup?: IMaterialFileCleanupPort;
  readonly onAfterBackupRestore?: () => Promise<void>;
}

interface DuckSnapshotable {
  createSnapshot(): unknown;
  restoreSnapshot(snapshot: unknown): void;
}

function isDuckSnapshotable(repo: unknown): repo is DuckSnapshotable {
  return (
    Boolean(repo) &&
    typeof repo === 'object' &&
    typeof (repo as DuckSnapshotable).createSnapshot === 'function' &&
    typeof (repo as DuckSnapshotable).restoreSnapshot === 'function'
  );
}

function serializeCanonical(value: unknown): string {
  return JSON.stringify(value, (_key, val) => {
    if (val instanceof Map) {
      const entries = Array.from(val.entries()).sort(([a], [b]) =>
        String(a).localeCompare(String(b)),
      );
      return { __type: 'Map', entries };
    }
    if (val instanceof Set) {
      const values = Array.from(val.values()).sort((a, b) =>
        String(a).localeCompare(String(b)),
      );
      return { __type: 'Set', values };
    }
    return val;
  });
}

function deserializeCanonical(serialized: string): unknown {
  return JSON.parse(serialized, (_key, val) => {
    if (val && typeof val === 'object' && val.__type === 'Map' && Array.isArray(val.entries)) {
      return new Map(val.entries);
    }
    if (val && typeof val === 'object' && val.__type === 'Set' && Array.isArray(val.values)) {
      return new Set(val.values);
    }
    return val;
  });
}

async function computeSha256Hex(payload: string): Promise<string> {
  const encoded = new TextEncoder().encode(payload);
  if (globalThis.crypto?.subtle) {
    const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(encoded).digest('hex');
}

function buildQuestionContentFromImport(record: ImportedQuestionRecord): QuestionContent {
  const kind = record.kind;
  const options =
    record.options && record.options.length >= 2
      ? record.options.map((o) => ({
          id: o.id,
          text: o.text,
          ...(o.explanation ? { explanation: o.explanation } : {}),
          ...(o.pinned ? { pinned: true } : {}),
        }))
      : [
          { id: 'a', text: 'Alternativa A' },
          { id: 'b', text: 'Alternativa B' },
        ];

  if (kind === 'multiple_choice') {
    const correctIds =
      record.correctOptionIds && record.correctOptionIds.length > 0
        ? [...record.correctOptionIds]
        : [options[0].id];
    return new MultipleChoiceContent(options, correctIds, Boolean(record.shuffleLocked));
  }

  if (kind === 'true_false') {
    return new TrueFalseContent([
      {
        id: 'item-1',
        statement: record.statement,
        isTrue: record.correctOptionId !== 'false',
      },
    ]);
  }

  if (kind === 'open_ended') {
    return new OpenEndedContent(record.explanation ?? 'Resposta aberta', {
      expectedKeywords: [],
      maxScore: 10,
    });
  }

  const correctOptionId = record.correctOptionId || options[0].id;
  return new SingleChoiceContent(options, correctOptionId, Boolean(record.shuffleLocked));
}

function questionToImportRecord(q: Question): ImportedQuestionRecord {
  const content = q.content;
  if (content instanceof SingleChoiceContent) {
    return {
      statement: q.statement,
      kind: 'single_choice',
      difficulty: q.difficulty.level,
      explanation: q.explanation || undefined,
      options: content.options.map((o) => ({
        id: o.id,
        text: o.text,
        ...(o.explanation ? { explanation: o.explanation } : {}),
        ...(o.pinned ? { pinned: true } : {}),
      })),
      correctOptionId: content.correctOptionId,
      ...(content.shuffleLocked ? { shuffleLocked: true } : {}),
    };
  }
  if (content instanceof MultipleChoiceContent) {
    return {
      statement: q.statement,
      kind: 'multiple_choice',
      difficulty: q.difficulty.level,
      explanation: q.explanation || undefined,
      options: content.options.map((o) => ({
        id: o.id,
        text: o.text,
        ...(o.explanation ? { explanation: o.explanation } : {}),
        ...(o.pinned ? { pinned: true } : {}),
      })),
      correctOptionIds: [...content.correctOptionIds],
      ...(content.shuffleLocked ? { shuffleLocked: true } : {}),
    };
  }
  return {
    statement: q.statement,
    kind: content.questionType,
    difficulty: q.difficulty.level,
    explanation: q.explanation || undefined,
  };
}

export class LifecycleApplicationService {
  private readonly backupSnapshots: BackupSnapshot[] = [];
  private readonly backupPayloads = new Map<string, BackupStatePayload>();
  private readonly backupStatePort: IBackupStatePort;
  private readonly backupArchiveStorage?: IBackupArchiveStoragePort;
  private readonly deviceId: string;
  private readonly schemaVersion: number;
  private readonly defaultTrashRetentionDays: number;
  private readonly defaultBackupRetentionDays: number;

  constructor(
    private readonly uow: IUnitOfWork,
    private readonly knowledgeRepo: IKnowledgeRepository,
    private readonly questionRepo: IQuestionRepository,
    private readonly clock: HybridLogicalClock,
    private readonly extras: LifecycleServiceExtras = {},
  ) {
    this.deviceId = extras.deviceId ?? 'device-local';
    this.schemaVersion = extras.schemaVersion ?? 1;
    this.defaultTrashRetentionDays = extras.trashRetentionDays ?? 30;
    this.defaultBackupRetentionDays = extras.backupRetentionDays ?? 2;
    this.backupStatePort = extras.backupStatePort ?? this.createFallbackBackupStatePort();
    this.backupArchiveStorage = extras.backupArchiveStorage;
  }

  private createFallbackBackupStatePort(): IBackupStatePort {
    const candidates: unknown[] = [
      this.knowledgeRepo,
      this.questionRepo,
      this.extras.simulationRepo,
      this.extras.attemptRepo,
      this.extras.studyMaterialRepo,
      this.extras.skillRepo,
      this.extras.conversationRepo,
      this.extras.syncRepo,
    ];
    const snapshotables = candidates.filter(isDuckSnapshotable);

    return {
      capturePrimaryState: async () => {
        const snapshots = snapshotables.map((repo) => repo.createSnapshot());
        return {
          serializedState: serializeCanonical(snapshots),
          rawState: snapshots,
        };
      },
      restorePrimaryState: async (rawState: unknown) => {
        if (!Array.isArray(rawState) || rawState.length !== snapshotables.length) {
          throw new Error('Invalid fallback backup snapshot payload.');
        }
        for (let i = 0; i < snapshotables.length; i++) {
          snapshotables[i].restoreSnapshot(rawState[i]);
        }
      },
    };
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

    if (this.extras.attemptRepo) {
      const attempts = await this.extras.attemptRepo.findByFilter({ includeTrashed: true });
      for (const att of attempts) {
        if (!att.lifecycle.isActive()) {
          items.push({
            id: att.id,
            entityType: 'attempt',
            title: `Tentativa ${att.id} (${att.status})`,
            trashBatchId: att.lifecycle.trashBatchId,
            deletedAt: att.lifecycle.deletedAt,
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

    if (this.extras.skillRepo) {
      const skills = await this.extras.skillRepo.listAll();
      for (const sk of skills) {
        if (!sk.lifecycle.isActive()) {
          items.push({
            id: sk.id,
            entityType: 'skill',
            title: sk.name,
            trashBatchId: sk.lifecycle.trashBatchId,
            deletedAt: sk.lifecycle.deletedAt,
          });
        }
      }
    }

    if (this.extras.conversationRepo) {
      const convs = await this.extras.conversationRepo.listAll();
      for (const conv of convs) {
        if (!conv.lifecycle.isActive()) {
          items.push({
            id: conv.id,
            entityType: 'ai_conversation',
            title: conv.title,
            trashBatchId: conv.lifecycle.trashBatchId,
            deletedAt: conv.lifecycle.deletedAt,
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
        case 'attempt': {
          if (!this.extras.attemptRepo) {
            throw new Error('Attempt repository not configured in LifecycleApplicationService');
          }
          const att = await this.extras.attemptRepo.findById(id, txId);
          if (!att) throw new Error(`Attempt ${id} not found`);
          att.restore();
          await this.extras.attemptRepo.save(att, txId);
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
        case 'skill': {
          if (!this.extras.skillRepo) {
            throw new Error('Skill repository not configured in LifecycleApplicationService');
          }
          const sk = await this.extras.skillRepo.findById(id, txId);
          if (!sk) throw new Error(`Skill ${id} not found`);
          const restoredSkill = Skill.reconstitute({
            id: sk.id,
            slug: sk.slug,
            name: sk.name,
            description: sk.description,
            manifest: sk.manifest,
            isBuiltin: sk.isBuiltin,
            enabled: sk.enabled,
            versionNumber: sk.versionNumber,
            status: sk.status,
            approvedPermissions: sk.approvedPermissions,
            previousVersionSnapshot: sk.previousVersionSnapshot,
            lifecycle: LifecycleState.active(),
            syncMetadata: sk.syncMetadata.advance(
              this.clock.now().toString(),
              `restore:${sk.id}`,
              nowIso,
            ),
          });
          await this.extras.skillRepo.save(restoredSkill, txId);
          return;
        }
        case 'ai_conversation': {
          if (!this.extras.conversationRepo) {
            throw new Error('Conversation repository not configured in LifecycleApplicationService');
          }
          const conv = await this.extras.conversationRepo.findById(id, txId);
          if (!conv) throw new Error(`Conversation ${id} not found`);
          const restoredConv = Conversation.reconstitute({
            id: conv.id,
            title: conv.title,
            titleSource: conv.titleSource,
            messages: [...conv.messages],
            stagedOperations: [...conv.stagedOperations],
            lifecycle: LifecycleState.active(),
            syncMetadata: conv.syncMetadata.advance(
              this.clock.now().toString(),
              `restore:${conv.id}`,
              nowIso,
            ),
          });
          await this.extras.conversationRepo.save(restoredConv, txId);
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

      if (this.extras.attemptRepo) {
        const attempts = await this.extras.attemptRepo.findByFilter({ includeTrashed: true });
        for (const att of attempts) {
          if (!att.lifecycle.isActive() && att.lifecycle.trashBatchId === trashBatchId) {
            att.restore();
            await this.extras.attemptRepo.save(att, txId);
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

      if (this.extras.skillRepo) {
        const skills = await this.extras.skillRepo.listAll();
        for (const sk of skills) {
          if (!sk.lifecycle.isActive() && sk.lifecycle.trashBatchId === trashBatchId) {
            const restoredSkill = Skill.reconstitute({
              id: sk.id,
              slug: sk.slug,
              name: sk.name,
              description: sk.description,
              manifest: sk.manifest,
              isBuiltin: sk.isBuiltin,
              enabled: sk.enabled,
              versionNumber: sk.versionNumber,
              status: sk.status,
              approvedPermissions: sk.approvedPermissions,
              previousVersionSnapshot: sk.previousVersionSnapshot,
              lifecycle: LifecycleState.active(),
              syncMetadata: sk.syncMetadata.advance(
                this.clock.now().toString(),
                `restore:${sk.id}`,
                nowIso,
              ),
            });
            await this.extras.skillRepo.save(restoredSkill, txId);
          }
        }
      }

      if (this.extras.conversationRepo) {
        const convs = await this.extras.conversationRepo.listAll();
        for (const conv of convs) {
          if (!conv.lifecycle.isActive() && conv.lifecycle.trashBatchId === trashBatchId) {
            const restoredConv = Conversation.reconstitute({
              id: conv.id,
              title: conv.title,
              titleSource: conv.titleSource,
              messages: [...conv.messages],
              stagedOperations: [...conv.stagedOperations],
              lifecycle: LifecycleState.active(),
              syncMetadata: conv.syncMetadata.advance(
                this.clock.now().toString(),
                `restore:${conv.id}`,
                nowIso,
              ),
            });
            await this.extras.conversationRepo.save(restoredConv, txId);
          }
        }
      }
    });
  }

  /**
   * UC-48 / L-02: Permanent deletion with Tombstone creation for sync propagation.
   */
  public async permanentlyDeleteItem(entityType: TrashedEntityType, id: string): Promise<void> {
    let previousRevision = '';
    let deletedMaterialFilePath: string | undefined;
    let deletedMaterialSha256: string | undefined;

    await this.uow.execute(async (txId) => {
      switch (entityType) {
        case 'discipline': {
          const existing = await this.knowledgeRepo.findDisciplineById?.(id);
          previousRevision = existing?.syncMetadata?.syncRevision ?? '';
          await this.knowledgeRepo.deleteDiscipline?.(id, txId);
          break;
        }
        case 'subject': {
          const existing = await this.knowledgeRepo.findSubjectById?.(id);
          previousRevision = existing?.syncMetadata?.syncRevision ?? '';
          await this.knowledgeRepo.deleteSubject?.(id, txId);
          break;
        }
        case 'subtopic': {
          const existing = await this.knowledgeRepo.findSubtopicById?.(id);
          previousRevision = existing?.syncMetadata?.syncRevision ?? '';
          await this.knowledgeRepo.deleteSubtopic?.(id, txId);
          break;
        }
        case 'question': {
          const existing = await this.questionRepo.findById(id);
          previousRevision = existing?.syncMetadata?.syncRevision ?? '';
          await this.questionRepo.delete(id, txId);
          break;
        }
        case 'simulation': {
          const existing = await this.extras.simulationRepo?.findById?.(id);
          previousRevision = existing?.syncMetadata?.syncRevision ?? '';
          await this.extras.simulationRepo?.delete(id, txId);
          break;
        }
        case 'attempt': {
          const existing = await this.extras.attemptRepo?.findById?.(id);
          previousRevision = existing?.syncMetadata?.syncRevision ?? '';
          await this.extras.attemptRepo?.delete(id, txId);
          break;
        }
        case 'study_material': {
          const existing = await this.extras.studyMaterialRepo?.findById(id);
          previousRevision = existing?.syncMetadata?.syncRevision ?? '';
          deletedMaterialFilePath = existing?.filePath;
          deletedMaterialSha256 = existing?.contentSha256;
          await this.extras.studyMaterialRepo?.delete(id, txId);
          break;
        }
        case 'skill': {
          const existing = await this.extras.skillRepo?.findById?.(id);
          previousRevision = existing?.syncMetadata?.syncRevision ?? '';
          await this.extras.skillRepo?.delete(id, txId);
          break;
        }
        case 'ai_conversation': {
          const existing = await this.extras.conversationRepo?.findById?.(id);
          previousRevision = existing?.syncMetadata?.syncRevision ?? '';
          await this.extras.conversationRepo?.delete(id, txId);
          break;
        }
      }

      if (this.extras.syncRepo) {
        const candidate = this.clock.now().toString();
        const lastRevision =
          !previousRevision || candidate > previousRevision
            ? candidate
            : `${previousRevision}~${candidate}`;
        const syncEntityType = mapTrashedEntityTypeToSyncType(entityType);

        await this.extras.syncRepo.recordTombstone(
          {
            entityType: syncEntityType,
            entityId: id,
            lastRevision,
            deletedAt: new Date().toISOString(),
            deletedByDeviceId: this.deviceId,
          },
          txId,
        );
      }
    });

    if (entityType === 'study_material') {
      if (this.extras.derivedRagIndexRepo) {
        await this.extras.derivedRagIndexRepo.deleteChunksForMaterial(id);
      }
      if (deletedMaterialFilePath && this.extras.materialFileCleanup) {
        let stillReferenced = false;
        const matRepo = this.extras.studyMaterialRepo as unknown as {
          listAll?: (includeTrashed?: boolean) => Promise<Array<{ id: string; contentSha256: string }>>;
        };
        if (deletedMaterialSha256 && matRepo?.listAll) {
          const remaining = await matRepo.listAll(true);
          stillReferenced = remaining.some(
            (m) => m.id !== id && m.contentSha256 === deletedMaterialSha256,
          );
        }
        if (!stillReferenced) {
          await this.extras.materialFileCleanup.deleteMaterialFileIfUnreferenced(
            deletedMaterialFilePath,
          );
        }
      }
    }
  }

  /**
   * UC-48 / DL-01 / L-02: Automatic trash purge respecting `trashRetentionDays`.
   * Permanently deletes expired items and records Tombstones for sync propagation.
   */
  public async purgeExpiredTrashedItems(options?: {
    nowIso?: string;
    trashRetentionDays?: number;
  }): Promise<PurgeTrashResult> {
    const nowIso = options?.nowIso ?? new Date().toISOString();
    const retentionDays = options?.trashRetentionDays ?? this.defaultTrashRetentionDays;
    const trashed = await this.listTrashedItems();
    const purgedItems: Array<{ entityType: TrashedEntityType; id: string }> = [];

    for (const item of trashed) {
      if (!item.deletedAt) continue;
      if (TrashRetentionPolicy.isExpired(item.deletedAt, nowIso, retentionDays)) {
        await this.permanentlyDeleteItem(item.entityType, item.id);
        purgedItems.push({ entityType: item.entityType, id: item.id });
      }
    }

    return {
      purgedCount: purgedItems.length,
      purgedItems,
    };
  }

  public async previewImportCandidates(
    candidateStatements: ReadonlyArray<string>,
  ): Promise<DuplicateCheckResult[]> {
    const existing = await this.questionRepo.findByFilter({ includeTrashed: true });
    const existingPairs = existing.map((q) => ({
      id: q.id,
      statement: q.statement || (q.content as any)?.statement || '',
    }));

    return candidateStatements.map((stmt) =>
      QuestionDuplicateDetector.inspectCandidate(stmt, existingPairs),
    );
  }

  /**
   * UC-49 / DL-02 / L-04: Parse JSON or CSV question import and run duplicate detection.
   */
  public async previewQuestionImport(
    format: ImportFormat,
    rawContent: string,
  ): Promise<ImportPreviewItem[]> {
    const records =
      format === 'csv'
        ? parseCsvQuestionImport(rawContent)
        : parseJsonQuestionImport(rawContent);

    const existing = await this.questionRepo.findByFilter({ includeTrashed: true });
    const existingPairs = existing.map((q) => ({
      id: q.id,
      statement: q.statement,
    }));

    return records.map((record, index) => ({
      index,
      record,
      duplicateCheck: QuestionDuplicateDetector.inspectCandidate(record.statement, existingPairs),
    }));
  }

  /**
   * UC-49 / DL-03 / L-05 / L-06: Commit import session with explicit conflict resolutions.
   */
  public async commitQuestionImport(input: {
    items: ReadonlyArray<ImportPreviewItem>;
    resolutions: Record<number, ImportConflictAction>;
  }): Promise<ImportCommitResult> {
    assertImportConflictsResolved(input.items, input.resolutions);

    const createdIds: string[] = [];
    const replacedIds: string[] = [];
    let skippedCount = 0;

    await this.uow.execute(async (txId) => {
      const nowIso = new Date().toISOString();

      for (const item of input.items) {
        const action: ImportConflictAction =
          item.duplicateCheck.status === 'new'
            ? 'keep_both'
            : input.resolutions[item.index];

        if (action === 'skip') {
          skippedCount += 1;
          continue;
        }

        const content = buildQuestionContentFromImport(item.record);

        if (action === 'replace_existing' && item.duplicateCheck.matchedQuestionId) {
          const existing = await this.questionRepo.findById(item.duplicateCheck.matchedQuestionId);
          if (existing) {
            const nextSync = existing.syncMetadata.advance(
              this.clock.now().toString(),
              `import-replace:${existing.id}`,
              nowIso,
            );
            const replaced = Question.reconstitute({
              id: existing.id,
              version: existing.version + 1,
              statement: item.record.statement,
              statementFormat: existing.statementFormat,
              content,
              difficulty: existing.difficulty,
              classifications: [...existing.classifications],
              status: existing.status,
              originKind: existing.originKind,
              explanation: item.record.explanation ?? existing.explanation,
              tags: [...existing.tags],
              lifecycle: existing.lifecycle,
              syncMetadata: nextSync,
              createdAt: existing.createdAt,
            });
            await this.questionRepo.save(replaced, txId);
            this.uow.collectEventsFrom(replaced);
            replacedIds.push(existing.id);
            continue;
          }
        }

        const newId = `q-imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const syncMeta = SyncMetadata.createInitial(
          this.clock.now().toString(),
          `import:${newId}`,
          nowIso,
        );
        const question = Question.createDraft({
          id: newId,
          statement: item.record.statement,
          content,
          difficulty: item.record.difficulty,
          originKind: 'imported',
          explanation: item.record.explanation ?? '',
          syncMetadata: syncMeta,
          createdAt: nowIso,
        });
        await this.questionRepo.save(question, txId);
        this.uow.collectEventsFrom(question);
        createdIds.push(newId);
      }
    });

    return {
      createdCount: createdIds.length,
      replacedCount: replacedIds.length,
      skippedCount,
      createdIds,
      replacedIds,
    };
  }

  /**
   * UC-50 / DL-04 / L-10: Selective export to JSON or CSV, strictly excluding credentials.
   */
  public async exportData(selection: ExportSelection, format: ImportFormat): Promise<string> {
    const questions =
      selection.includeQuestions !== false
        ? await this.questionRepo.findByFilter({ includeTrashed: false })
        : [];
    const questionRecords = questions.map(questionToImportRecord);

    if (format === 'csv') {
      return serializeQuestionsToCsv(questionRecords);
    }

    const payload: Record<string, unknown> = {
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      schemaVersion: this.schemaVersion,
    };

    if (selection.includeDisciplines) {
      const discs = await this.knowledgeRepo.listDisciplines(false);
      payload.disciplines = discs.map((d) => ({
        id: d.id,
        name: d.name,
        description: d.description,
      }));
    }
    if (selection.includeSubjects) {
      const subjs = await this.knowledgeRepo.listSubjects(false);
      payload.subjects = subjs.map((s) => ({
        id: s.id,
        disciplineId: s.disciplineId,
        name: s.name,
        description: s.description,
      }));
    }
    if (selection.includeSubtopics) {
      const sts = await this.knowledgeRepo.listSubtopics(false);
      payload.subtopics = sts.map((st) => ({
        id: st.id,
        subjectId: st.subjectId,
        name: st.name,
      }));
    }
    if (selection.includeQuestions !== false) {
      payload.questions = questionRecords;
    }
    if (selection.includeSimulations && this.extras.simulationRepo) {
      const sims = await this.extras.simulationRepo.listAll(false);
      payload.simulations = sims.map((s) => ({
        id: s.id,
        title: s.title,
      }));
    }
    if (selection.includeStudyMaterials && this.extras.studyMaterialRepo) {
      const mats = await this.extras.studyMaterialRepo.listAll(false);
      payload.studyMaterials = mats.map((m) => ({
        id: m.id,
        title: m.title,
      }));
    }
    if (selection.includeSkills && this.extras.skillRepo) {
      const skills = await this.extras.skillRepo.listAll();
      payload.skills = skills
        .filter((s) => s.lifecycle.isActive())
        .map((s) => ({
          id: s.id,
          slug: s.slug,
          name: s.name,
          manifest: s.manifest,
        }));
    }

    return JSON.stringify(payload, null, 2);
  }

  /**
   * UC-54 / L-09: Safely restore an exported JSON package after creating a mandatory `pre_restore` backup.
   */
  public async restoreExportPackage(
    rawJson: string,
  ): Promise<{ preRestoreSnapshot: BackupSnapshot; importResult: ImportCommitResult }> {
    const preRestoreSnapshot = await this.createBackupSnapshot('pre_restore', 'before-export-restore');
    const preview = await this.previewQuestionImport('json', rawJson);
    const resolutions: Record<number, ImportConflictAction> = {};
    for (const item of preview) {
      if (item.duplicateCheck.status !== 'new') {
        resolutions[item.index] = 'replace_existing';
      }
    }
    const importResult = await this.commitQuestionImport({ items: preview, resolutions });
    return { preRestoreSnapshot, importResult };
  }

  private async createBackupSnapshot(
    kind: BackupSnapshot['kind'],
    label?: string,
  ): Promise<BackupSnapshot> {
    const createdAt = new Date().toISOString();
    const id = `bkp-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const safeLabel = label?.trim() ? `-${label.trim().replace(/[^a-zA-Z0-9_-]/g, '_')}` : '';

    const statePayload = await this.backupStatePort.capturePrimaryState();
    const sha256Checksum = await computeSha256Hex(statePayload.serializedState);

    if (this.backupArchiveStorage) {
      const persisted = await this.backupArchiveStorage.writeArchive({
        id,
        kind,
        label,
        schemaVersion: this.schemaVersion,
        createdAt,
        serializedState: statePayload.serializedState,
        sha256Checksum,
      });
      this.backupSnapshots.unshift(persisted);
      this.backupPayloads.set(persisted.id, statePayload);
      return persisted;
    }

    const archivePath = `backups/${id}${safeLabel}.zip`;
    const snapshot: BackupSnapshot = {
      id,
      kind,
      archivePath,
      sha256Checksum,
      schemaVersion: this.schemaVersion,
      createdAt,
    };
    this.backupSnapshots.unshift(snapshot);
    this.backupPayloads.set(id, statePayload);
    return snapshot;
  }

  /**
   * UC-51 / L-08: Create a local atomic backup snapshot capturing real primary state + SHA-256.
   * Writes physical `.zip` archive to disk when `backupArchiveStorage` is configured (Issue #54).
   */
  public async createManualBackupSnapshot(label?: string): Promise<BackupSnapshot> {
    return this.createBackupSnapshot('manual', label);
  }

  public async createScheduledBackupSnapshot(): Promise<BackupSnapshot> {
    return this.createBackupSnapshot('auto');
  }

  public async listBackupSnapshots(): Promise<BackupSnapshot[]> {
    if (this.backupArchiveStorage) {
      return this.backupArchiveStorage.listArchives();
    }
    return [...this.backupSnapshots];
  }

  /**
   * UC-51 / DL-05 / L-07: Purge expired automatic backups older than `retentionDays`.
   */
  public async purgeExpiredBackupSnapshots(options?: {
    nowIso?: string;
    retentionDays?: number;
  }): Promise<string[]> {
    const nowIso = options?.nowIso ?? new Date().toISOString();
    const retentionDays = options?.retentionDays ?? this.defaultBackupRetentionDays;
    const snapshots = await this.listBackupSnapshots();
    const deletedIds: string[] = [];

    for (const snap of snapshots) {
      if (snap.kind !== 'auto') continue;
      if (TrashRetentionPolicy.isExpired(snap.createdAt, nowIso, retentionDays)) {
        if (this.backupArchiveStorage) {
          await this.backupArchiveStorage.deleteArchive(snap.id);
        }
        const idx = this.backupSnapshots.findIndex((b) => b.id === snap.id);
        if (idx >= 0) this.backupSnapshots.splice(idx, 1);
        this.backupPayloads.delete(snap.id);
        deletedIds.push(snap.id);
      }
    }

    return deletedIds;
  }

  /**
   * UC-53 / L-09 / L-10 / L-11 / RF-115 / RN-25:
   * Restore backup snapshot with mandatory real pre_restore safety snapshot and integral state replacement.
   * Supports restoring physical `.zip` archives persisted on disk across restarts (Issue #54).
   */
  public async restoreBackupSnapshot(
    backupId: string,
    options?: { computedSha256Override?: string },
  ): Promise<{ restoredBackup: BackupSnapshot; preRestoreSnapshot: BackupSnapshot }> {
    let targetBackup: BackupSnapshot | undefined;
    let targetSerializedState: string | undefined;
    let targetRawState: unknown;
    let computedSha256FromDisk: string | undefined;

    if (this.backupArchiveStorage) {
      const fromDisk = await this.backupArchiveStorage.readArchive(backupId);
      if (fromDisk) {
        targetBackup = fromDisk.snapshot;
        targetSerializedState = fromDisk.serializedState;
        computedSha256FromDisk = fromDisk.computedSha256;
        targetRawState = deserializeCanonical(fromDisk.serializedState);
      }
    } else {
      targetBackup = this.backupSnapshots.find((b) => b.id === backupId);
      const cached = this.backupPayloads.get(backupId);
      if (cached) {
        targetSerializedState = cached.serializedState;
        targetRawState = cached.rawState;
      }
    }

    if (!targetBackup || targetSerializedState === undefined) {
      throw new Error(`Backup snapshot "${backupId}" not found.`);
    }

    // 1. Capture real pre_restore safety snapshot of current state BEFORE mutating anything (L-09 / RN-25)
    const preRestoreCreatedAt = new Date().toISOString();
    const preRestoreId = `bkp-prerestore-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const preRestorePayload = await this.backupStatePort.capturePrimaryState();
    const preRestoreSha256 = await computeSha256Hex(preRestorePayload.serializedState);

    let preRestoreSnapshot: BackupSnapshot = {
      id: preRestoreId,
      kind: 'pre_restore',
      archivePath: `backups/${preRestoreId}.zip`,
      sha256Checksum: preRestoreSha256,
      schemaVersion: this.schemaVersion,
      createdAt: preRestoreCreatedAt,
    };

    // 2. Verify target backup integrity (SHA-256) and schema compatibility before restoring
    const computedSha256 =
      options?.computedSha256Override ??
      computedSha256FromDisk ??
      (await computeSha256Hex(targetSerializedState));

    BackupRestorePolicy.assertSafeToRestore({
      targetBackup,
      computedSha256,
      currentAppSchemaVersion: this.schemaVersion,
      preRestoreSnapshotCreated: preRestoreSnapshot,
    });

    // 3. Persist pre_restore snapshot and replace primary state integrally (RF-115)
    if (this.backupArchiveStorage) {
      preRestoreSnapshot = await this.backupArchiveStorage.writeArchive({
        id: preRestoreId,
        kind: 'pre_restore',
        schemaVersion: this.schemaVersion,
        createdAt: preRestoreCreatedAt,
        serializedState: preRestorePayload.serializedState,
        sha256Checksum: preRestoreSha256,
      });
    }
    this.backupSnapshots.unshift(preRestoreSnapshot);
    this.backupPayloads.set(preRestoreSnapshot.id, preRestorePayload);

    await this.backupStatePort.restorePrimaryState(targetRawState);

    // 4. Rebuild derived local indexes (BC-03 / BC-04) if configured
    if (this.extras.onAfterBackupRestore) {
      await this.extras.onAfterBackupRestore();
    }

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
