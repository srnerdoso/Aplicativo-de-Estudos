import { IEventBus } from '../../domain/shared/IEventBus';
import { KnowledgeNodeRef } from '../../domain/shared/KnowledgeNodeRef';
import { IAttemptRepository } from '../../domain/simulation/IAttemptRepository';
import {
  IDerivedWeakPointRepository,
  WeakPointFilter,
} from '../../domain/analytics/IDerivedWeakPointRepository';
import { IRecoveryTrackerRepository } from '../../domain/analytics/IRecoveryTrackerRepository';
import { RecoveryTracker } from '../../domain/analytics/RecoveryTracker';
import {
  WeakPointFactorWeights,
  WeakPointFactorWeightsProps,
} from '../../domain/analytics/WeakPointFactorWeights';
import {
  NodeQuestionObservation,
  WeakPointRecord,
  WeakPointScoringPolicy,
} from '../../domain/analytics/WeakPointModels';
import { SelectionCriteriaProps } from '../../domain/simulation/SelectionCriteria';

export interface PerformanceDimensionScore {
  readonly nodeKey: string;
  readonly label: string;
  readonly totalQuestions: number;
  readonly correctCount: number;
  readonly accuracyPercentage: number;
  readonly totalTimeSpentSeconds: number;
  readonly averageTimePerQuestionSeconds: number;
}

export interface DashboardSummaryDto {
  readonly globalAccuracyPercentage: number;
  readonly totalQuestionsAnswered: number;
  readonly totalTimeSpentSeconds: number;
  readonly averageTimePerQuestionSeconds: number;
  readonly byDiscipline: Record<string, PerformanceDimensionScore>;
  readonly bySubject: Record<string, PerformanceDimensionScore>;
  readonly byDifficulty: Record<string, PerformanceDimensionScore>;
  readonly byQuestionType: Record<string, PerformanceDimensionScore>;
}

export interface EvolutionBucketDto {
  readonly bucketKey: string;
  readonly questionsAnswered: number;
  readonly correctCount: number;
  readonly accuracyPercentage: number;
  readonly averageTimePerQuestionSeconds: number;
}

export class AnalyticsApplicationService {
  private weights = WeakPointFactorWeights.defaultWeights();
  private minSampleSize = 5;

  constructor(
    private readonly attemptRepo: IAttemptRepository,
    private readonly derivedWeakPointRepo: IDerivedWeakPointRepository,
    private readonly recoveryTrackerRepo: IRecoveryTrackerRepository,
    private readonly eventBus?: IEventBus
  ) {
    if (this.eventBus) {
      this.registerEventHandlers(this.eventBus);
    }
  }

  public registerEventHandlers(bus: IEventBus): void {
    const projectionHandler = async () => {
      await this.rebuildDerivedWeakPoints();
    };

    bus.subscribe('AttemptFinishedEvent', projectionHandler);
    bus.subscribe('AttemptScoreAmendedEvent', projectionHandler);
    bus.subscribe('AttemptTrashedEvent', projectionHandler);
  }

  public configureWeakPointWeights(weights: WeakPointFactorWeightsProps): void {
    this.weights = new WeakPointFactorWeights(weights);
  }

  public getWeights(): WeakPointFactorWeights {
    return this.weights;
  }

  public setMinSampleSize(minSampleSize: number): void {
    this.minSampleSize = minSampleSize;
  }

  public getMinSampleSize(): number {
    return this.minSampleSize;
  }

  public async getRecoveryTracker(nodeRefId: string): Promise<RecoveryTracker | null> {
    return this.recoveryTrackerRepo.findByNodeRefId(nodeRefId);
  }

  public async listWeakPoints(filter?: WeakPointFilter): Promise<WeakPointRecord[]> {
    return this.derivedWeakPointRepo.listAll(filter);
  }

  public async calculateWeakPoints(options?: {
    minSampleSize?: number;
    weights?: WeakPointFactorWeightsProps;
  }): Promise<WeakPointRecord[]> {
    let activeWeights = this.weights;
    if (options?.weights) {
      activeWeights = new WeakPointFactorWeights(options.weights);
    }
    const minSample = options?.minSampleSize ?? this.minSampleSize;
    return this.rebuildDerivedWeakPointsFromHistory(activeWeights, minSample);
  }

  public async rebuildDerivedWeakPoints(): Promise<WeakPointRecord[]> {
    return this.rebuildDerivedWeakPointsFromHistory(this.weights, this.minSampleSize);
  }

  public async rebuildDerivedWeakPointsFromHistory(
    weights: WeakPointFactorWeights = this.weights,
    minSampleSize: number = this.minSampleSize
  ): Promise<WeakPointRecord[]> {
    // 1. Retrieve all primary finished attempts, excluding trashed (P-01, RF-51, RN-21)
    const allAttempts = await this.attemptRepo.listFinishedAttempts({ includeTrashed: false });
    const activeFinishedAttempts = allAttempts.filter(
      (att) => att.lifecycle.isActive() && att.status === 'finished'
    );

    // 2. Sort chronologically by completion timestamp to evaluate recovery streak accurately
    activeFinishedAttempts.sort((a, b) => {
      const timeA = new Date(a.finishedAt || a.startedAt).getTime();
      const timeB = new Date(b.finishedAt || b.startedAt).getTime();
      return timeA - timeB;
    });

    // 3. Clear existing recovery trackers and accumulate observations
    await this.recoveryTrackerRepo.clearAll();

    const observationsByNodeKey = new Map<
      string,
      { nodeRef: KnowledgeNodeRef; observations: NodeQuestionObservation[] }
    >();
    const trackersByNodeRefId = new Map<string, RecoveryTracker>();

    const now = new Date();

    for (const attempt of activeFinishedAttempts) {
      const attemptTime = new Date(attempt.finishedAt || attempt.startedAt).getTime();
      const ageDays = Math.max(0, (now.getTime() - attemptTime) / (1000 * 60 * 60 * 24));

      for (const response of attempt.responses) {
        if (response.isCorrect === null) continue; // Unanswered question

        const classifications = response.snapshot.classifications;
        const seenInThisQuestion = new Set<string>();

        for (const cls of classifications) {
          // Discipline level
          if (cls.disciplineId && !seenInThisQuestion.has(`discipline:${cls.disciplineId}`)) {
            seenInThisQuestion.add(`discipline:${cls.disciplineId}`);
            this.recordObservationAndStreak(
              observationsByNodeKey,
              trackersByNodeRefId,
              KnowledgeNodeRef.forDiscipline(cls.disciplineId),
              response.isCorrect,
              response.snapshot.difficulty,
              response.timeSpentSeconds,
              ageDays
            );
          }

          // Subject level
          if (cls.subjectId && !seenInThisQuestion.has(`subject:${cls.subjectId}`)) {
            seenInThisQuestion.add(`subject:${cls.subjectId}`);
            this.recordObservationAndStreak(
              observationsByNodeKey,
              trackersByNodeRefId,
              KnowledgeNodeRef.forSubject(cls.disciplineId, cls.subjectId),
              response.isCorrect,
              response.snapshot.difficulty,
              response.timeSpentSeconds,
              ageDays
            );
          }

          // Subtopic level
          if (
            cls.subtopicId &&
            cls.subjectId &&
            !seenInThisQuestion.has(`subtopic:${cls.subtopicId}`)
          ) {
            seenInThisQuestion.add(`subtopic:${cls.subtopicId}`);
            this.recordObservationAndStreak(
              observationsByNodeKey,
              trackersByNodeRefId,
              KnowledgeNodeRef.forSubtopic(cls.disciplineId, cls.subjectId, cls.subtopicId),
              response.isCorrect,
              response.snapshot.difficulty,
              response.timeSpentSeconds,
              ageDays
            );
          }
        }
      }
    }

    // Save all recovery trackers
    for (const tracker of trackersByNodeRefId.values()) {
      await this.recoveryTrackerRepo.save(tracker);
    }

    // 4. Compute scoring and recovery progression for each eligible node
    const records: WeakPointRecord[] = [];
    const evaluatedAt = now.toISOString();

    for (const [nodeKey, entry] of observationsByNodeKey.entries()) {
      if (entry.observations.length < minSampleSize) continue; // Invariant P-03

      const tracker = trackersByNodeRefId.get(entry.nodeRef.id);
      const consecutiveCorrect = tracker ? tracker.consecutiveCorrect : 0;
      const weightedRecoveryPoints = tracker ? tracker.accumulatedPoints : 0;
      const recoveryStatus = tracker ? tracker.status : 'active';

      const record = WeakPointScoringPolicy.evaluateNode({
        id: `wp-${nodeKey}`,
        nodeRef: entry.nodeRef,
        weights,
        minSampleSize,
        observations: entry.observations,
        consecutiveCorrect,
        weightedRecoveryPoints,
        recoveryStatus,
        evaluatedAt,
      });

      if (record) {
        records.push(record);
      }
    }

    // 5. Atomically replace derived table rows (Guardrail 3 & RN-21)
    await this.derivedWeakPointRepo.replaceAll(records);
    return records;
  }

  private recordObservationAndStreak(
    observationsMap: Map<
      string,
      { nodeRef: KnowledgeNodeRef; observations: NodeQuestionObservation[] }
    >,
    trackersMap: Map<string, RecoveryTracker>,
    nodeRef: KnowledgeNodeRef,
    isCorrect: boolean,
    difficulty: string,
    timeSpentSeconds: number,
    ageDays: number
  ): void {
    const key = nodeRef.toKey();
    let entry = observationsMap.get(key);
    if (!entry) {
      entry = { nodeRef, observations: [] };
      observationsMap.set(key, entry);
    }

    entry.observations.push({
      isCorrect,
      difficulty,
      timeSpentSeconds,
      ageDays,
    });

    let tracker = trackersMap.get(nodeRef.id);
    if (!tracker) {
      tracker = RecoveryTracker.create(nodeRef.id);
      trackersMap.set(nodeRef.id, tracker);
    }
    tracker.registerResponse(isCorrect, difficulty);
  }

  public async getDashboardSummary(periodDays?: number): Promise<DashboardSummaryDto> {
    const allAttempts = await this.attemptRepo.listFinishedAttempts({ includeTrashed: false });
    const now = Date.now();
    const periodMs = periodDays ? periodDays * 24 * 60 * 60 * 1000 : Infinity;

    const filteredAttempts = allAttempts.filter((att) => {
      const attTime = new Date(att.finishedAt || att.startedAt).getTime();
      return now - attTime <= periodMs;
    });

    let totalQuestions = 0;
    let totalCorrect = 0;
    let totalTime = 0;

    const byDiscipline: Record<string, { total: number; correct: number; time: number }> = {};
    const bySubject: Record<string, { total: number; correct: number; time: number }> = {};
    const byDifficulty: Record<string, { total: number; correct: number; time: number }> = {};
    const byQuestionType: Record<string, { total: number; correct: number; time: number }> = {};

    for (const att of filteredAttempts) {
      for (const resp of att.responses) {
        if (resp.isCorrect === null) continue;
        totalQuestions++;
        if (resp.isCorrect) totalCorrect++;
        totalTime += resp.timeSpentSeconds;

        const diff = resp.snapshot.difficulty;
        byDifficulty[diff] = byDifficulty[diff] || { total: 0, correct: 0, time: 0 };
        byDifficulty[diff].total++;
        if (resp.isCorrect) byDifficulty[diff].correct++;
        byDifficulty[diff].time += resp.timeSpentSeconds;

        const qType = resp.snapshot.questionType;
        byQuestionType[qType] = byQuestionType[qType] || { total: 0, correct: 0, time: 0 };
        byQuestionType[qType].total++;
        if (resp.isCorrect) byQuestionType[qType].correct++;
        byQuestionType[qType].time += resp.timeSpentSeconds;

        for (const cls of resp.snapshot.classifications) {
          if (cls.disciplineId) {
            byDiscipline[cls.disciplineId] = byDiscipline[cls.disciplineId] || {
              total: 0,
              correct: 0,
              time: 0,
            };
            byDiscipline[cls.disciplineId].total++;
            if (resp.isCorrect) byDiscipline[cls.disciplineId].correct++;
            byDiscipline[cls.disciplineId].time += resp.timeSpentSeconds;
          }
          if (cls.subjectId) {
            bySubject[cls.subjectId] = bySubject[cls.subjectId] || {
              total: 0,
              correct: 0,
              time: 0,
            };
            bySubject[cls.subjectId].total++;
            if (resp.isCorrect) bySubject[cls.subjectId].correct++;
            bySubject[cls.subjectId].time += resp.timeSpentSeconds;
          }
        }
      }
    }

    const mapToDimension = (
      dict: Record<string, { total: number; correct: number; time: number }>
    ): Record<string, PerformanceDimensionScore> => {
      const result: Record<string, PerformanceDimensionScore> = {};
      for (const [k, v] of Object.entries(dict)) {
        result[k] = {
          nodeKey: k,
          label: k,
          totalQuestions: v.total,
          correctCount: v.correct,
          accuracyPercentage: v.total > 0 ? (v.correct / v.total) * 100 : 0,
          totalTimeSpentSeconds: v.time,
          averageTimePerQuestionSeconds: v.total > 0 ? v.time / v.total : 0,
        };
      }
      return result;
    };

    return {
      globalAccuracyPercentage: totalQuestions > 0 ? (totalCorrect / totalQuestions) * 100 : 0,
      totalQuestionsAnswered: totalQuestions,
      totalTimeSpentSeconds: totalTime,
      averageTimePerQuestionSeconds: totalQuestions > 0 ? totalTime / totalQuestions : 0,
      byDiscipline: mapToDimension(byDiscipline),
      bySubject: mapToDimension(bySubject),
      byDifficulty: mapToDimension(byDifficulty),
      byQuestionType: mapToDimension(byQuestionType),
    };
  }

  public async getTimeSeriesEvolution(
    periodDays?: number,
    granularity: 'day' | 'week' = 'day'
  ): Promise<EvolutionBucketDto[]> {
    const allAttempts = await this.attemptRepo.listFinishedAttempts({ includeTrashed: false });
    const now = Date.now();
    const periodMs = periodDays ? periodDays * 24 * 60 * 60 * 1000 : Infinity;

    const buckets = new Map<string, { total: number; correct: number; time: number }>();

    for (const att of allAttempts) {
      const attTime = new Date(att.finishedAt || att.startedAt).getTime();
      if (now - attTime > periodMs) continue;

      const dateObj = new Date(att.finishedAt || att.startedAt);
      const bucketKey =
        granularity === 'day'
          ? dateObj.toISOString().split('T')[0]
          : `${dateObj.getUTCFullYear()}-W${Math.ceil(dateObj.getUTCDate() / 7)}`;

      let b = buckets.get(bucketKey);
      if (!b) {
        b = { total: 0, correct: 0, time: 0 };
        buckets.set(bucketKey, b);
      }

      b.total += att.totalQuestions;
      b.correct += att.correctCount;
      b.time += att.elapsedSeconds;
    }

    const results: EvolutionBucketDto[] = [];
    for (const [key, val] of buckets.entries()) {
      results.push({
        bucketKey: key,
        questionsAnswered: val.total,
        correctCount: val.correct,
        accuracyPercentage: val.total > 0 ? (val.correct / val.total) * 100 : 0,
        averageTimePerQuestionSeconds: val.total > 0 ? val.time / val.total : 0,
      });
    }

    return results.sort((a, b) => a.bucketKey.localeCompare(b.bucketKey));
  }

  public async listWrongQuestions(filter?: {
    disciplineId?: string;
    subjectId?: string;
  }): Promise<string[]> {
    const allAttempts = await this.attemptRepo.listFinishedAttempts({ includeTrashed: false });
    const wrongQuestionIds = new Set<string>();

    for (const att of allAttempts) {
      for (const resp of att.responses) {
        if (resp.isCorrect === false) {
          if (filter?.disciplineId) {
            const hasDiscipline = resp.snapshot.classifications.some(
              (c) => c.disciplineId === filter.disciplineId
            );
            if (!hasDiscipline) continue;
          }
          if (filter?.subjectId) {
            const hasSubject = resp.snapshot.classifications.some(
              (c) => c.subjectId === filter.subjectId
            );
            if (!hasSubject) continue;
          }
          wrongQuestionIds.add(resp.questionId);
        }
      }
    }

    return Array.from(wrongQuestionIds);
  }

  public async generateRecoverySimulationCriteria(
    targetWeakPointNodeId?: string
  ): Promise<SelectionCriteriaProps> {
    const activeWeakPoints = await this.derivedWeakPointRepo.listAll({ status: 'active' });

    let targetNodeRef: KnowledgeNodeRef | undefined;
    if (targetWeakPointNodeId) {
      const match = activeWeakPoints.find(
        (wp) => wp.nodeRefId === targetWeakPointNodeId || wp.nodeRef.id === targetWeakPointNodeId
      );
      if (match) targetNodeRef = match.nodeRef;
    } else if (activeWeakPoints.length > 0) {
      targetNodeRef = activeWeakPoints[0].nodeRef;
    }

    return {
      nodeRefs: targetNodeRef ? [targetNodeRef] : [],
      requestedCount: 10,
      targetWeakPointNodeId: targetNodeRef ? targetNodeRef.id : undefined,
      previouslyWrong: true,
      weakPointsOnly: true,
      randomize: true,
    };
  }
}
