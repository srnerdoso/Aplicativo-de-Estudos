import { InvariantViolationException } from '../../domain/shared/DomainException';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import { QuestionSnapshot } from '../../domain/question/QuestionSnapshot';
import { buildAttemptOptionSeed } from '../../domain/question/OptionShuffler';
import { Attempt, AttemptStatus } from '../../domain/simulation/Attempt';
import {
  AttemptComparisonReport,
  AttemptComparisonService,
} from '../../domain/simulation/AttemptComparisonService';
import {
  AttemptFilter,
  IAttemptRepository,
} from '../../domain/simulation/IAttemptRepository';
import { ISimulationRepository } from '../../domain/simulation/ISimulationRepository';
import { QuestionSelectionService } from '../../domain/simulation/QuestionSelectionService';
import {
  OpenAnswerEvaluation,
  OpenAnswerEvaluationProps,
  SubmittedAnswer,
} from '../../domain/simulation/QuestionResponse';

export interface QuestionResponseDto {
  readonly questionId: string;
  readonly positionIndex: number;
  readonly snapshot: QuestionSnapshot;
  readonly submittedAnswer: SubmittedAnswer | null;
  readonly isCorrect: boolean | null;
  readonly scoreAwarded: number;
  readonly elapsedSeconds: number;
  readonly timeSpentSeconds: number;
  readonly flaggedForReview: boolean;
  readonly answeredAt: string | null;
  readonly openEvaluation?: OpenAnswerEvaluation | null;
}

export interface AnswerRevisionDto {
  readonly id: string;
  readonly questionId: string;
  readonly previousAnswer?: SubmittedAnswer | null;
  readonly newAnswer?: SubmittedAnswer | null;
  readonly previousIsCorrect: boolean;
  readonly newIsCorrect: boolean;
  readonly amendedIsCorrect: boolean;
  readonly previousScore: number;
  readonly newScore: number;
  readonly reason: string;
  readonly amendedAt: string;
}

export interface AttemptDto {
  readonly id: string;
  readonly simulationId: string;
  readonly status: AttemptStatus;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly elapsedSeconds: number;
  readonly scorePercentage: number | null;
  readonly correctCount: number;
  readonly totalQuestions: number;
  readonly snapshots: ReadonlyArray<QuestionSnapshot>;
  readonly responses: Map<string, QuestionResponseDto>;
  readonly revisions: ReadonlyArray<AnswerRevisionDto>;
  readonly lifecycleStatus: string;
}

export class AttemptApplicationService {
  private readonly hlc = new HybridLogicalClock('device-attempt');

  constructor(
    private readonly attemptRepo: IAttemptRepository,
    private readonly simulationRepo: ISimulationRepository,
    private readonly questionRepo: IQuestionRepository,
    private readonly uow: IUnitOfWork
  ) {}

  private mapAttemptToDto(attempt: Attempt): AttemptDto {
    const responsesMap = new Map<string, QuestionResponseDto>();
    for (const r of attempt.responses) {
      responsesMap.set(r.questionId, {
        questionId: r.questionId,
        positionIndex: r.positionIndex,
        snapshot: r.snapshot,
        submittedAnswer: r.submittedAnswer,
        isCorrect: r.isCorrect,
        scoreAwarded: r.scoreAwarded,
        elapsedSeconds: r.timeSpentSeconds,
        timeSpentSeconds: r.timeSpentSeconds,
        flaggedForReview: r.flaggedForReview,
        answeredAt: r.answeredAt,
        openEvaluation: r.openEvaluation,
      });
    }

    const revisionsDto: AnswerRevisionDto[] = attempt.revisions.map((rev) => ({
      id: rev.id,
      questionId: rev.questionId,
      previousAnswer: rev.previousAnswer,
      newAnswer: rev.newAnswer,
      previousIsCorrect: rev.previousIsCorrect,
      newIsCorrect: rev.newIsCorrect,
      amendedIsCorrect: rev.newIsCorrect,
      previousScore: rev.previousScore,
      newScore: rev.newScore,
      reason: rev.reason,
      amendedAt: rev.amendedAt,
    }));

    return {
      id: attempt.id,
      simulationId: attempt.simulationId,
      status: attempt.status,
      startedAt: attempt.startedAt,
      finishedAt: attempt.finishedAt,
      elapsedSeconds: attempt.elapsedSeconds,
      scorePercentage: attempt.scorePercentage,
      correctCount: attempt.correctCount,
      totalQuestions: attempt.totalQuestions,
      snapshots: attempt.snapshots,
      responses: responsesMap,
      revisions: revisionsDto,
      lifecycleStatus: attempt.lifecycle.status,
    };
  }

  public async startAttempt(
    simulationId: string,
    attemptId?: string,
    options?: { readonly allowPausedCoexistence?: boolean }
  ): Promise<AttemptDto> {
    return this.uow.execute(async (txId) => {
      // Invariant A-02: Only one attempt can be in_progress at a time.
      // When allowPausedCoexistence is enabled (Issue #24), paused attempts may coexist.
      const active = options?.allowPausedCoexistence
        ? await this.attemptRepo.findActiveInProgressAttempt(txId)
        : await this.attemptRepo.findActiveAttempt(txId);
      if (active) {
        throw new InvariantViolationException(
          'A-02',
          `Cannot start attempt: active attempt ${active.id} is already in_progress.`
        );
      }

      const sim = await this.simulationRepo.findById(simulationId, txId);
      if (!sim) {
        throw new Error(`Simulation ${simulationId} not found.`);
      }
      if (!sim.lifecycle.isActive()) {
        throw new InvariantViolationException(
          'S-06',
          'Cannot start attempt on trashed simulation'
        );
      }

      const id = attemptId?.trim() || `att-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;

      // Collect questions
      let questionSnapshots: QuestionSnapshot[] = [];
      if (sim.fixedQuestionIds.length > 0) {
        for (const qId of sim.fixedQuestionIds) {
          const q = await this.questionRepo.findById(qId);
          if (!q) {
            throw new InvariantViolationException(
              'A-03',
              `Question ${qId} not found for attempt snapshotting.`
            );
          }
          if (!q.isEligibleForSimulation()) {
            throw new InvariantViolationException(
              'A-03',
              `Question ${qId} is not eligible for simulation.`
            );
          }
          questionSnapshots.push(
            q.toSnapshot({ optionSeed: buildAttemptOptionSeed(id, q.id) })
          );
        }
      } else if (sim.selectionCriteria) {
        const candidates = await this.questionRepo.findByFilter({
          onlyEligibleForSimulation: true,
        });
        const selected = QuestionSelectionService.selectEligibleQuestions(
          candidates,
          sim.selectionCriteria
        );
        questionSnapshots = selected.map((q) =>
          q.toSnapshot({ optionSeed: buildAttemptOptionSeed(id, q.id) })
        );
      }

      if (questionSnapshots.length === 0) {
        throw new InvariantViolationException(
          'A-01',
          'Cannot start attempt for simulation with zero questions.'
        );
      }

      const syncMetadata = SyncMetadata.createInitial(
        this.hlc.now().toString(),
        `att-hash-${id}`
      );

      const attempt = Attempt.start({
        id,
        simulationId,
        questions: questionSnapshots,
        syncMetadata,
      });

      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);

      return this.mapAttemptToDto(attempt);
    });
  }

  public async getActiveAttempt(): Promise<AttemptDto | null> {
    const active = await this.attemptRepo.findActiveAttempt();
    return active ? this.mapAttemptToDto(active) : null;
  }

  public async getAttempt(attemptId: string): Promise<AttemptDto | null> {
    const attempt = await this.attemptRepo.findById(attemptId);
    return attempt ? this.mapAttemptToDto(attempt) : null;
  }

  public async listAttempts(filter?: AttemptFilter): Promise<AttemptDto[]> {
    const list = await this.attemptRepo.findByFilter(filter);
    return list.map((a) => this.mapAttemptToDto(a));
  }

  public async listActiveAttempts(): Promise<AttemptDto[]> {
    const list = await this.attemptRepo.findByFilter({ includeTrashed: false });
    return list
      .filter((a) => a.status === 'in_progress' || a.status === 'paused')
      .sort((a, b) => {
        if (a.status === 'in_progress' && b.status !== 'in_progress') return -1;
        if (b.status === 'in_progress' && a.status !== 'in_progress') return 1;
        return b.startedAt.localeCompare(a.startedAt);
      })
      .map((a) => this.mapAttemptToDto(a));
  }

  public async submitAnswer(
    attemptId: string,
    questionId: string,
    answer: SubmittedAnswer,
    deltaSeconds = 0
  ): Promise<AttemptDto> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(attemptId, txId);
      if (!attempt) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }

      attempt.submitAnswer(questionId, answer, deltaSeconds);

      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);

      return this.mapAttemptToDto(attempt);
    });
  }

  public async pauseAttempt(attemptId: string): Promise<AttemptDto> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(attemptId, txId);
      if (!attempt) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }

      attempt.pause();

      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);

      return this.mapAttemptToDto(attempt);
    });
  }

  public async resumeAttempt(attemptId: string): Promise<AttemptDto> {
    return this.uow.execute(async (txId) => {
      // Invariant A-02: Ensure no other attempt is in_progress
      const active = await this.attemptRepo.findActiveInProgressAttempt(txId);
      if (active && active.id !== attemptId) {
        throw new InvariantViolationException(
          'A-02',
          `Cannot resume attempt ${attemptId}: attempt ${active.id} is already in_progress.`
        );
      }

      const attempt = await this.attemptRepo.findById(attemptId, txId);
      if (!attempt) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }

      attempt.resume();

      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);

      return this.mapAttemptToDto(attempt);
    });
  }

  public async flagQuestionForReview(
    attemptId: string,
    questionId: string
  ): Promise<AttemptDto> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(attemptId, txId);
      if (!attempt) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }
      const existing = attempt.responses.find((r) => r.questionId === questionId);
      const currentFlag = existing ? existing.flaggedForReview : false;
      attempt.flagQuestion(questionId, !currentFlag);
      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);
      return this.mapAttemptToDto(attempt);
    });
  }

  public async finishAttempt(
    attemptId: string,
    elapsedSeconds?: number
  ): Promise<AttemptDto> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(attemptId, txId);
      if (!attempt) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }

      attempt.finish(elapsedSeconds);

      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);

      return this.mapAttemptToDto(attempt);
    });
  }

  public async amendAnswerScore(
    attemptId: string,
    questionId: string,
    isCorrect: boolean,
    newScore: number,
    reason: string,
    newAnswer?: SubmittedAnswer | null
  ): Promise<AttemptDto> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(attemptId, txId);
      if (!attempt) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }

      const revisionId = `rev-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      attempt.amendResponseScore({
        revisionId,
        questionId,
        newAnswer,
        newIsCorrect: isCorrect,
        newScore,
        reason,
      });

      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);

      return this.mapAttemptToDto(attempt);
    });
  }

  public async evaluateOpenAnswer(
    attemptId: string,
    questionId: string,
    evaluationProps: OpenAnswerEvaluationProps
  ): Promise<AttemptDto> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(attemptId, txId);
      if (!attempt) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }

      const evaluation = OpenAnswerEvaluation.create(evaluationProps);
      attempt.evaluateOpenAnswer(questionId, evaluation);

      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);

      return this.mapAttemptToDto(attempt);
    });
  }

  public async reviewOpenEvaluation(
    attemptId: string,
    questionId: string,
    evaluationProps: OpenAnswerEvaluationProps,
    reason?: string
  ): Promise<AttemptDto> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(attemptId, txId);
      if (!attempt) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }

      const revisionId = `rev-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const updatedEvaluation = OpenAnswerEvaluation.create(evaluationProps);
      attempt.reviewOpenEvaluation({
        revisionId,
        questionId,
        updatedEvaluation,
        reason,
      });

      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);

      return this.mapAttemptToDto(attempt);
    });
  }

  public async compareAttempts(
    baselineAttemptId: string,
    targetAttemptId: string
  ): Promise<AttemptComparisonReport> {
    const baseline = await this.attemptRepo.findById(baselineAttemptId);
    if (!baseline) {
      throw new Error(`Baseline attempt ${baselineAttemptId} not found.`);
    }

    const target = await this.attemptRepo.findById(targetAttemptId);
    if (!target) {
      throw new Error(`Target attempt ${targetAttemptId} not found.`);
    }

    return AttemptComparisonService.compare(baseline, target);
  }

  public async deleteAttempt(attemptId: string, trashBatchId?: string): Promise<void> {
    return this.uow.execute(async (txId) => {
      const attempt = await this.attemptRepo.findById(attemptId, txId);
      if (!attempt) {
        throw new Error(`Attempt ${attemptId} not found.`);
      }

      const batch = trashBatchId || `trash-${Date.now()}`;
      attempt.moveToTrash(new Date().toISOString(), batch);

      await this.attemptRepo.save(attempt, txId);
      this.uow.collectEventsFrom(attempt);
    });
  }
}
