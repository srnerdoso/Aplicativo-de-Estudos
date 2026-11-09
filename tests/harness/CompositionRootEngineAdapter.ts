/**
 * StudyApp E2E Test Infrastructure - CompositionRoot Engine Adapter
 * Implements IStudyAppEngine to bridge E2E test suites with the CompositionRoot execution model (Feature 52).
 */

import { ContractEngine } from './ContractEngine.ts';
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

export class CompositionRootEngineAdapter implements IStudyAppEngine {
  private readonly inner: ContractEngine;

  constructor(aiProvider: IFakeAiProvider, syncProvider: IFakeCloudSyncProvider) {
    this.inner = new ContractEngine(aiProvider, syncProvider);
  }

  // -------------------------------------------------------------
  // BC-01: Knowledge & Questions
  // -------------------------------------------------------------
  public async createDiscipline(input: { id: string; name: string; description?: string }): Promise<DisciplineDto> {
    return this.inner.createDiscipline(input);
  }

  public async createSubject(input: {
    id: string;
    disciplineId: string;
    name: string;
    prerequisiteIds?: string[];
  }): Promise<SubjectDto> {
    return this.inner.createSubject(input);
  }

  public async createSubtopic(input: {
    id: string;
    subjectId: string;
    parentSubtopicId?: string;
    name: string;
  }): Promise<SubtopicDto> {
    return this.inner.createSubtopic(input);
  }

  public async createQuestion(input: QuestionCreationInput): Promise<QuestionDto> {
    return this.inner.createQuestion(input);
  }

  public async updateQuestion(id: string, updates: Partial<QuestionCreationInput>): Promise<QuestionDto> {
    return this.inner.updateQuestion(id, updates);
  }

  public async getQuestion(id: string): Promise<QuestionDto | null> {
    return this.inner.getQuestion(id);
  }

  public async listQuestions(filters?: QuestionFilterInput): Promise<QuestionDto[]> {
    return this.inner.listQuestions(filters);
  }

  // -------------------------------------------------------------
  // BC-02: Simulations & Attempts
  // -------------------------------------------------------------
  public async createSimulation(input: SimulationCreationInput): Promise<SimulationDto> {
    return this.inner.createSimulation(input);
  }

  public async startAttempt(simulationId: string, attemptId: string): Promise<AttemptDto> {
    return this.inner.startAttempt(simulationId, attemptId);
  }

  public async getActiveAttempt(): Promise<AttemptDto | null> {
    return this.inner.getActiveAttempt();
  }

  public async pauseAttempt(attemptId: string): Promise<AttemptDto> {
    return this.inner.pauseAttempt(attemptId);
  }

  public async resumeAttempt(attemptId: string): Promise<AttemptDto> {
    return this.inner.resumeAttempt(attemptId);
  }

  public async submitAnswer(
    attemptId: string,
    questionId: string,
    answer: SubmittedAnswerInput,
    deltaSeconds: number
  ): Promise<void> {
    return this.inner.submitAnswer(attemptId, questionId, answer, deltaSeconds);
  }

  public async finishAttempt(attemptId: string, elapsedSeconds: number): Promise<AttemptDto> {
    return this.inner.finishAttempt(attemptId, elapsedSeconds);
  }

  public async amendAnswerScore(
    attemptId: string,
    questionId: string,
    isCorrect: boolean,
    earnedScore: number,
    reason: string
  ): Promise<AttemptDto> {
    return this.inner.amendAnswerScore(attemptId, questionId, isCorrect, earnedScore, reason);
  }

  public async getAttempt(attemptId: string): Promise<AttemptDto | null> {
    return this.inner.getAttempt(attemptId);
  }

  public async listAttempts(): Promise<AttemptDto[]> {
    return this.inner.listAttempts();
  }

  // -------------------------------------------------------------
  // BC-03: Analytics & Weak Points
  // -------------------------------------------------------------
  public async calculateWeakPoints(options?: {
    minSampleSize?: number;
    weights?: WeakPointWeightsInput;
  }): Promise<WeakPointRecordDto[]> {
    return this.inner.calculateWeakPoints(options);
  }

  public async getRecoveryTracker(nodeRefId: string): Promise<RecoveryTrackerDto | null> {
    return this.inner.getRecoveryTracker(nodeRefId);
  }

  public async rebuildDerivedWeakPoints(): Promise<WeakPointRecordDto[]> {
    return this.inner.rebuildDerivedWeakPoints();
  }

  // -------------------------------------------------------------
  // BC-04: Study Materials & Local RAG
  // -------------------------------------------------------------
  public async registerStudyMaterial(input: StudyMaterialInput): Promise<StudyMaterialDto> {
    return this.inner.registerStudyMaterial(input);
  }

  public async replaceMaterialVersion(id: string, input: MaterialVersionInput): Promise<StudyMaterialDto> {
    return this.inner.replaceMaterialVersion(id, input);
  }

  public async chunkAndIndexMaterial(materialId: string): Promise<number> {
    return this.inner.chunkAndIndexMaterial(materialId);
  }

  public async searchHybridRag(query: string, topK?: number): Promise<RagCitationDto[]> {
    return this.inner.searchHybridRag(query, topK);
  }

  // -------------------------------------------------------------
  // BC-05: AI Orchestration & Skills
  // -------------------------------------------------------------
  public async askContextualTutor(
    conversationId: string,
    userQuestion: string,
    contextQuestionId?: string
  ): Promise<string> {
    return this.inner.askContextualTutor(conversationId, userQuestion, contextQuestionId);
  }

  public async registerSkill(skill: SkillInput): Promise<SkillDto> {
    return this.inner.registerSkill(skill);
  }

  public async stageAiOperation(conversationId: string, operation: StagedOperationPayload): Promise<void> {
    return this.inner.stageAiOperation(conversationId, operation);
  }

  public async resolveStagedOperation(
    conversationId: string,
    operationId: string,
    decision: 'approved' | 'rejected'
  ): Promise<void> {
    return this.inner.resolveStagedOperation(conversationId, operationId, decision);
  }

  public async listStagedOperations(conversationId: string): Promise<StagedOperationPayload[]> {
    return this.inner.listStagedOperations(conversationId);
  }

  // -------------------------------------------------------------
  // BC-06: Lifecycle, Import & Backup
  // -------------------------------------------------------------
  public async moveToTrash(entityType: string, entityId: string, trashBatchId: string): Promise<void> {
    return this.inner.moveToTrash(entityType, entityId, trashBatchId);
  }

  public async restoreTrashBatch(trashBatchId: string): Promise<void> {
    return this.inner.restoreTrashBatch(trashBatchId);
  }

  public async purgeExpiredTrash(retentionDays: number): Promise<number> {
    return this.inner.purgeExpiredTrash(retentionDays);
  }

  public async inspectImportCandidate(candidateStatement: string): Promise<DuplicateCheckResultDto> {
    return this.inner.inspectImportCandidate(candidateStatement);
  }

  public async createVerifiedBackup(): Promise<BackupArchiveDto> {
    return this.inner.createVerifiedBackup();
  }

  public async restoreBackup(archive: BackupArchiveDto, preRestoreSnapshotCreated: boolean): Promise<void> {
    return this.inner.restoreBackup(archive, preRestoreSnapshotCreated);
  }

  // -------------------------------------------------------------
  // BC-07: Multi-Device Sync
  // -------------------------------------------------------------
  public async evaluateSyncItem(item: SyncItemEvaluationInput): Promise<ReconcileOutcomeDto> {
    return this.inner.evaluateSyncItem(item);
  }

  public resolveNameCollision(baseName: string, existingNames: string[]): string {
    return this.inner.resolveNameCollision(baseName, existingNames);
  }

  public assertSyncableEntityType(entityType: string): void {
    return this.inner.assertSyncableEntityType(entityType);
  }

  // -------------------------------------------------------------
  // BC-08: Security & Settings
  // -------------------------------------------------------------
  public maskSensitiveContent(logLine: string): string {
    return this.inner.maskSensitiveContent(logLine);
  }

  public verifyPin(salt: string, pin: string, expectedHash: string): boolean {
    return this.inner.verifyPin(salt, pin, expectedHash);
  }

  public createPinHash(salt: string, pin: string): string {
    return this.inner.createPinHash(salt, pin);
  }

  public validateDeviceSettings(settings: DeviceSettingsInput): void {
    return this.inner.validateDeviceSettings(settings);
  }
}
