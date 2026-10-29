/**
 * StudyApp E2E Test Infrastructure - Type Definitions
 */

export type TestTier = 1 | 2 | 3 | 4;

export interface TestCase {
  id: string;
  name: string;
  tier: TestTier;
  featureOrContext: string;
  fn: (context: HarnessContext) => Promise<void> | void;
}

export interface TestSuite {
  name: string;
  tier: TestTier;
  cases: TestCase[];
}

export interface TestResult {
  suiteName: string;
  testId: string;
  testName: string;
  tier: TestTier;
  passed: boolean;
  durationMs: number;
  error?: Error;
}

export interface SuiteSummary {
  suiteName: string;
  total: number;
  passed: number;
  failed: number;
  durationMs: number;
}

export interface RunnerOptions {
  tierFilter?: TestTier;
  pattern?: string;
  bailOnError?: boolean;
}

export interface HarnessContext {
  aiProvider: IFakeAiProvider;
  syncProvider: IFakeCloudSyncProvider;
  engine: IStudyAppEngine;
  reset(): void;
}

export interface IFakeAiProvider {
  lastPrompt: string;
  lastSystemInstruction: string;
  lastContextQuestionId: string | null;
  spoilerProtectionEnforced: boolean;
  failNextCall: boolean;
  generateCompletion(input: {
    systemInstruction: string;
    userPrompt: string;
    contextQuestionId?: string;
  }): Promise<string>;
  generateQuestionDraft(topic: string, difficulty: string): Promise<StagedOperationPayload>;
  reset(): void;
}

export interface IFakeCloudSyncProvider {
  packages: Map<number, Uint8Array>;
  latestRevision: number;
  networkOnline: boolean;
  simulateConflict: boolean;
  uploadSyncPackage(payload: Uint8Array, baseRevision: number): Promise<{ revision: number; etag: string }>;
  downloadSyncPackages(sinceRevision: number): Promise<{ packages: Uint8Array[]; latestRevision: number }>;
  reset(): void;
}

export interface StagedOperationPayload {
  operationId: string;
  kind: 'generate_question' | 'restructure_tree' | 'study_plan';
  summary: string;
  payloadJson: string;
  status: 'pending_review' | 'approved' | 'rejected';
}

export interface IStudyAppEngine {
  // BC-01 Knowledge & Questions
  createDiscipline(input: { id: string; name: string; description?: string }): Promise<DisciplineDto>;
  createSubject(input: { id: string; disciplineId: string; name: string; prerequisiteIds?: string[] }): Promise<SubjectDto>;
  createSubtopic(input: { id: string; subjectId: string; parentSubtopicId?: string; name: string }): Promise<SubtopicDto>;
  createQuestion(input: QuestionCreationInput): Promise<QuestionDto>;
  updateQuestion(id: string, updates: Partial<QuestionCreationInput>): Promise<QuestionDto>;
  getQuestion(id: string): Promise<QuestionDto | null>;
  listQuestions(filters?: QuestionFilterInput): Promise<QuestionDto[]>;

  // BC-02 Simulations & Attempts
  createSimulation(input: SimulationCreationInput): Promise<SimulationDto>;
  startAttempt(simulationId: string, attemptId: string): Promise<AttemptDto>;
  getActiveAttempt(): Promise<AttemptDto | null>;
  pauseAttempt(attemptId: string): Promise<AttemptDto>;
  resumeAttempt(attemptId: string): Promise<AttemptDto>;
  submitAnswer(attemptId: string, questionId: string, answer: SubmittedAnswerInput, deltaSeconds: number): Promise<void>;
  finishAttempt(attemptId: string, elapsedSeconds: number): Promise<AttemptDto>;
  amendAnswerScore(attemptId: string, questionId: string, isCorrect: boolean, earnedScore: number, reason: string): Promise<AttemptDto>;
  getAttempt(attemptId: string): Promise<AttemptDto | null>;
  listAttempts(): Promise<AttemptDto[]>;

  // BC-03 Analytics & Weak Points
  calculateWeakPoints(options?: { minSampleSize?: number; weights?: WeakPointWeightsInput }): Promise<WeakPointRecordDto[]>;
  getRecoveryTracker(nodeRefId: string): Promise<RecoveryTrackerDto | null>;
  rebuildDerivedWeakPoints(): Promise<WeakPointRecordDto[]>;

  // BC-04 Study Materials & Local RAG
  registerStudyMaterial(input: StudyMaterialInput): Promise<StudyMaterialDto>;
  replaceMaterialVersion(id: string, input: MaterialVersionInput): Promise<StudyMaterialDto>;
  chunkAndIndexMaterial(materialId: string): Promise<number>;
  searchHybridRag(query: string, topK?: number): Promise<RagCitationDto[]>;

  // BC-05 AI Orchestration & Skills
  askContextualTutor(conversationId: string, userQuestion: string, contextQuestionId?: string): Promise<string>;
  registerSkill(skill: SkillInput): Promise<SkillDto>;
  stageAiOperation(conversationId: string, operation: StagedOperationPayload): Promise<void>;
  resolveStagedOperation(conversationId: string, operationId: string, decision: 'approved' | 'rejected'): Promise<void>;
  listStagedOperations(conversationId: string): Promise<StagedOperationPayload[]>;

  // BC-06 Lifecycle, Import & Backup
  moveToTrash(entityType: string, entityId: string, trashBatchId: string): Promise<void>;
  restoreTrashBatch(trashBatchId: string): Promise<void>;
  purgeExpiredTrash(retentionDays: number): Promise<number>;
  inspectImportCandidate(candidateStatement: string): Promise<DuplicateCheckResultDto>;
  createVerifiedBackup(): Promise<BackupArchiveDto>;
  restoreBackup(archive: BackupArchiveDto, preRestoreSnapshotCreated: boolean): Promise<void>;

  // BC-07 Multi-Device Sync
  evaluateSyncItem(item: SyncItemEvaluationInput): Promise<ReconcileOutcomeDto>;
  resolveNameCollision(baseName: string, existingNames: string[]): string;
  assertSyncableEntityType(entityType: string): void;

  // BC-08 Security & Settings
  maskSensitiveContent(logLine: string): string;
  verifyPin(salt: string, pin: string, expectedHash: string): boolean;
  createPinHash(salt: string, pin: string): string;
  validateDeviceSettings(settings: DeviceSettingsInput): void;
}

export interface DisciplineDto {
  id: string;
  name: string;
  description: string;
  lifecycleStatus: 'active' | 'trashed';
}

export interface SubjectDto {
  id: string;
  disciplineId: string;
  name: string;
  prerequisiteIds: string[];
  lifecycleStatus: 'active' | 'trashed';
}

export interface SubtopicDto {
  id: string;
  subjectId: string;
  parentSubtopicId?: string;
  name: string;
  depth: number;
  lifecycleStatus: 'active' | 'trashed';
}

export interface QuestionCreationInput {
  id: string;
  difficulty: 'easy' | 'medium' | 'hard';
  kind: 'single_choice' | 'multiple_choice' | 'true_false' | 'open_ended';
  statement: string;
  explanation?: string;
  options?: Array<{ id: string; text: string }>;
  correctOptionId?: string;
  correctOptionIds?: string[];
  trueFalseValue?: boolean;
  expectedKeywords?: string[];
  classifications: Array<{ kind: 'discipline' | 'subject' | 'subtopic'; id: string }>;
  originKind?: 'manual' | 'imported' | 'ai_staged';
  isDraft?: boolean;
}

export interface QuestionDto {
  id: string;
  difficulty: 'easy' | 'medium' | 'hard';
  kind: 'single_choice' | 'multiple_choice' | 'true_false' | 'open_ended';
  statement: string;
  explanation: string;
  options: Array<{ id: string; text: string }>;
  correctOptionId?: string;
  correctOptionIds?: string[];
  trueFalseValue?: boolean;
  expectedKeywords?: string[];
  classifications: Array<{ kind: 'discipline' | 'subject' | 'subtopic'; id: string }>;
  version: number;
  originKind?: 'manual' | 'imported' | 'ai_staged';
  isDraft: boolean;
  lifecycleStatus: 'active' | 'trashed';
  toSnapshot(): QuestionSnapshotDto;
}

export interface QuestionSnapshotDto {
  readonly questionId: string;
  readonly statement: string;
  readonly options: ReadonlyArray<{ id: string; text: string }>;
  readonly correctOptionId?: string;
  readonly correctOptionIds?: ReadonlyArray<string>;
  readonly trueFalseValue?: boolean;
  readonly explanation?: string;
  readonly difficulty: 'easy' | 'medium' | 'hard';
  readonly version: number;
}

export interface QuestionFilterInput {
  disciplineId?: string;
  subjectId?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  includeDrafts?: boolean;
}

export interface SimulationCreationInput {
  id: string;
  title: string;
  mode: 'manual' | 'criteria' | 'recovery';
  questionIds?: string[];
  criteria?: {
    nodeRefIds: string[];
    count: number;
    difficulties?: Array<'easy' | 'medium' | 'hard'>;
  };
  timeLimitSeconds: number;
}

export interface SimulationDto {
  id: string;
  title: string;
  mode: 'manual' | 'criteria' | 'recovery';
  questionIds: string[];
  timeLimitSeconds: number;
}

export interface AttemptDto {
  id: string;
  simulationId: string;
  status: 'in_progress' | 'paused' | 'finished';
  snapshots: QuestionSnapshotDto[];
  responses: Map<string, QuestionResponseDto>;
  revisions: AnswerRevisionDto[];
  totalQuestions: number;
  correctCount: number;
  scorePercentage: number;
  elapsedSeconds: number;
  startedAt: string;
  finishedAt?: string;
}

export interface QuestionResponseDto {
  questionId: string;
  answer: SubmittedAnswerInput;
  isCorrect: boolean;
  elapsedSeconds: number;
  answeredAt: string;
}

export interface AnswerRevisionDto {
  id: string;
  questionId: string;
  previousIsCorrect: boolean;
  amendedIsCorrect: boolean;
  reason: string;
  amendedAt: string;
}

export interface SubmittedAnswerInput {
  kind: 'single_choice' | 'multiple_choice' | 'true_false' | 'open_ended';
  selectedOptionId?: string;
  selectedOptionIds?: string[];
  booleanValue?: boolean;
  textAnswer?: string;
}

export interface WeakPointWeightsInput {
  accuracyWeight: number;
  errorVolumeWeight: number;
  recencyWeight: number;
  difficultyWeight: number;
  timePressureWeight: number;
}

export interface WeakPointRecordDto {
  nodeRefId: string;
  nodeKind: 'discipline' | 'subject' | 'subtopic';
  severityScore: number;
  severityLevel: 'normal' | 'attention' | 'moderate' | 'critical';
  dominantFactor: string;
  sampleSize: number;
  errorRate: number;
  updatedAt: string;
}

export interface RecoveryTrackerDto {
  nodeRefId: string;
  consecutiveCorrect: number;
  accumulatedPoints: number;
  status: 'active' | 'in_recovery' | 'recovered';
}

export interface StudyMaterialInput {
  id: string;
  title: string;
  format: 'pdf' | 'md' | 'txt' | 'epub' | 'docx';
  rawText: string;
  fileSizeBytes: number;
  contentSha256: string;
  associatedNodeIds: string[];
}

export interface MaterialVersionInput {
  rawText: string;
  fileSizeBytes: number;
  contentSha256: string;
}

export interface StudyMaterialDto {
  id: string;
  title: string;
  format: 'pdf' | 'md' | 'txt' | 'epub' | 'docx';
  rawText: string;
  version: number;
  fileSizeBytes: number;
  contentSha256: string;
  indexingStatus: 'pending' | 'ready' | 'outdated';
  lifecycleStatus: 'active' | 'trashed';
}

export interface RagCitationDto {
  materialId: string;
  title: string;
  headingPath: string;
  pageNumber: number;
  chunkExcerpt: string;
  rrfScore: number;
}

export interface SkillInput {
  slug: string;
  name: string;
  description: string;
  systemPrompt: string;
  allowedTools: string[];
  isBuiltin: boolean;
}

export interface SkillDto {
  slug: string;
  name: string;
  description: string;
  systemPrompt: string;
  allowedTools: string[];
  isBuiltin: boolean;
  isEnabled: boolean;
}

export interface DuplicateCheckResultDto {
  status: 'new' | 'exact_duplicate' | 'near_duplicate';
  similarity: number;
  matchedQuestionId?: string;
}

export interface BackupArchiveDto {
  backupId: string;
  sha256: string;
  schemaVersion: number;
  createdAt: string;
  entityCount: number;
  payloadJson: string;
}

export interface SyncItemEvaluationInput {
  entityType: string;
  entityId: string;
  localRevision: number;
  localBaseRevision: number;
  localHash: string;
  remoteRevision: number;
  remoteBaseRevision: number;
  remoteHash: string;
}

export interface ReconcileOutcomeDto {
  outcome: 'no_op' | 'apply_remote' | 'keep_local' | 'conflict_detected';
  reason?: string;
}

export interface DeviceSettingsInput {
  theme: 'light' | 'dark' | 'high_contrast';
  fontScalePercent: number;
  density: 'compact' | 'comfortable';
}
