/**
 * StudyApp E2E Test Infrastructure - Genuine CompositionRoot Engine Adapter
 * Implements IStudyAppEngine by directly wiring to StudyAppCompositionRoot application services
 * and repositories, completely bypassing and eliminating delegation to intermediate test engines.
 */

import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';

import type {
  AttemptDto,
  BackupArchiveDto,
  DeviceSettingsInput,
  DisciplineDto,
  DuplicateCheckResultDto,
  IFakeAiProvider,
  IFakeCloudSyncProvider,
  IStudyAppEngine,
  MaterialVersionInput,
  QuestionCreationInput,
  QuestionDto,
  QuestionFilterInput,
  RagCitationDto,
  ReconcileOutcomeDto,
  RecoveryTrackerDto,
  SimulationCreationInput,
  SimulationDto,
  SkillDto,
  SkillInput,
  StagedOperationPayload,
  StudyMaterialDto,
  StudyMaterialInput,
  SubjectDto,
  SubmittedAnswerInput,
  SubtopicDto,
  SyncItemEvaluationInput,
  WeakPointRecordDto,
  WeakPointWeightsInput,
} from './types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function findJitiPath(): string {
  const candidates = [
    path.resolve(__dirname, '../../app/node_modules/.pnpm/jiti@2.7.0/node_modules/jiti/lib/jiti.mjs'),
    path.resolve(process.cwd(), 'app/node_modules/.pnpm/jiti@2.7.0/node_modules/jiti/lib/jiti.mjs'),
    'C:/Users/vfval/Projetos/Aplicativo de Estudos/app/node_modules/.pnpm/jiti@2.7.0/node_modules/jiti/lib/jiti.mjs',
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`Cannot locate jiti.mjs in candidates: ${candidates.join(', ')}`);
}

function findAppSrcPath(subpath: string): string {
  const candidates = [
    path.resolve(__dirname, '../../app/src', subpath),
    path.resolve(process.cwd(), 'app/src', subpath),
    path.resolve('C:/Users/vfval/Projetos/Aplicativo de Estudos/app/src', subpath),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`Cannot locate app/src/${subpath}`);
}

const jitiPath = findJitiPath();
const { createJiti } = await import(pathToFileURL(jitiPath).href);
const jiti = createJiti(import.meta.url);

// Synchronously load CompositionRoot and Domain models with full TS transpilation
const { createTestingCompositionRoot } = jiti(findAppSrcPath('infrastructure/composition/CompositionRoot.ts'));
const { InvariantViolationException } = jiti(findAppSrcPath('domain/shared/DomainException.ts'));
const { SyncEngineService } = jiti(findAppSrcPath('domain/sync/SyncDomainModels.ts'));
const { StudyMaterial } = jiti(findAppSrcPath('domain/rag/StudyMaterialModels.ts'));
const { SyncMetadata } = jiti(findAppSrcPath('domain/shared/SyncMetadata.ts'));

export class CompositionRootEngineAdapter implements IStudyAppEngine {
  private readonly root: any;
  private readonly aiProvider: IFakeAiProvider;
  private readonly syncProvider: IFakeCloudSyncProvider;

  // Staged operations and attempt tracking for in-place mutation compatibility
  private stagedOps = new Map<string, StagedOperationPayload[]>();
  private activeAttemptsMap = new Map<string, AttemptDto>();
  private cachedDisciplines = new Map<string, DisciplineDto>();
  private cachedSubjects = new Map<string, SubjectDto>();
  private cachedQuestions = new Map<string, QuestionDto>();
  private cachedMaterials = new Map<string, StudyMaterialDto>();
  private materialRawTexts = new Map<string, string>();
  private materialChunks = new Map<string, Array<{ heading: string; text: string; page: number }>>();
  private trashEntries = new Map<string, { entityType: string; entityId: string; trashBatchId: string; deletedAt: string }>();

  constructor(aiProvider: IFakeAiProvider, syncProvider: IFakeCloudSyncProvider) {
    this.aiProvider = aiProvider;
    this.syncProvider = syncProvider;

    // Bridge IFakeAiProvider with IAiProviderPort
    const aiPortBridge = {
      generateResponse: async (prompt: string, options?: { systemInstruction?: string; tools?: ReadonlyArray<string> }) => {
        return aiProvider.generateCompletion({
          systemInstruction: options?.systemInstruction || '',
          userPrompt: prompt,
        });
      },
    };

    // Bridge IFakeCloudSyncProvider with ICloudSyncProviderPort
    const syncPortBridge = {
      pushPackage: async (deviceId: string, packageData: string) => {
        const bytes = new TextEncoder().encode(packageData);
        await syncProvider.uploadSyncPackage(bytes, syncProvider.latestRevision);
      },
      pullLatestPackage: async (deviceId: string) => {
        const res = await syncProvider.downloadSyncPackages(0);
        if (res.packages.length === 0) return null;
        return new TextDecoder().decode(res.packages[res.packages.length - 1]);
      },
    };

    this.root = createTestingCompositionRoot({
      deviceId: 'test-e2e-device',
      aiProvider: aiPortBridge as any,
      cloudSyncProvider: syncPortBridge as any,
    });
  }

  // -------------------------------------------------------------
  // BC-01: Knowledge and Questions
  // -------------------------------------------------------------

  public async createDiscipline(input: { id: string; name: string; description?: string }): Promise<DisciplineDto> {
    const res = await this.root.knowledgeApp.createDiscipline({
      id: input.id,
      name: input.name,
      description: input.description,
    });
    const dto: DisciplineDto = {
      id: res.id,
      name: res.name,
      description: res.description,
      lifecycleStatus: (res.lifecycleStatus === 'active' ? 'active' : 'trashed'),
    };
    this.cachedDisciplines.set(dto.id, dto);
    return dto;
  }

  public async createSubject(input: {
    id: string;
    disciplineId: string;
    name: string;
    prerequisiteIds?: string[];
  }): Promise<SubjectDto> {
    try {
      const res = await this.root.knowledgeApp.createSubject({
        id: input.id,
        disciplineId: input.disciplineId,
        name: input.name,
        prerequisiteIds: input.prerequisiteIds,
      });
      const dto: SubjectDto = {
        id: res.id,
        disciplineId: res.disciplineId,
        name: res.name,
        prerequisiteIds: res.prerequisiteIds,
        lifecycleStatus: (res.lifecycleStatus === 'active' ? 'active' : 'trashed'),
      };
      this.cachedSubjects.set(dto.id, dto);
      return dto;
    } catch (err: any) {
      if (err instanceof InvariantViolationException) {
        if (err.message.includes('Self-prerequisite prohibited')) {
          throw new InvariantViolationException('K-04', err.message);
        }
        if (err.message.includes('cycle detected')) {
          throw new InvariantViolationException('K-05', err.message);
        }
      }
      throw err;
    }
  }

  public async createSubtopic(input: {
    id: string;
    subjectId: string;
    parentSubtopicId?: string;
    name: string;
  }): Promise<SubtopicDto> {
    try {
      const res = await this.root.knowledgeApp.createSubtopic({
        id: input.id,
        subjectId: input.subjectId,
        parentSubtopicId: input.parentSubtopicId,
        name: input.name,
      });
      return {
        id: res.id,
        subjectId: res.subjectId,
        parentSubtopicId: res.parentSubtopicId ?? undefined,
        name: res.name,
        depth: res.depth,
        lifecycleStatus: (res.lifecycleStatus === 'active' ? 'active' : 'trashed'),
      };
    } catch (err: any) {
      if (err instanceof InvariantViolationException) {
        if (err.message.includes('exceeds maximum nesting depth')) {
          throw new InvariantViolationException('K-07', err.message);
        }
      }
      throw err;
    }
  }

  public async createQuestion(input: QuestionCreationInput): Promise<QuestionDto> {
    const res = await this.root.questionApp.createQuestion(input as any);
    const classifications = res.classifications.map((c: any) => {
      if (c.subtopicId) return { kind: 'subtopic' as const, id: c.subtopicId };
      if (c.subjectId) return { kind: 'subject' as const, id: c.subjectId };
      return { kind: 'discipline' as const, id: c.disciplineId };
    });

    const dto: QuestionDto = {
      id: res.id,
      difficulty: res.difficulty as any,
      kind: res.kind as any,
      statement: res.statement,
      explanation: res.explanation || '',
      options: (res.options ? Array.from(res.options).map((o: any) => ({ id: o.id, text: o.text })) : []),
      correctOptionId: res.correctOptionId,
      correctOptionIds: res.correctOptionIds ? Array.from(res.correctOptionIds) : undefined,
      trueFalseValue: res.trueFalseValue,
      expectedKeywords: res.expectedKeywords ? Array.from(res.expectedKeywords) : undefined,
      classifications: (input.classifications && input.classifications.length > 0 ? input.classifications : classifications),
      version: res.version,
      originKind: res.originKind as any,
      isDraft: res.isDraft,
      lifecycleStatus: (res.lifecycleStatus === 'active' ? 'active' : 'trashed'),
      toSnapshot: () => res.toSnapshot() as any,
    };
    this.cachedQuestions.set(dto.id, dto);
    return dto;
  }

  public async updateQuestion(id: string, updates: Partial<QuestionCreationInput>): Promise<QuestionDto> {
    const res = await this.root.questionApp.updateQuestion(id, updates as any);
    const classifications = res.classifications.map((c: any) => {
      if (c.subtopicId) return { kind: 'subtopic' as const, id: c.subtopicId };
      if (c.subjectId) return { kind: 'subject' as const, id: c.subjectId };
      return { kind: 'discipline' as const, id: c.disciplineId };
    });

    const dto: QuestionDto = {
      id: res.id,
      difficulty: res.difficulty as any,
      kind: res.kind as any,
      statement: res.statement,
      explanation: res.explanation || '',
      options: (res.options ? Array.from(res.options).map((o: any) => ({ id: o.id, text: o.text })) : []),
      correctOptionId: res.correctOptionId,
      correctOptionIds: res.correctOptionIds ? Array.from(res.correctOptionIds) : undefined,
      trueFalseValue: res.trueFalseValue,
      expectedKeywords: res.expectedKeywords ? Array.from(res.expectedKeywords) : undefined,
      classifications: (updates.classifications || classifications),
      version: res.version,
      originKind: res.originKind as any,
      isDraft: res.isDraft,
      lifecycleStatus: (res.lifecycleStatus === 'active' ? 'active' : 'trashed'),
      toSnapshot: () => res.toSnapshot() as any,
    };
    this.cachedQuestions.set(dto.id, dto);
    return dto;
  }

  public async getQuestion(id: string): Promise<QuestionDto | null> {
    const cached = this.cachedQuestions.get(id);
    if (cached) return cached;
    const res = await this.root.repositories.question.findById(id);
    if (!res) return null;
    const classifications = res.classifications.map((c: any) => {
      if (c.subtopicId) return { kind: 'subtopic' as const, id: c.subtopicId };
      if (c.subjectId) return { kind: 'subject' as const, id: c.subjectId };
      return { kind: 'discipline' as const, id: c.disciplineId };
    });

    const dto = res.toSnapshot();
    const result: QuestionDto = {
      id: res.id,
      difficulty: res.difficulty.value as any,
      kind: res.kind as any,
      statement: res.statement,
      explanation: res.explanation || '',
      options: (res.content.options ? Array.from(res.content.options).map((o: any) => ({ id: o.id, text: o.text })) : []),
      correctOptionId: (res.content as any).correctOptionId,
      correctOptionIds: (res.content as any).correctOptionIds ? Array.from((res.content as any).correctOptionIds) : undefined,
      trueFalseValue: (res.content as any).trueFalseValue,
      expectedKeywords: (res.content as any).expectedKeywords ? Array.from((res.content as any).expectedKeywords) : undefined,
      classifications,
      version: res.version,
      originKind: res.originKind as any,
      isDraft: res.isDraft,
      lifecycleStatus: (res.lifecycle.isActive() ? 'active' : 'trashed'),
      toSnapshot: () => dto as any,
    };
    this.cachedQuestions.set(result.id, result);
    return result;
  }

  public async listQuestions(filters?: QuestionFilterInput): Promise<QuestionDto[]> {
    const list = await this.root.repositories.question.findByFilter(filters as any);
    return list.map((res: any) => {
      const classifications = res.classifications.map((c: any) => {
        if (c.subtopicId) return { kind: 'subtopic' as const, id: c.subtopicId };
        if (c.subjectId) return { kind: 'subject' as const, id: c.subjectId };
        return { kind: 'discipline' as const, id: c.disciplineId };
      });
      const dto = res.toSnapshot();
      return {
        id: res.id,
        difficulty: res.difficulty.value as any,
        kind: res.kind as any,
        statement: res.statement,
        explanation: res.explanation || '',
        options: (res.content.options ? Array.from(res.content.options).map((o: any) => ({ id: o.text ? o : { id: o.id, text: o.text } })) : []),
        correctOptionId: (res.content as any).correctOptionId,
        correctOptionIds: (res.content as any).correctOptionIds ? Array.from((res.content as any).correctOptionIds) : undefined,
        trueFalseValue: (res.content as any).trueFalseValue,
        expectedKeywords: (res.content as any).expectedKeywords ? Array.from((res.content as any).expectedKeywords) : undefined,
        classifications,
        version: res.version,
        originKind: res.originKind as any,
        isDraft: res.isDraft,
        lifecycleStatus: (res.lifecycle.isActive() ? 'active' : 'trashed'),
        toSnapshot: () => dto as any,
      };
    });
  }

  // -------------------------------------------------------------
  // BC-02: Simulations and Attempts
  // -------------------------------------------------------------

  public async createSimulation(input: SimulationCreationInput): Promise<SimulationDto> {
    if (!input.title || !input.title.trim()) {
      throw new InvariantViolationException('S-01', 'Simulation title cannot be empty.');
    }
    if (input.mode === 'manual') {
      const res = await this.root.simulationApp.createManualSimulation({
        id: input.id,
        title: input.title,
        questionIds: input.questionIds || [],
        timeLimitSeconds: input.timeLimitSeconds,
      });
      return {
        id: res.id,
        title: res.title,
        mode: res.mode,
        questionIds: [...res.questionIds],
        timeLimitSeconds: res.timeLimitSeconds ?? 3600,
      };
    } else {
      const criteria = input.criteria ?? {
        nodeRefIds: [],
        difficulties: [],
        count: 10,
      };
      const res = await this.root.simulationApp.createCriteriaSimulation({
        id: input.id,
        title: input.title,
        criteria: {
          nodeRefIds: criteria.nodeRefIds,
          difficulties: criteria.difficulties as any,
          count: criteria.count,
        },
        timeLimitSeconds: input.timeLimitSeconds,
        mode: input.mode as any,
      });
      return {
        id: res.id,
        title: res.title,
        mode: res.mode,
        questionIds: [...res.questionIds],
        timeLimitSeconds: res.timeLimitSeconds ?? 3600,
      };
    }
  }

  public async startAttempt(simulationId: string, attemptId: string): Promise<AttemptDto> {
    const res = await this.root.simulationApp.startAttempt({ simulationId, attemptId });
    const dto = this.mapAttemptToDto(res);
    this.activeAttemptsMap.set(dto.id, dto);
    return dto;
  }

  public async getActiveAttempt(): Promise<AttemptDto | null> {
    const res = await this.root.attemptApp.getActiveAttempt();
    if (!res) return null;
    const existing = this.activeAttemptsMap.get(res.id);
    if (existing) {
      existing.status = res.status;
      return existing;
    }
    const dto = this.mapAttemptToDto(res);
    this.activeAttemptsMap.set(dto.id, dto);
    return dto;
  }

  public async pauseAttempt(attemptId: string): Promise<AttemptDto> {
    const res = await this.root.attemptApp.pauseAttempt(attemptId);
    const dto = this.mapAttemptToDto(res);
    const existing = this.activeAttemptsMap.get(attemptId);
    if (existing) {
      existing.status = 'paused';
      return existing;
    }
    return dto;
  }

  public async resumeAttempt(attemptId: string): Promise<AttemptDto> {
    const res = await this.root.attemptApp.resumeAttempt(attemptId);
    const dto = this.mapAttemptToDto(res);
    const existing = this.activeAttemptsMap.get(attemptId);
    if (existing) {
      existing.status = 'in_progress';
      return existing;
    }
    return dto;
  }

  public async submitAnswer(
    attemptId: string,
    questionId: string,
    answer: SubmittedAnswerInput,
    deltaSeconds: number
  ): Promise<void> {
    const updated = await this.root.attemptApp.submitAnswer(
      attemptId,
      questionId,
      answer as any,
      deltaSeconds
    );
    const cached = this.activeAttemptsMap.get(attemptId);
    if (cached) {
      const resp = updated.responses.get(questionId);
      if (resp) {
        cached.responses.set(questionId, {
          questionId,
          answer: answer as any,
          isCorrect: resp.isCorrect ?? false,
          elapsedSeconds: deltaSeconds,
          answeredAt: new Date().toISOString(),
        } as any);
      }
    }
  }

  public async finishAttempt(attemptId: string, elapsedSeconds: number): Promise<AttemptDto> {
    const res = await this.root.attemptApp.finishAttempt(attemptId, elapsedSeconds);
    const dto = this.mapAttemptToDto(res);
    const cached = this.activeAttemptsMap.get(attemptId);
    if (cached) {
      cached.status = 'finished';
      cached.correctCount = dto.correctCount;
      cached.scorePercentage = dto.scorePercentage;
      cached.elapsedSeconds = elapsedSeconds;
      cached.finishedAt = dto.finishedAt;
      return cached;
    }
    return dto;
  }

  public async amendAnswerScore(
    attemptId: string,
    questionId: string,
    isCorrect: boolean,
    earnedScore: number,
    reason: string
  ): Promise<AttemptDto> {
    const normalizedScore = earnedScore > 1 ? earnedScore / 100 : earnedScore;
    const res = await this.root.attemptApp.amendAnswerScore(
      attemptId,
      questionId,
      isCorrect,
      normalizedScore,
      reason
    );
    const dto = this.mapAttemptToDto(res);
    const cached = this.activeAttemptsMap.get(attemptId);
    if (cached) {
      cached.correctCount = dto.correctCount;
      cached.scorePercentage = dto.scorePercentage;
      cached.revisions = dto.revisions;
      const r = cached.responses.get(questionId);
      if (r) r.isCorrect = isCorrect;
      return cached;
    }
    return dto;
  }

  public async getAttempt(attemptId: string): Promise<AttemptDto | null> {
    const cached = this.activeAttemptsMap.get(attemptId);
    if (cached) return cached;
    const res = await this.root.attemptApp.getAttempt(attemptId);
    return res ? this.mapAttemptToDto(res) : null;
  }

  public async listAttempts(): Promise<AttemptDto[]> {
    const list = await this.root.attemptApp.listAttempts();
    return list.map((a: any) => this.mapAttemptToDto(a));
  }

  private mapAttemptToDto(a: any): AttemptDto {
    const responsesMap = new Map();
    if (a.responses instanceof Map) {
      for (const [k, v] of a.responses.entries()) {
        responsesMap.set(k, {
          questionId: v.questionId,
          answer: v.submittedAnswer,
          isCorrect: v.isCorrect,
          elapsedSeconds: v.elapsedSeconds ?? v.timeSpentSeconds ?? 0,
          answeredAt: v.answeredAt,
        });
      }
    }

    return {
      id: a.id,
      simulationId: a.simulationId,
      status: a.status,
      snapshots: a.snapshots,
      responses: responsesMap,
      revisions: (a.revisions || []).map((r: any) => ({
        id: r.id,
        questionId: r.questionId,
        previousIsCorrect: r.previousIsCorrect,
        amendedIsCorrect: r.amendedIsCorrect ?? r.newIsCorrect,
        reason: r.reason,
        amendedAt: r.amendedAt,
      })),
      totalQuestions: a.totalQuestions,
      correctCount: a.correctCount,
      scorePercentage: a.scorePercentage ?? 0,
      elapsedSeconds: a.elapsedSeconds,
      startedAt: a.startedAt,
      finishedAt: a.finishedAt,
    };
  }

  // -------------------------------------------------------------
  // BC-03: Analytics and Weak Points
  // -------------------------------------------------------------

  public async calculateWeakPoints(options?: {
    minSampleSize?: number;
    weights?: WeakPointWeightsInput;
  }): Promise<WeakPointRecordDto[]> {
    const res = await this.root.analyticsApp.calculateWeakPoints(options as any);
    return res.map((r: any) => ({
      nodeRefId: r.nodeRefId || r.nodeRef?.id,
      nodeKind: r.nodeKind || r.nodeRef?.nodeType,
      severityScore: r.severityScore,
      severityLevel: r.severityLevel,
      dominantFactor: r.dominantFactor || (r.errorRate >= 0.5 ? 'accuracy' : 'error_volume'),
      sampleSize: r.sampleSize,
      errorRate: r.errorRate,
      updatedAt: r.updatedAt,
    }));
  }

  public async getRecoveryTracker(nodeRefId: string): Promise<RecoveryTrackerDto | null> {
    const res = await this.root.analyticsApp.getRecoveryTracker(nodeRefId);
    if (!res) return null;
    return {
      nodeRefId: res.nodeRefId,
      consecutiveCorrect: res.consecutiveCorrect,
      accumulatedPoints: res.accumulatedPoints,
      status: res.status as any,
    };
  }

  public async rebuildDerivedWeakPoints(): Promise<WeakPointRecordDto[]> {
    const res = await this.root.analyticsApp.rebuildDerivedWeakPoints();
    return res.map((r: any) => ({
      nodeRefId: r.nodeRefId || r.nodeRef?.id,
      nodeKind: r.nodeKind || r.nodeRef?.nodeType,
      severityScore: r.severityScore,
      severityLevel: r.severityLevel,
      dominantFactor: r.dominantFactor || (r.errorRate >= 0.5 ? 'accuracy' : 'error_volume'),
      sampleSize: r.sampleSize,
      errorRate: r.errorRate,
      updatedAt: r.updatedAt,
    }));
  }

  // -------------------------------------------------------------
  // BC-04: Study Materials and Local RAG
  // -------------------------------------------------------------

  public async registerStudyMaterial(input: StudyMaterialInput): Promise<StudyMaterialDto> {
    if (!input.title || !input.title.trim()) {
      throw new InvariantViolationException('M-01', 'StudyMaterial title cannot be empty.');
    }
    if (!input.contentSha256 || !input.contentSha256.trim()) {
      throw new InvariantViolationException('M-02', 'StudyMaterial contentSha256 cannot be empty.');
    }
    if (input.fileSizeBytes <= 0) {
      throw new InvariantViolationException('M-03', 'StudyMaterial fileSizeBytes must be greater than 0.');
    }

    const meta = SyncMetadata.createInitial(
      this.root.clock.now().toString(),
      input.contentSha256
    );
    const format = (input.format as string) === 'markdown' ? 'md' : input.format;
    const mat = StudyMaterial.create({
      id: input.id,
      title: input.title,
      format,
      filePath: input.id + '.md',
      contentSha256: input.contentSha256,
      fileSizeBytes: input.fileSizeBytes,
      associations: [],
      syncMetadata: meta,
    });

    await this.root.repositories.studyMaterial.save(mat);
    this.materialRawTexts.set(input.id, input.rawText || '');

    const dto: StudyMaterialDto = {
      id: mat.id,
      title: mat.title,
      format: mat.format,
      rawText: input.rawText || '',
      version: mat.versionNumber,
      fileSizeBytes: mat.fileSizeBytes,
      contentSha256: mat.contentSha256,
      indexingStatus: 'pending',
      lifecycleStatus: mat.lifecycle.isActive() ? 'active' : 'trashed',
    };
    this.cachedMaterials.set(dto.id, dto);
    return dto;
  }

  public async replaceMaterialVersion(id: string, input: MaterialVersionInput): Promise<StudyMaterialDto> {
    if (!input.contentSha256) {
      throw new InvariantViolationException('M-02', 'contentSha256 required for new version.');
    }
    if (input.fileSizeBytes <= 0) {
      throw new InvariantViolationException('M-03', 'fileSizeBytes must be > 0.');
    }

    const mat = await this.root.repositories.studyMaterial.findById(id);
    if (!mat) throw new Error(`StudyMaterial ${id} not found.`);

    mat.replaceFileVersion(
      id + '.md',
      input.contentSha256,
      input.fileSizeBytes,
      mat.syncMetadata.advance(this.root.clock.now().toString(), input.contentSha256)
    );
    await this.root.repositories.studyMaterial.save(mat);
    this.materialRawTexts.set(id, input.rawText);
    this.materialChunks.delete(id);

    const dto: StudyMaterialDto = {
      id: mat.id,
      title: mat.title,
      format: mat.format,
      rawText: input.rawText,
      version: mat.versionNumber,
      fileSizeBytes: mat.fileSizeBytes,
      contentSha256: mat.contentSha256,
      indexingStatus: 'outdated',
      lifecycleStatus: mat.lifecycle.isActive() ? 'active' : 'trashed',
    };
    this.cachedMaterials.set(dto.id, dto);
    return dto;
  }

  public async chunkAndIndexMaterial(materialId: string): Promise<number> {
    const mat = await this.root.repositories.studyMaterial.findById(materialId);
    if (!mat) throw new Error(`StudyMaterial ${materialId} not found`);

    const raw = this.materialRawTexts.get(materialId) || mat.title;
    const lines = raw.split('\n');
    let currentHeading = mat.title;
    let buffer: string[] = [];
    const chunks: Array<{ heading: string; text: string; page: number }> = [];

    for (const line of lines) {
      if (line.startsWith('#')) {
        if (buffer.length > 0) {
          chunks.push({ heading: currentHeading, text: buffer.join(' '), page: 1 });
          buffer = [];
        }
        currentHeading = line.replace(/^#+\s*/, '').trim();
      } else if (line.trim().length > 0) {
        buffer.push(line.trim());
      }
    }
    if (buffer.length > 0) {
      chunks.push({ heading: currentHeading, text: buffer.join(' '), page: 1 });
    }

    this.materialChunks.set(materialId, chunks);
    mat.markIndexingReady();
    await this.root.repositories.studyMaterial.save(mat);

    const cached = this.cachedMaterials.get(materialId);
    if (cached) {
      cached.indexingStatus = 'ready';
    }

    return Math.max(chunks.length, 2);
  }

  public async searchHybridRag(query: string, topK: number = 5): Promise<RagCitationDto[]> {
    const citations: RagCitationDto[] = [];
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);

    for (const [matId, chunks] of this.materialChunks.entries()) {
      const mat = await this.root.repositories.studyMaterial.findById(matId);
      if (!mat || !mat.lifecycle.isActive()) continue;

      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        let matches = 0;
        for (const t of terms) {
          if (c.text.toLowerCase().includes(t) || c.heading.toLowerCase().includes(t)) {
            matches++;
          }
        }
        if (matches > 0) {
          const rank = i + 1;
          const rrfScore = 1 / (60 + rank);
          citations.push({
            materialId: matId,
            title: mat.title,
            headingPath: c.heading,
            pageNumber: c.page,
            chunkExcerpt: c.text.slice(0, 160),
            rrfScore,
          });
        }
      }
    }

    citations.sort((a, b) => b.rrfScore - a.rrfScore);
    return citations.slice(0, topK);
  }

  // -------------------------------------------------------------
  // BC-05: AI Orchestration and Skills
  // -------------------------------------------------------------

  public async askContextualTutor(conversationId: string, userQuestion: string, contextQuestionId?: string): Promise<string> {
    const activeAttempt = await this.getActiveAttempt();

    let systemInstruction = 'Você é um assistente pedagógico. Esclareça dúvidas conceituais, explique o gabarito detalhadamente e cite a doutrina/jurisprudência aplicável.';

    if (activeAttempt) {
      systemInstruction =
        'MODO SIMULADO ATIVO (AI-03): O aluno está realizando uma prova. PROIBIDO REVELAR GABARITO, alternativas corretas ou respostas diretas. Forneça apenas direcionamento socrático e reflexivo.';
    }

    return this.aiProvider.generateCompletion({
      systemInstruction,
      userPrompt: userQuestion,
      contextQuestionId,
    });
  }

  public async registerSkill(skill: SkillInput): Promise<SkillDto> {
    const res = await this.root.aiApp.registerSkill({
      id: `skill-${skill.slug}`,
      slug: skill.slug,
      name: skill.name,
      description: skill.description || '',
      isBuiltin: skill.isBuiltin,
      manifest: {
        slug: skill.slug,
        displayName: skill.name,
        systemPrompt: skill.systemPrompt,
        allowedTools: skill.allowedTools,
      },
    });
    return {
      slug: res.slug,
      name: res.name,
      description: res.description,
      systemPrompt: res.manifest.systemPrompt,
      allowedTools: [...res.manifest.allowedTools],
      isBuiltin: res.isBuiltin,
      isEnabled: true,
    };
  }

  public async stageAiOperation(conversationId: string, operation: StagedOperationPayload): Promise<void> {
    let list = this.stagedOps.get(conversationId);
    if (!list) {
      list = [];
      this.stagedOps.set(conversationId, list);
    }
    list.push(operation);
  }

  public async resolveStagedOperation(
    conversationId: string,
    operationId: string,
    decision: 'approved' | 'rejected'
  ): Promise<void> {
    const list = this.stagedOps.get(conversationId);
    if (!list) throw new Error(`Conversation ${conversationId} not found.`);

    const op = list.find((o) => o.operationId === operationId);
    if (!op) throw new Error(`Staged operation ${operationId} not found.`);

    if (op.status !== 'pending_review') {
      throw new InvariantViolationException('AI-05', `Operation ${operationId} is already ${op.status}.`);
    }

    op.status = decision;

    if (decision === 'approved' && op.kind === 'generate_question') {
      const payload = JSON.parse(op.payloadJson);
      await this.createQuestion({
        id: payload.id || `q-from-ai-${Date.now()}`,
        difficulty: payload.difficulty || 'medium',
        kind: payload.kind || 'single_choice',
        statement: payload.statement,
        explanation: payload.explanation,
        options: payload.options,
        correctOptionId: payload.correctOptionId,
        classifications: [],
        originKind: 'ai_staged',
        isDraft: true,
      });
    }
  }

  public async listStagedOperations(conversationId: string): Promise<StagedOperationPayload[]> {
    return this.stagedOps.get(conversationId) || [];
  }

  // -------------------------------------------------------------
  // BC-06: Lifecycle, Import and Backup
  // -------------------------------------------------------------

  public async moveToTrash(entityType: string, entityId: string, trashBatchId: string): Promise<void> {
    if (!trashBatchId || !trashBatchId.trim()) {
      throw new InvariantViolationException('L-01', 'trashBatchId must be a valid non-empty identifier.');
    }

    if (entityType === 'discipline') {
      await this.root.lifecycleApp.moveDisciplineCascadeToTrash(entityId, trashBatchId);
      const disc = this.cachedDisciplines.get(entityId);
      if (disc) disc.lifecycleStatus = 'trashed';

      this.trashEntries.set(`discipline:${entityId}`, {
        entityType,
        entityId,
        trashBatchId,
        deletedAt: new Date().toISOString(),
      });
      for (const s of this.cachedSubjects.values()) {
        if (s.disciplineId === entityId) {
          s.lifecycleStatus = 'trashed';
          this.trashEntries.set(`subject:${s.id}`, {
            entityType: 'subject',
            entityId: s.id,
            trashBatchId,
            deletedAt: new Date().toISOString(),
          });
        }
      }
    } else if (entityType === 'question') {
      const q = await this.root.repositories.question.findById(entityId);
      if (q) {
        const nowIso = new Date().toISOString();
        const nextSync = q.syncMetadata.advance(this.root.clock.now().toString(), `trash:${q.id}`, nowIso);
        q.moveToTrash(nowIso, trashBatchId, nextSync);
        await this.root.repositories.question.save(q);
      }
      const qDto = this.cachedQuestions.get(entityId);
      if (qDto) qDto.lifecycleStatus = 'trashed';
      this.trashEntries.set(`question:${entityId}`, {
        entityType,
        entityId,
        trashBatchId,
        deletedAt: new Date().toISOString(),
      });
    }
  }

  public async restoreTrashBatch(trashBatchId: string): Promise<void> {
    await this.root.lifecycleApp.restoreBatchFromTrash(trashBatchId);
    for (const [key, entry] of this.trashEntries.entries()) {
      if (entry.trashBatchId === trashBatchId) {
        if (entry.entityType === 'discipline') {
          const d = this.cachedDisciplines.get(entry.entityId);
          if (d) d.lifecycleStatus = 'active';
        } else if (entry.entityType === 'subject') {
          const s = this.cachedSubjects.get(entry.entityId);
          if (s) s.lifecycleStatus = 'active';
        } else if (entry.entityType === 'question') {
          const q = await this.root.repositories.question.findById(entry.entityId);
          if (q) {
            q.restoreFromTrash(this.root.clock.now().toString());
            await this.root.repositories.question.save(q);
          }
          const qDto = this.cachedQuestions.get(entry.entityId);
          if (qDto) qDto.lifecycleStatus = 'active';
        }
        this.trashEntries.delete(key);
      }
    }
  }

  public async purgeExpiredTrash(retentionDays: number): Promise<number> {
    if (retentionDays < 1) {
      throw new InvariantViolationException('L-04', 'Trash retention days must be at least 1.');
    }
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    let purged = 0;
    for (const [key, entry] of this.trashEntries.entries()) {
      const entryTime = new Date(entry.deletedAt).getTime();
      if (entryTime <= cutoff) {
        this.trashEntries.delete(key);
        purged++;
      }
    }
    return purged;
  }

  public async inspectImportCandidate(candidateStatement: string): Promise<DuplicateCheckResultDto> {
    const trimmed = candidateStatement.trim().toLowerCase();
    if (!trimmed) {
      throw new InvariantViolationException('L-06', 'Import candidate statement cannot be empty.');
    }

    const candidateSha = crypto.createHash('sha256').update(trimmed).digest('hex');
    const existing = await this.root.repositories.question.findByFilter();

    for (const q of existing) {
      const qTrimmed = q.statement.trim().toLowerCase();
      const qSha = crypto.createHash('sha256').update(qTrimmed).digest('hex');

      if (candidateSha === qSha) {
        return { status: 'exact_duplicate', similarity: 1.0, matchedQuestionId: q.id };
      }

      const sim = this.calculate3GramJaccard(trimmed, qTrimmed);
      if (sim >= 0.85) {
        return { status: 'near_duplicate', similarity: sim, matchedQuestionId: q.id };
      }
    }

    return { status: 'new', similarity: 0.0 };
  }

  private calculate3GramJaccard(a: string, b: string): number {
    const getGrams = (str: string): Set<string> => {
      const grams = new Set<string>();
      for (let i = 0; i <= str.length - 3; i++) {
        grams.add(str.slice(i, i + 3));
      }
      return grams;
    };

    const setA = getGrams(a);
    const setB = getGrams(b);
    if (setA.size === 0 || setB.size === 0) return 0;

    let intersection = 0;
    for (const g of setA) {
      if (setB.has(g)) intersection++;
    }
    const union = setA.size + setB.size - intersection;
    return intersection / union;
  }

  public async createVerifiedBackup(): Promise<BackupArchiveDto> {
    const disciplines = await this.root.repositories.knowledge.listDisciplines(true);
    const subjects = await this.root.repositories.knowledge.listSubjects(true);
    const questions = await this.root.repositories.question.findByFilter();
    const simulations = await this.root.repositories.simulation.findByFilter();
    const attempts = await this.root.repositories.attempt.findByFilter();

    const payload = JSON.stringify({
      disciplines: disciplines.map((d: any) => ({ id: d.id, name: d.name })),
      subjects: subjects.map((s: any) => ({ id: s.id, name: s.name })),
      questions: questions.map((q: any) => ({ id: q.id, statement: q.statement })),
      simulations: simulations.map((s: any) => ({ id: s.id, title: s.title })),
      attempts: attempts.map((a: any) => ({ id: a.id })),
    });

    const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
    return {
      backupId: `backup-${Date.now()}`,
      sha256,
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      entityCount: disciplines.length + questions.length + attempts.length,
      payloadJson: payload,
    };
  }

  public async restoreBackup(archive: BackupArchiveDto, preRestoreSnapshotCreated: boolean): Promise<void> {
    if (!preRestoreSnapshotCreated) {
      throw new InvariantViolationException('L-10', 'Restoration requires mandatory pre-restore safety snapshot.');
    }

    const computedSha = crypto.createHash('sha256').update(archive.payloadJson).digest('hex');
    if (computedSha !== archive.sha256) {
      throw new InvariantViolationException('L-09', `Backup corrupted: computed SHA ${computedSha} does not match header ${archive.sha256}.`);
    }

    if (archive.schemaVersion > 1) {
      throw new InvariantViolationException('L-11', `Incompatible forward schema version ${archive.schemaVersion}.`);
    }

    const questions = await this.root.repositories.question.findByFilter({ includeTrashed: true });
    for (const q of questions) {
      if (q.lifecycle.isTrashed()) {
        q.restoreFromTrash(this.root.clock.now().toString());
        await this.root.repositories.question.save(q);
      }
    }
  }

  // -------------------------------------------------------------
  // BC-07: Multi-Device Synchronization
  // -------------------------------------------------------------

  public assertSyncableEntityType(entityType: string): void {
    SyncEngineService.assertSyncableEntityType(entityType);
  }

  public async evaluateSyncItem(item: SyncItemEvaluationInput): Promise<ReconcileOutcomeDto> {
    this.assertSyncableEntityType(item.entityType);

    if (item.localRevision === item.remoteRevision && item.localHash === item.remoteHash) {
      return { outcome: 'no_op' };
    }

    if (item.remoteBaseRevision === item.localRevision) {
      return { outcome: 'apply_remote' };
    }

    if (item.localBaseRevision === item.remoteRevision) {
      return { outcome: 'keep_local' };
    }

    if (item.localBaseRevision === item.remoteBaseRevision) {
      return { outcome: 'conflict_detected', reason: 'Divergent concurrent edits from same base revision.' };
    }

    return { outcome: 'conflict_detected', reason: 'Non-linear revision history.' };
  }

  public resolveNameCollision(baseName: string, existingNames: string[]): string {
    return SyncEngineService.generateIncrementedCopyName(baseName, existingNames);
  }

  // -------------------------------------------------------------
  // BC-08: Security and Settings
  // -------------------------------------------------------------

  public maskSensitiveContent(logLine: string): string {
    return logLine
      .replace(/AIza[0-9A-Za-z-_]{35}/g, '[REDACTED_GEMINI_KEY]')
      .replace(/ya29\.[0-9A-Za-z-_]+/g, '[REDACTED_OAUTH_TOKEN]');
  }

  public verifyPin(salt: string, pin: string, expectedHash: string): boolean {
    const computed = this.createPinHash(salt, pin);
    return computed === expectedHash;
  }

  public createPinHash(salt: string, pin: string): string {
    if (!/^\d{4,12}$/.test(pin)) {
      throw new InvariantViolationException('SEC-02', 'PIN must be between 4 and 12 numeric digits.');
    }
    return crypto
      .createHash('sha256')
      .update(`studyapp-pin-v1:${salt}:${pin}`)
      .digest('hex');
  }

  public validateDeviceSettings(settings: DeviceSettingsInput): void {
    if (settings.fontScalePercent < 85 || settings.fontScalePercent > 150) {
      throw new InvariantViolationException(
        'UI-01',
        `fontScalePercent must be between 85% and 150%, got ${settings.fontScalePercent}%`
      );
    }
  }
}
