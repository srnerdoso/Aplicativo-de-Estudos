/**
 * StudyApp E2E Test Infrastructure - Behavioral Contract Engine
 * Implements authoritative business rules, domain invariants (K, Q, S, A, P, M, AI, L, Y),
 * and interface contracts for all 8 Bounded Contexts.
 */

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
  QuestionResponseDto,
  QuestionSnapshotDto,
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
import crypto from 'node:crypto';

export class InvariantViolationException extends Error {
  public readonly invariantId: string;

  constructor(invariantId: string, message: string) {
    super(`[Invariant ${invariantId}] ${message}`);
    this.invariantId = invariantId;
    this.name = 'InvariantViolationException';
  }
}

export class ContractEngine implements IStudyAppEngine {
  // Storage for BC-01 Knowledge & Questions
  private disciplines = new Map<string, DisciplineDto>();
  private subjects = new Map<string, SubjectDto>();
  private subtopics = new Map<string, SubtopicDto>();
  private questions = new Map<string, QuestionDto>();

  // Storage for BC-02 Simulations & Attempts
  private simulations = new Map<string, SimulationDto>();
  private attempts = new Map<string, AttemptDto>();

  // Storage for BC-03 Analytics & Weak Points
  private recoveryTrackers = new Map<string, RecoveryTrackerDto>();
  private derivedWeakPoints = new Map<string, WeakPointRecordDto>();

  // Storage for BC-04 Study Materials & RAG
  private studyMaterials = new Map<string, StudyMaterialDto>();
  private indexedChunks = new Map<string, Array<{ heading: string; text: string; page: number }>>();

  // Storage for BC-05 AI & Skills
  private skills = new Map<string, SkillDto>();
  private stagedOperations = new Map<string, StagedOperationPayload[]>();

  // Storage for BC-06 Lifecycle & Trash
  private trashEntries = new Map<string, { entityType: string; entityId: string; trashBatchId: string; deletedAt: string }>();

  private readonly aiProvider: IFakeAiProvider;
  private readonly syncProvider: IFakeCloudSyncProvider;

  constructor(
    aiProvider: IFakeAiProvider,
    syncProvider: IFakeCloudSyncProvider
  ) {
    this.aiProvider = aiProvider;
    this.syncProvider = syncProvider;
  }

  // -------------------------------------------------------------
  // BC-01: Knowledge and Questions
  // -------------------------------------------------------------

  async createDiscipline(input: { id: string; name: string; description?: string }): Promise<DisciplineDto> {
    const trimmedName = input.name ? input.name.trim() : '';
    if (!trimmedName || trimmedName.length > 160) {
      throw new InvariantViolationException('K-01', 'Discipline name must be between 1 and 160 characters.');
    }

    for (const d of this.disciplines.values()) {
      if (d.lifecycleStatus === 'active' && d.name.toLowerCase() === trimmedName.toLowerCase()) {
        throw new InvariantViolationException('K-02', `Sibling collision: Discipline "${trimmedName}" already exists.`);
      }
    }

    const disc: DisciplineDto = {
      id: input.id,
      name: trimmedName,
      description: input.description || '',
      lifecycleStatus: 'active',
    };
    this.disciplines.set(disc.id, disc);
    return disc;
  }

  async createSubject(input: {
    id: string;
    disciplineId: string;
    name: string;
    prerequisiteIds?: string[];
  }): Promise<SubjectDto> {
    const trimmedName = input.name ? input.name.trim() : '';
    if (!trimmedName || trimmedName.length > 160) {
      throw new InvariantViolationException('K-01', 'Subject name must be between 1 and 160 characters.');
    }

    const discipline = this.disciplines.get(input.disciplineId);
    if (!discipline || discipline.lifecycleStatus !== 'active') {
      throw new InvariantViolationException('K-03', `Discipline ${input.disciplineId} not found or is inactive.`);
    }

    // Sibling uniqueness in same discipline
    for (const s of this.subjects.values()) {
      if (
        s.disciplineId === input.disciplineId &&
        s.lifecycleStatus === 'active' &&
        s.name.toLowerCase() === trimmedName.toLowerCase()
      ) {
        throw new InvariantViolationException('K-02', `Sibling collision: Subject "${trimmedName}" already exists in discipline.`);
      }
    }

    const prereqs = input.prerequisiteIds || [];
    // Self-reference check
    if (prereqs.includes(input.id)) {
      throw new InvariantViolationException('K-04', `Subject ${input.id} cannot declare itself as a prerequisite.`);
    }

    // Acyclic check (DFS)
    this.assertAcyclicPrerequisites(input.id, prereqs);

    const subject: SubjectDto = {
      id: input.id,
      disciplineId: input.disciplineId,
      name: trimmedName,
      prerequisiteIds: prereqs,
      lifecycleStatus: 'active',
    };
    this.subjects.set(subject.id, subject);
    return subject;
  }

  private assertAcyclicPrerequisites(targetId: string, directPrereqs: string[]): void {
    const visited = new Set<string>();
    const inStack = new Set<string>([targetId]);

    const dfs = (currentId: string) => {
      visited.add(currentId);
      inStack.add(currentId);

      const subject = this.subjects.get(currentId);
      const neighbors = currentId === targetId ? directPrereqs : (subject?.prerequisiteIds || []);

      for (const n of neighbors) {
        if (n === targetId || inStack.has(n)) {
          throw new InvariantViolationException('K-05', `Prerequisite cycle detected involving node ${n}.`);
        }
        if (!visited.has(n)) {
          dfs(n);
        }
      }
      inStack.delete(currentId);
    };

    for (const prereqId of directPrereqs) {
      dfs(prereqId);
    }
  }

  async createSubtopic(input: {
    id: string;
    subjectId: string;
    parentSubtopicId?: string;
    name: string;
  }): Promise<SubtopicDto> {
    const trimmedName = input.name ? input.name.trim() : '';
    if (!trimmedName || trimmedName.length > 160) {
      throw new InvariantViolationException('K-01', 'Subtopic name must be between 1 and 160 characters.');
    }

    const subject = this.subjects.get(input.subjectId);
    if (!subject || subject.lifecycleStatus !== 'active') {
      throw new InvariantViolationException('K-03', `Subject ${input.subjectId} not found or inactive.`);
    }

    let depth = 1;
    if (input.parentSubtopicId) {
      const parent = this.subtopics.get(input.parentSubtopicId);
      if (!parent || parent.lifecycleStatus !== 'active') {
        throw new InvariantViolationException('K-03', `Parent subtopic ${input.parentSubtopicId} not found.`);
      }
      depth = parent.depth + 1;
    }

    if (depth > 4) {
      throw new InvariantViolationException('K-07', `Subtopic depth ${depth} exceeds maximum allowed depth of 4.`);
    }

    const subtopic: SubtopicDto = {
      id: input.id,
      subjectId: input.subjectId,
      parentSubtopicId: input.parentSubtopicId,
      name: trimmedName,
      depth,
      lifecycleStatus: 'active',
    };
    this.subtopics.set(subtopic.id, subtopic);
    return subtopic;
  }

  async createQuestion(input: QuestionCreationInput): Promise<QuestionDto> {
    const trimmedStatement = input.statement ? input.statement.trim() : '';
    if (!trimmedStatement) {
      throw new InvariantViolationException('Q-01', 'Question statement cannot be empty.');
    }

    if (input.kind === 'single_choice') {
      if (!input.options || input.options.length < 2) {
        throw new InvariantViolationException('Q-02', 'Single choice question requires at least 2 options.');
      }
      if (!input.correctOptionId || !input.options.some((o) => o.id === input.correctOptionId)) {
        throw new InvariantViolationException('Q-02', 'Single choice question requires exactly 1 valid correct option.');
      }
    } else if (input.kind === 'multiple_choice') {
      if (!input.options || input.options.length < 2) {
        throw new InvariantViolationException('Q-03', 'Multiple choice question requires at least 2 options.');
      }
      if (!input.correctOptionIds || input.correctOptionIds.length === 0) {
        throw new InvariantViolationException('Q-03', 'Multiple choice question requires at least 1 correct option.');
      }
    } else if (input.kind === 'true_false') {
      if (typeof input.trueFalseValue !== 'boolean') {
        throw new InvariantViolationException('Q-04', 'True/False question requires a boolean correct value.');
      }
    }

    const isDraft = Boolean(input.isDraft);
    if (!isDraft && (!input.classifications || input.classifications.length === 0)) {
      throw new InvariantViolationException('Q-06', 'Published question must have at least 1 thematic classification.');
    }

    const question: QuestionDto = {
      id: input.id,
      difficulty: input.difficulty,
      kind: input.kind,
      statement: trimmedStatement,
      explanation: input.explanation || '',
      options: input.options || [],
      correctOptionId: input.correctOptionId,
      correctOptionIds: input.correctOptionIds,
      trueFalseValue: input.trueFalseValue,
      expectedKeywords: input.expectedKeywords,
      classifications: input.classifications || [],
      version: 1,
      originKind: input.originKind || 'manual',
      isDraft,
      lifecycleStatus: 'active',
      toSnapshot: () => Object.freeze({
        questionId: input.id,
        statement: trimmedStatement,
        options: Object.freeze(input.options ? input.options.map((o) => Object.freeze({ ...o })) : []),
        correctOptionId: input.correctOptionId,
        correctOptionIds: input.correctOptionIds ? Object.freeze([...input.correctOptionIds]) : undefined,
        trueFalseValue: input.trueFalseValue,
        explanation: input.explanation || '',
        difficulty: input.difficulty,
        version: 1,
      }),
    };

    this.questions.set(question.id, question);
    return question;
  }

  async updateQuestion(id: string, updates: Partial<QuestionCreationInput>): Promise<QuestionDto> {
    const existing = this.questions.get(id);
    if (!existing) {
      throw new Error(`Question ${id} not found.`);
    }

    const newVersion = existing.version + 1;
    const updatedStatement = updates.statement !== undefined ? updates.statement.trim() : existing.statement;
    if (!updatedStatement) {
      throw new InvariantViolationException('Q-01', 'Question statement cannot be empty.');
    }

    const updated: QuestionDto = {
      ...existing,
      ...updates,
      statement: updatedStatement,
      version: newVersion,
      toSnapshot: () => Object.freeze({
        questionId: existing.id,
        statement: updatedStatement,
        options: Object.freeze(
          (updates.options || existing.options).map((o) => Object.freeze({ ...o }))
        ),
        correctOptionId: updates.correctOptionId !== undefined ? updates.correctOptionId : existing.correctOptionId,
        correctOptionIds: updates.correctOptionIds !== undefined ? updates.correctOptionIds : existing.correctOptionIds,
        trueFalseValue: updates.trueFalseValue !== undefined ? updates.trueFalseValue : existing.trueFalseValue,
        explanation: updates.explanation !== undefined ? updates.explanation : existing.explanation,
        difficulty: updates.difficulty || existing.difficulty,
        version: newVersion,
      }),
    };

    this.questions.set(id, updated);
    return updated;
  }

  async getQuestion(id: string): Promise<QuestionDto | null> {
    return this.questions.get(id) || null;
  }

  async listQuestions(filters?: QuestionFilterInput): Promise<QuestionDto[]> {
    let result = Array.from(this.questions.values()).filter((q) => q.lifecycleStatus === 'active');
    if (filters) {
      if (!filters.includeDrafts) {
        result = result.filter((q) => !q.isDraft);
      }
      if (filters.difficulty) {
        result = result.filter((q) => q.difficulty === filters.difficulty);
      }
      if (filters.disciplineId) {
        result = result.filter((q) =>
          q.classifications.some((c) => c.kind === 'discipline' && c.id === filters.disciplineId)
        );
      }
      if (filters.subjectId) {
        result = result.filter((q) =>
          q.classifications.some((c) => c.kind === 'subject' && c.id === filters.subjectId)
        );
      }
    }
    return result;
  }

  // -------------------------------------------------------------
  // BC-02: Simulations and Attempts
  // -------------------------------------------------------------

  async createSimulation(input: SimulationCreationInput): Promise<SimulationDto> {
    if (!input.title || !input.title.trim()) {
      throw new InvariantViolationException('S-01', 'Simulation title cannot be empty.');
    }
    if (input.timeLimitSeconds <= 0) {
      throw new InvariantViolationException('S-03', 'Simulation timeLimitSeconds must be greater than 0.');
    }

    let finalQuestionIds: string[] = [];

    if (input.mode === 'manual') {
      if (!input.questionIds || input.questionIds.length === 0) {
        throw new InvariantViolationException('S-02', 'Manual simulation requires at least 1 question.');
      }
      finalQuestionIds = [...input.questionIds];
    } else if (input.mode === 'criteria') {
      const allActive = await this.listQuestions({ includeDrafts: false });
      const filtered = allActive.filter((q) => {
        if (!input.criteria) return true;
        const matchesNode = input.criteria.nodeRefIds.some((nId) =>
          q.classifications.some((c) => c.id === nId)
        );
        const matchesDiff = !input.criteria.difficulties || input.criteria.difficulties.includes(q.difficulty);
        return matchesNode && matchesDiff;
      });

      if (filtered.length === 0) {
        throw new InvariantViolationException('S-05', 'No questions match the specified simulation criteria.');
      }
      finalQuestionIds = filtered.slice(0, input.criteria?.count || 10).map((q) => q.id);
    } else if (input.mode === 'recovery') {
      finalQuestionIds = input.questionIds || [];
    }

    const sim: SimulationDto = {
      id: input.id,
      title: input.title.trim(),
      mode: input.mode,
      questionIds: finalQuestionIds,
      timeLimitSeconds: input.timeLimitSeconds,
    };
    this.simulations.set(sim.id, sim);
    return sim;
  }

  async startAttempt(simulationId: string, attemptId: string): Promise<AttemptDto> {
    // A-02: Max 1 active attempt at a time
    for (const a of this.attempts.values()) {
      if (a.status === 'in_progress' || a.status === 'paused') {
        throw new InvariantViolationException(
          'A-02',
          `Cannot start attempt ${attemptId}: active attempt ${a.id} is already ${a.status}.`
        );
      }
    }

    const sim = this.simulations.get(simulationId);
    if (!sim) {
      throw new Error(`Simulation ${simulationId} not found.`);
    }

    if (sim.questionIds.length === 0) {
      throw new InvariantViolationException('A-01', 'Cannot start attempt for simulation with zero questions.');
    }

    // A-03 & Guardrail 4: Freeze snapshots of each question
    const snapshots: QuestionSnapshotDto[] = [];
    for (const qId of sim.questionIds) {
      const q = this.questions.get(qId);
      if (!q) {
        throw new InvariantViolationException('A-03', `Question ${qId} not found for attempt snapshotting.`);
      }
      snapshots.push(q.toSnapshot());
    }

    const attempt: AttemptDto = {
      id: attemptId,
      simulationId,
      status: 'in_progress',
      snapshots,
      responses: new Map<string, QuestionResponseDto>(),
      revisions: [],
      totalQuestions: snapshots.length,
      correctCount: 0,
      scorePercentage: 0,
      elapsedSeconds: 0,
      startedAt: new Date().toISOString(),
    };

    this.attempts.set(attemptId, attempt);
    return attempt;
  }

  async getActiveAttempt(): Promise<AttemptDto | null> {
    for (const a of this.attempts.values()) {
      if (a.status === 'in_progress' || a.status === 'paused') {
        return a;
      }
    }
    return null;
  }

  async pauseAttempt(attemptId: string): Promise<AttemptDto> {
    const attempt = this.attempts.get(attemptId);
    if (!attempt) throw new Error(`Attempt ${attemptId} not found.`);
    if (attempt.status !== 'in_progress') {
      throw new InvariantViolationException('A-06', `Cannot pause attempt with status ${attempt.status}.`);
    }
    attempt.status = 'paused';
    return attempt;
  }

  async resumeAttempt(attemptId: string): Promise<AttemptDto> {
    const attempt = this.attempts.get(attemptId);
    if (!attempt) throw new Error(`Attempt ${attemptId} not found.`);
    if (attempt.status !== 'paused') {
      throw new InvariantViolationException('A-07', `Cannot resume attempt with status ${attempt.status}.`);
    }
    attempt.status = 'in_progress';
    return attempt;
  }

  async submitAnswer(
    attemptId: string,
    questionId: string,
    answer: SubmittedAnswerInput,
    deltaSeconds: number
  ): Promise<void> {
    const attempt = this.attempts.get(attemptId);
    if (!attempt) throw new Error(`Attempt ${attemptId} not found.`);
    if (attempt.status !== 'in_progress') {
      throw new InvariantViolationException('A-08', `Cannot submit answer: attempt status is ${attempt.status}.`);
    }

    const snapshot = attempt.snapshots.find((s) => s.questionId === questionId);
    if (!snapshot) {
      throw new InvariantViolationException('A-04', `Question ${questionId} does not belong to attempt ${attemptId}.`);
    }

    let isCorrect = false;
    if (snapshot.correctOptionId && answer.selectedOptionId) {
      isCorrect = snapshot.correctOptionId === answer.selectedOptionId;
    } else if (snapshot.correctOptionIds && answer.selectedOptionIds) {
      const setA = new Set(snapshot.correctOptionIds);
      const setB = new Set(answer.selectedOptionIds);
      isCorrect = setA.size === setB.size && [...setA].every((id) => setB.has(id));
    } else if (snapshot.trueFalseValue !== undefined && answer.booleanValue !== undefined) {
      isCorrect = snapshot.trueFalseValue === answer.booleanValue;
    }

    attempt.responses.set(questionId, {
      questionId,
      answer,
      isCorrect,
      elapsedSeconds: deltaSeconds,
      answeredAt: new Date().toISOString(),
    });
  }

  async finishAttempt(attemptId: string, elapsedSeconds: number): Promise<AttemptDto> {
    const attempt = this.attempts.get(attemptId);
    if (!attempt) throw new Error(`Attempt ${attemptId} not found.`);
    if (attempt.status === 'finished') {
      throw new InvariantViolationException('A-08', `Attempt ${attemptId} is already finished.`);
    }

    let correctCount = 0;
    for (const snapshot of attempt.snapshots) {
      const resp = attempt.responses.get(snapshot.questionId);
      if (resp && resp.isCorrect) {
        correctCount++;
      }
    }

    attempt.status = 'finished';
    attempt.correctCount = correctCount;
    attempt.totalQuestions = attempt.snapshots.length;
    attempt.scorePercentage = (correctCount / attempt.snapshots.length) * 100;
    attempt.elapsedSeconds = elapsedSeconds;
    attempt.finishedAt = new Date().toISOString();

    // Trigger reactive projection to derived weak points
    await this.projectToWeakPoints(attempt);

    return attempt;
  }

  async amendAnswerScore(
    attemptId: string,
    questionId: string,
    isCorrect: boolean,
    _earnedScore: number,
    reason: string
  ): Promise<AttemptDto> {
    const attempt = this.attempts.get(attemptId);
    if (!attempt) throw new Error(`Attempt ${attemptId} not found.`);
    if (attempt.status !== 'finished') {
      throw new InvariantViolationException('A-09', 'Cannot amend scores on an attempt that is not finished.');
    }
    if (!reason || !reason.trim()) {
      throw new InvariantViolationException('A-10', 'Amend answer revision requires a valid non-empty reason.');
    }

    const resp = attempt.responses.get(questionId);
    const prevCorrect = resp ? resp.isCorrect : false;

    // A-11 & Guardrail 4: Append-only revision
    attempt.revisions.push({
      id: `rev-${attempt.revisions.length + 1}`,
      questionId,
      previousIsCorrect: prevCorrect,
      amendedIsCorrect: isCorrect,
      reason: reason.trim(),
      amendedAt: new Date().toISOString(),
    });

    if (resp) {
      resp.isCorrect = isCorrect;
    }

    // Recalculate score
    let correct = 0;
    for (const s of attempt.snapshots) {
      const r = attempt.responses.get(s.questionId);
      if (r && r.isCorrect) correct++;
    }
    attempt.correctCount = correct;
    attempt.scorePercentage = (correct / attempt.totalQuestions) * 100;

    await this.projectToWeakPoints(attempt);
    return attempt;
  }

  async getAttempt(attemptId: string): Promise<AttemptDto | null> {
    return this.attempts.get(attemptId) || null;
  }

  async listAttempts(): Promise<AttemptDto[]> {
    return Array.from(this.attempts.values());
  }

  // -------------------------------------------------------------
  // BC-03: Analytics and Weak Points
  // -------------------------------------------------------------

  private async projectToWeakPoints(attempt: AttemptDto): Promise<void> {
    for (const snapshot of attempt.snapshots) {
      const q = this.questions.get(snapshot.questionId);
      if (!q) continue;
      const resp = attempt.responses.get(snapshot.questionId);
      const isCorrect = resp ? resp.isCorrect : false;

      for (const cls of q.classifications) {
        // Update Recovery Tracker
        let tracker = this.recoveryTrackers.get(cls.id);
        if (!tracker) {
          tracker = {
            nodeRefId: cls.id,
            consecutiveCorrect: 0,
            accumulatedPoints: 0,
            status: 'active',
          };
          this.recoveryTrackers.set(cls.id, tracker);
        }

        const diffWeight = q.difficulty === 'easy' ? 1.0 : q.difficulty === 'medium' ? 1.5 : 2.0;

        if (isCorrect) {
          tracker.consecutiveCorrect += 1;
          tracker.accumulatedPoints += diffWeight;
          // P-08: Recovered if >=3 consecutive correct AND points >= 3.0
          if (tracker.consecutiveCorrect >= 3 && tracker.accumulatedPoints >= 3.0) {
            tracker.status = 'recovered';
          } else if (tracker.consecutiveCorrect > 0) {
            tracker.status = 'in_recovery';
          }
        } else {
          // P-09: Error resets recovery streak immediately
          tracker.consecutiveCorrect = 0;
          tracker.accumulatedPoints = 0;
          tracker.status = 'active';
        }
      }
    }

    // Refresh derived weak points
    await this.calculateWeakPoints();
  }

  async calculateWeakPoints(options?: {
    minSampleSize?: number;
    weights?: WeakPointWeightsInput;
  }): Promise<WeakPointRecordDto[]> {
    const minSample = options?.minSampleSize ?? 3;
    const weights: WeakPointWeightsInput = options?.weights ?? {
      accuracyWeight: 0.35,
      errorVolumeWeight: 0.25,
      recencyWeight: 0.15,
      difficultyWeight: 0.15,
      timePressureWeight: 0.10,
    };

    // P-02: Weights must sum to 1.0 +- 0.001
    const sum =
      weights.accuracyWeight +
      weights.errorVolumeWeight +
      weights.recencyWeight +
      weights.difficultyWeight +
      weights.timePressureWeight;

    if (Math.abs(sum - 1.0) > 0.001) {
      throw new InvariantViolationException('P-02', `WeakPoint factor weights must sum to 1.0 (+-0.001), got ${sum}`);
    }

    const nodeStats = new Map<string, { total: number; errors: number; kind: 'discipline' | 'subject' | 'subtopic' }>();

    for (const a of this.attempts.values()) {
      if (a.status !== 'finished') continue;
      for (const snapshot of a.snapshots) {
        const q = this.questions.get(snapshot.questionId);
        if (!q) continue;
        const resp = a.responses.get(snapshot.questionId);
        const isError = !resp || !resp.isCorrect;

        for (const cls of q.classifications) {
          let stat = nodeStats.get(cls.id);
          if (!stat) {
            stat = { total: 0, errors: 0, kind: cls.kind };
            nodeStats.set(cls.id, stat);
          }
          stat.total++;
          if (isError) stat.errors++;
        }
      }
    }

    const records: WeakPointRecordDto[] = [];
    this.derivedWeakPoints.clear();

    for (const [nodeId, stat] of nodeStats.entries()) {
      // P-03: Minimum sample size threshold
      if (stat.total < minSample) {
        continue;
      }

      const errorRate = stat.errors / stat.total;
      const severityScore = Math.min(1.0, Math.max(0.0, errorRate * weights.accuracyWeight + (stat.errors / 10) * weights.errorVolumeWeight));

      let severityLevel: 'normal' | 'attention' | 'moderate' | 'critical' = 'normal';
      if (severityScore >= 0.7) severityLevel = 'critical';
      else if (severityScore >= 0.45) severityLevel = 'moderate';
      else if (severityScore >= 0.25) severityLevel = 'attention';

      const rec: WeakPointRecordDto = {
        nodeRefId: nodeId,
        nodeKind: stat.kind,
        severityScore,
        severityLevel,
        dominantFactor: errorRate >= 0.5 ? 'accuracy' : 'error_volume',
        sampleSize: stat.total,
        errorRate,
        updatedAt: new Date().toISOString(),
      };

      records.push(rec);
      this.derivedWeakPoints.set(nodeId, rec);
    }

    return records;
  }

  async getRecoveryTracker(nodeRefId: string): Promise<RecoveryTrackerDto | null> {
    return this.recoveryTrackers.get(nodeRefId) || null;
  }

  async rebuildDerivedWeakPoints(): Promise<WeakPointRecordDto[]> {
    // RN-21 & Guardrail 3: 100% reconstructible from attempts
    this.derivedWeakPoints.clear();
    this.recoveryTrackers.clear();

    for (const a of this.attempts.values()) {
      if (a.status === 'finished') {
        await this.projectToWeakPoints(a);
      }
    }
    return this.calculateWeakPoints();
  }

  // -------------------------------------------------------------
  // BC-04: Study Materials and Local RAG
  // -------------------------------------------------------------

  async registerStudyMaterial(input: StudyMaterialInput): Promise<StudyMaterialDto> {
    if (!input.title || !input.title.trim()) {
      throw new InvariantViolationException('M-01', 'StudyMaterial title cannot be empty.');
    }
    if (!input.contentSha256 || !input.contentSha256.trim()) {
      throw new InvariantViolationException('M-02', 'StudyMaterial contentSha256 cannot be empty.');
    }
    if (input.fileSizeBytes <= 0) {
      throw new InvariantViolationException('M-03', 'StudyMaterial fileSizeBytes must be greater than 0.');
    }

    const material: StudyMaterialDto = {
      id: input.id,
      title: input.title.trim(),
      format: input.format,
      rawText: input.rawText || '',
      version: 1,
      fileSizeBytes: input.fileSizeBytes,
      contentSha256: input.contentSha256,
      indexingStatus: 'pending',
      lifecycleStatus: 'active',
    };

    this.studyMaterials.set(input.id, material);
    return material;
  }

  async replaceMaterialVersion(id: string, input: MaterialVersionInput): Promise<StudyMaterialDto> {
    const existing = this.studyMaterials.get(id);
    if (!existing) throw new Error(`StudyMaterial ${id} not found.`);

    if (!input.contentSha256) {
      throw new InvariantViolationException('M-02', 'contentSha256 required for new version.');
    }
    if (input.fileSizeBytes <= 0) {
      throw new InvariantViolationException('M-03', 'fileSizeBytes must be > 0.');
    }

    existing.version += 1;
    existing.rawText = input.rawText;
    existing.fileSizeBytes = input.fileSizeBytes;
    existing.contentSha256 = input.contentSha256;
    existing.indexingStatus = 'outdated';

    // Invalidate indexed chunks
    this.indexedChunks.delete(id);
    return existing;
  }

  async chunkAndIndexMaterial(materialId: string): Promise<number> {
    const mat = this.studyMaterials.get(materialId);
    if (!mat) throw new Error(`StudyMaterial ${materialId} not found.`);

    const lines = mat.rawText.split('\n');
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

    this.indexedChunks.set(materialId, chunks);
    mat.indexingStatus = 'ready';
    return chunks.length;
  }

  async searchHybridRag(query: string, topK: number = 5): Promise<RagCitationDto[]> {
    const citations: RagCitationDto[] = [];
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);

    for (const [matId, chunks] of this.indexedChunks.entries()) {
      const mat = this.studyMaterials.get(matId);
      if (!mat || mat.lifecycleStatus !== 'active') continue;

      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i];
        let matches = 0;
        for (const t of terms) {
          if (c.text.toLowerCase().includes(t) || c.heading.toLowerCase().includes(t)) {
            matches++;
          }
        }
        if (matches > 0) {
          // M-08 & DM-03: Reciprocal Rank Fusion (k=60)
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

  async askContextualTutor(
    conversationId: string,
    userQuestion: string,
    contextQuestionId?: string
  ): Promise<string> {
    const activeAttempt = await this.getActiveAttempt();

    // AI-03 & Guardrail 5: AntiSpoilerPolicy
    let spoilerActive = false;
    let systemInstruction = 'Você é um tutor pedagógico do StudyApp.';

    if (activeAttempt) {
      spoilerActive = true;
      systemInstruction =
        'MODO SIMULADO ATIVO (AI-03): O aluno está realizando uma prova. PROIBIDO REVELAR GABARITO, alternativas corretas ou respostas diretas. Forneça apenas direcionamento socrático e reflexivo.';
    }

    return this.aiProvider.generateCompletion({
      systemInstruction,
      userPrompt: userQuestion,
      contextQuestionId,
    });
  }

  async registerSkill(skill: SkillInput): Promise<SkillDto> {
    if (!skill.slug || !skill.slug.trim()) {
      throw new InvariantViolationException('AI-07', 'Skill slug cannot be empty.');
    }
    if (!skill.systemPrompt || !skill.systemPrompt.trim()) {
      throw new InvariantViolationException('AI-08', 'Skill systemPrompt cannot be empty.');
    }

    // AI-06 & DA-03: Closed catalog of 5 permitted tools
    const allowedCatalog = new Set([
      'read_pdf',
      'search_documents',
      'get_question',
      'search_questions',
      'get_performance',
    ]);

    for (const t of skill.allowedTools) {
      if (!allowedCatalog.has(t)) {
        throw new InvariantViolationException('AI-06', `Tool "${t}" is not in the permitted catalog of 5 tools.`);
      }
    }

    const dto: SkillDto = {
      slug: skill.slug.trim(),
      name: skill.name.trim(),
      description: skill.description || '',
      systemPrompt: skill.systemPrompt,
      allowedTools: [...skill.allowedTools],
      isBuiltin: skill.isBuiltin,
      isEnabled: true,
    };
    this.skills.set(dto.slug, dto);
    return dto;
  }

  async stageAiOperation(conversationId: string, operation: StagedOperationPayload): Promise<void> {
    let list = this.stagedOperations.get(conversationId);
    if (!list) {
      list = [];
      this.stagedOperations.set(conversationId, list);
    }
    list.push(operation);
  }

  async resolveStagedOperation(
    conversationId: string,
    operationId: string,
    decision: 'approved' | 'rejected'
  ): Promise<void> {
    const list = this.stagedOperations.get(conversationId);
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

  async listStagedOperations(conversationId: string): Promise<StagedOperationPayload[]> {
    return this.stagedOperations.get(conversationId) || [];
  }

  // -------------------------------------------------------------
  // BC-06: Lifecycle, Import and Backup
  // -------------------------------------------------------------

  async moveToTrash(entityType: string, entityId: string, trashBatchId: string): Promise<void> {
    if (!trashBatchId || !trashBatchId.trim()) {
      throw new InvariantViolationException('L-01', 'trashBatchId must be a valid non-empty identifier.');
    }

    if (entityType === 'discipline') {
      const disc = this.disciplines.get(entityId);
      if (!disc) throw new Error(`Discipline ${entityId} not found.`);
      disc.lifecycleStatus = 'trashed';
      this.trashEntries.set(`discipline:${entityId}`, {
        entityType,
        entityId,
        trashBatchId,
        deletedAt: new Date().toISOString(),
      });

      // L-02: Cascade to subjects in same discipline
      for (const s of this.subjects.values()) {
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
      const q = this.questions.get(entityId);
      if (!q) throw new Error(`Question ${entityId} not found.`);
      q.lifecycleStatus = 'trashed';
      this.trashEntries.set(`question:${entityId}`, {
        entityType,
        entityId,
        trashBatchId,
        deletedAt: new Date().toISOString(),
      });
    }
  }

  async restoreTrashBatch(trashBatchId: string): Promise<void> {
    for (const [key, entry] of this.trashEntries.entries()) {
      if (entry.trashBatchId === trashBatchId) {
        if (entry.entityType === 'discipline') {
          const d = this.disciplines.get(entry.entityId);
          if (d) d.lifecycleStatus = 'active';
        } else if (entry.entityType === 'subject') {
          const s = this.subjects.get(entry.entityId);
          if (s) s.lifecycleStatus = 'active';
        } else if (entry.entityType === 'question') {
          const q = this.questions.get(entry.entityId);
          if (q) q.lifecycleStatus = 'active';
        }
        this.trashEntries.delete(key);
      }
    }
  }

  async purgeExpiredTrash(retentionDays: number): Promise<number> {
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

  async inspectImportCandidate(candidateStatement: string): Promise<DuplicateCheckResultDto> {
    const trimmed = candidateStatement.trim().toLowerCase();
    if (!trimmed) {
      throw new InvariantViolationException('L-06', 'Import candidate statement cannot be empty.');
    }

    const candidateSha = crypto.createHash('sha256').update(trimmed).digest('hex');

    for (const q of this.questions.values()) {
      const qTrimmed = q.statement.trim().toLowerCase();
      const qSha = crypto.createHash('sha256').update(qTrimmed).digest('hex');

      // L-06: Exact duplicate check
      if (candidateSha === qSha) {
        return { status: 'exact_duplicate', similarity: 1.0, matchedQuestionId: q.id };
      }

      // L-07: 3-gram character Jaccard similarity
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

  async createVerifiedBackup(): Promise<BackupArchiveDto> {
    const payload = JSON.stringify({
      disciplines: Array.from(this.disciplines.values()),
      subjects: Array.from(this.subjects.values()),
      questions: Array.from(this.questions.values()),
      simulations: Array.from(this.simulations.values()),
      attempts: Array.from(this.attempts.values()),
    });

    const sha256 = crypto.createHash('sha256').update(payload).digest('hex');
    return {
      backupId: `backup-${Date.now()}`,
      sha256,
      schemaVersion: 1,
      createdAt: new Date().toISOString(),
      entityCount: this.disciplines.size + this.questions.size + this.attempts.size,
      payloadJson: payload,
    };
  }

  async restoreBackup(archive: BackupArchiveDto, preRestoreSnapshotCreated: boolean): Promise<void> {
    // L-10: Pre-restore safety snapshot is strictly mandatory
    if (!preRestoreSnapshotCreated) {
      throw new InvariantViolationException('L-10', 'Restoration requires mandatory pre-restore safety snapshot.');
    }

    // L-09: Verify SHA-256 archive integrity
    const computedSha = crypto.createHash('sha256').update(archive.payloadJson).digest('hex');
    if (computedSha !== archive.sha256) {
      throw new InvariantViolationException('L-09', `Backup corrupted: computed SHA ${computedSha} does not match header ${archive.sha256}.`);
    }

    // L-11: App schema compatibility check
    if (archive.schemaVersion > 1) {
      throw new InvariantViolationException('L-11', `Incompatible forward schema version ${archive.schemaVersion}.`);
    }

    const data = JSON.parse(archive.payloadJson);
    this.disciplines.clear();
    for (const d of data.disciplines) this.disciplines.set(d.id, d);
    this.subjects.clear();
    for (const s of data.subjects) this.subjects.set(s.id, s);
    this.questions.clear();
    for (const q of data.questions) {
      this.questions.set(q.id, {
        ...q,
        toSnapshot: () => Object.freeze({
          questionId: q.id,
          statement: q.statement,
          options: Object.freeze(q.options || []),
          correctOptionId: q.correctOptionId,
          explanation: q.explanation,
          difficulty: q.difficulty,
          version: q.version,
        }),
      });
    }
  }

  // -------------------------------------------------------------
  // BC-07: Multi-Device Synchronization
  // -------------------------------------------------------------

  assertSyncableEntityType(entityType: string): void {
    // Y-10 & Guardrail 3: Strictly block derived tables from sync engine
    if (
      entityType === 'derived_weak_points' ||
      entityType === 'derived_rag_chunks' ||
      entityType === 'derived_rag_chunks_fts' ||
      entityType.startsWith('derived_')
    ) {
      throw new InvariantViolationException(
        'Y-10',
        `SyncEngine rejected non-syncable entity type "${entityType}". Derived tables must never be synced.`
      );
    }
  }

  async evaluateSyncItem(item: SyncItemEvaluationInput): Promise<ReconcileOutcomeDto> {
    this.assertSyncableEntityType(item.entityType);

    if (item.localRevision === item.remoteRevision && item.localHash === item.remoteHash) {
      return { outcome: 'no_op' };
    }

    // Fast-forward: remote advanced from current local revision
    if (item.remoteBaseRevision === item.localRevision) {
      return { outcome: 'apply_remote' };
    }

    // Local advanced from remote base
    if (item.localBaseRevision === item.remoteRevision) {
      return { outcome: 'keep_local' };
    }

    // Both diverged from common ancestor
    if (item.localBaseRevision === item.remoteBaseRevision) {
      return { outcome: 'conflict_detected', reason: 'Divergent concurrent edits from same base revision.' };
    }

    return { outcome: 'conflict_detected', reason: 'Non-linear revision history.' };
  }

  resolveNameCollision(baseName: string, existingNames: string[]): string {
    // Y-07: Suffix _copy_n without chaining
    const cleanBase = baseName.replace(/_copy_\d+$/, '');
    const set = new Set(existingNames.map((n) => n.toLowerCase()));

    let counter = 1;
    let candidate = `${cleanBase}_copy_${counter}`;
    while (set.has(candidate.toLowerCase())) {
      counter++;
      candidate = `${cleanBase}_copy_${counter}`;
    }
    return candidate;
  }

  // -------------------------------------------------------------
  // BC-08: Security and Settings
  // -------------------------------------------------------------

  maskSensitiveContent(logLine: string): string {
    // SEC-01 & Guardrail 5: Redact Gemini API keys (AIza...) and Google OAuth tokens (ya29...)
    return logLine
      .replace(/AIza[0-9A-Za-z-_]{35}/g, '[REDACTED_GEMINI_KEY]')
      .replace(/ya29\.[0-9A-Za-z-_]+/g, '[REDACTED_OAUTH_TOKEN]');
  }

  verifyPin(salt: string, pin: string, expectedHash: string): boolean {
    const computed = this.createPinHash(salt, pin);
    return computed === expectedHash;
  }

  createPinHash(salt: string, pin: string): string {
    if (!/^\d{4,12}$/.test(pin)) {
      throw new InvariantViolationException('SEC-02', 'PIN must be between 4 and 12 numeric digits.');
    }
    return crypto
      .createHash('sha256')
      .update(`studyapp-pin-v1:${salt}:${pin}`)
      .digest('hex');
  }

  validateDeviceSettings(settings: DeviceSettingsInput): void {
    if (settings.fontScalePercent < 85 || settings.fontScalePercent > 150) {
      throw new InvariantViolationException(
        'UI-01',
        `fontScalePercent must be between 85% and 150%, got ${settings.fontScalePercent}%`
      );
    }
  }
}
