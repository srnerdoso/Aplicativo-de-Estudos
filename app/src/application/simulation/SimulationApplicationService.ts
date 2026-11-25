import { InvariantViolationException } from '../../domain/shared/DomainException';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import {
  CorrectionTiming,
  Simulation,
  SimulationMode,
} from '../../domain/simulation/Simulation';
import {
  SelectionCriteria,
  SelectionCriteriaProps,
} from '../../domain/simulation/SelectionCriteria';
import {
  ISimulationRepository,
  SimulationFilter,
} from '../../domain/simulation/ISimulationRepository';
import { IAttemptRepository } from '../../domain/simulation/IAttemptRepository';
import {
  QuestionSelectionService,
  SelectionContext,
} from '../../domain/simulation/QuestionSelectionService';

export interface CreateManualSimulationInput {
  readonly id?: string;
  readonly title: string;
  readonly description?: string;
  readonly questionIds: ReadonlyArray<string>;
  readonly timeLimitSeconds?: number | null;
  readonly correctionTiming?: CorrectionTiming;
}

export interface CreateCriteriaSimulationInput {
  readonly id?: string;
  readonly title: string;
  readonly description?: string;
  readonly criteria: SelectionCriteriaProps;
  readonly selectionContext?: SelectionContext;
  readonly timeLimitSeconds?: number | null;
  readonly correctionTiming?: CorrectionTiming;
  readonly mode?: 'criteria' | 'recovery';
}

export interface UpdateSimulationInput {
  readonly title?: string;
  readonly description?: string;
  readonly mode?: SimulationMode;
  readonly questionIds?: ReadonlyArray<string>;
  readonly criteria?: SelectionCriteriaProps | null;
  readonly selectionContext?: SelectionContext;
  readonly timeLimitSeconds?: number | null;
  readonly correctionTiming?: CorrectionTiming;
}

export interface SimulationDto {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly mode: SimulationMode;
  readonly questionIds: ReadonlyArray<string>;
  readonly criteria?: SelectionCriteriaProps | null;
  readonly timeLimitSeconds: number | null;
  readonly correctionTiming: CorrectionTiming;
  readonly lifecycleStatus: string;
  readonly createdAt: string;
}

export class SimulationApplicationService {
  private readonly hlc = new HybridLogicalClock('device-sim');

  constructor(
    private readonly simulationRepo: ISimulationRepository,
    private readonly questionRepo: IQuestionRepository,
    private readonly uow: IUnitOfWork,
    private readonly attemptRepo?: IAttemptRepository
  ) {}

  private async buildSelectionContext(
    criteria: SelectionCriteria,
    overrideContext?: SelectionContext,
    txId?: string | null
  ): Promise<SelectionContext | undefined> {
    const needsAttemptHistory = criteria.onlyUnanswered || criteria.previouslyWrong;
    if (!needsAttemptHistory && !overrideContext) {
      return undefined;
    }

    let previouslyAnsweredQuestionIds = overrideContext?.previouslyAnsweredQuestionIds;
    let previouslyWrongQuestionIds = overrideContext?.previouslyWrongQuestionIds;

    if (
      this.attemptRepo &&
      needsAttemptHistory &&
      (!previouslyAnsweredQuestionIds || !previouslyWrongQuestionIds)
    ) {
      const finishedAttempts = await this.attemptRepo.listFinishedAttempts(
        { includeTrashed: false },
        txId
      );
      const sorted = [...finishedAttempts].sort((a, b) =>
        (a.finishedAt ?? a.startedAt).localeCompare(b.finishedAt ?? b.startedAt)
      );

      const answered = new Set<string>();
      const latestOutcome = new Map<string, boolean>();
      for (const att of sorted) {
        for (const resp of att.responses) {
          if (resp.submittedAnswer !== null) {
            answered.add(resp.questionId);
          }
          latestOutcome.set(resp.questionId, resp.isCorrect === true);
        }
      }

      if (!previouslyAnsweredQuestionIds) {
        previouslyAnsweredQuestionIds = answered;
      }
      if (!previouslyWrongQuestionIds) {
        const wrong = new Set<string>();
        for (const [qId, isCorrect] of latestOutcome.entries()) {
          if (!isCorrect) {
            wrong.add(qId);
          }
        }
        previouslyWrongQuestionIds = wrong;
      }
    }

    return {
      previouslyAnsweredQuestionIds,
      previouslyWrongQuestionIds,
      weakPointNodeIds: overrideContext?.weakPointNodeIds,
    };
  }

  private mapSimulationToDto(sim: Simulation): SimulationDto {
    return {
      id: sim.id,
      title: sim.title,
      description: sim.description,
      mode: sim.mode,
      questionIds: sim.fixedQuestionIds,
      criteria: sim.selectionCriteria ? sim.selectionCriteria.props : null,
      timeLimitSeconds: sim.timeLimitSeconds,
      correctionTiming: sim.correctionTiming,
      lifecycleStatus: sim.lifecycle.status,
      createdAt: sim.createdAt,
    };
  }

  public async createManualSimulation(
    input: CreateManualSimulationInput
  ): Promise<SimulationDto> {
    return this.uow.execute(async (txId) => {
      // Invariant S-02: Manual simulation requires at least 1 question
      if (!input.questionIds || input.questionIds.length === 0) {
        throw new InvariantViolationException(
          'S-02',
          'Manual simulation requires at least 1 question.'
        );
      }

      // Verify that all question IDs exist and are published/eligible (Q-11, A-03)
      for (const qId of input.questionIds) {
        const q = await this.questionRepo.findById(qId, txId);
        if (!q) {
          throw new InvariantViolationException(
            'A-03',
            `Question ${qId} not found for manual simulation.`
          );
        }
        if (!q.isEligibleForSimulation()) {
          throw new InvariantViolationException(
            'A-03',
            `Question ${qId} is not eligible for simulation (must be published and not trashed).`
          );
        }
      }

      const id = input.id?.trim() || `sim-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const syncMetadata = SyncMetadata.createInitial(
        this.hlc.now().toString(),
        `sim-hash-${id}`
      );

      const simulation = Simulation.createManual({
        id,
        title: input.title,
        description: input.description,
        questionIds: input.questionIds,
        timeLimitSeconds: input.timeLimitSeconds,
        correctionTiming: input.correctionTiming,
        syncMetadata,
      });

      await this.simulationRepo.save(simulation, txId);
      this.uow.collectEventsFrom(simulation);

      return this.mapSimulationToDto(simulation);
    });
  }

  public async createCriteriaSimulation(
    input: CreateCriteriaSimulationInput
  ): Promise<SimulationDto> {
    return this.uow.execute(async (txId) => {
      const criteria = SelectionCriteria.create(input.criteria);

      // Verify candidate pool
      const candidates = await this.questionRepo.findByFilter({
        onlyEligibleForSimulation: true,
      });
      const selectionContext = await this.buildSelectionContext(
        criteria,
        input.selectionContext,
        txId
      );
      // Validates Invariant S-05: throws if no candidates match criteria
      const selected = QuestionSelectionService.selectEligibleQuestions(
        candidates,
        criteria,
        selectionContext
      );
      const questionIds = selected.map((q) => q.id);

      const id = input.id?.trim() || `sim-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const syncMetadata = SyncMetadata.createInitial(
        this.hlc.now().toString(),
        `sim-hash-${id}`
      );

      const simulation = Simulation.createCriteria({
        id,
        title: input.title,
        description: input.description,
        criteria,
        questionIds,
        timeLimitSeconds: input.timeLimitSeconds,
        correctionTiming: input.correctionTiming,
        mode: input.mode,
        syncMetadata,
      });

      await this.simulationRepo.save(simulation, txId);
      this.uow.collectEventsFrom(simulation);

      return this.mapSimulationToDto(simulation);
    });
  }

  public async createSimulation(input: {
    id?: string;
    title: string;
    description?: string;
    mode: SimulationMode;
    questionIds?: ReadonlyArray<string>;
    criteria?: SelectionCriteriaProps | { nodeRefIds: string[]; difficulties?: string[]; count?: number };
    timeLimitSeconds?: number | null;
    correctionTiming?: CorrectionTiming;
  }): Promise<SimulationDto> {
    if (input.mode === 'manual' || input.mode === 'recovery') {
      return this.createManualSimulation({
        id: input.id,
        title: input.title,
        description: input.description,
        questionIds: input.questionIds || [],
        timeLimitSeconds: input.timeLimitSeconds,
        correctionTiming: input.correctionTiming,
      });
    }

    // Criteria mode
    let requestedCount = 10;
    if (input.criteria && 'requestedCount' in input.criteria) {
      requestedCount = input.criteria.requestedCount;
    } else if (input.criteria && 'count' in input.criteria && typeof input.criteria.count === 'number') {
      requestedCount = input.criteria.count;
    }

    const criteriaProps: SelectionCriteriaProps =
      input.criteria && 'nodeRefs' in input.criteria
        ? {
            ...input.criteria,
            requestedCount,
          }
        : {
            nodeRefs: [],
            requestedCount,
          };

    return this.createCriteriaSimulation({
      id: input.id,
      title: input.title,
      description: input.description,
      criteria: criteriaProps,
      timeLimitSeconds: input.timeLimitSeconds,
      correctionTiming: input.correctionTiming,
      mode: 'criteria',
    });
  }

  public async updateSimulation(
    id: string,
    input: UpdateSimulationInput
  ): Promise<SimulationDto> {
    return this.uow.execute(async (txId) => {
      const sim = await this.simulationRepo.findById(id, txId);
      if (!sim) {
        throw new Error(`Simulation ${id} not found.`);
      }

      if (!sim.lifecycle.isActive()) {
        throw new InvariantViolationException(
          'S-01',
          `Cannot update trashed simulation ${id}.`
        );
      }

      const nextMode = input.mode ?? sim.mode;
      let nextQuestionIds: ReadonlyArray<string>;
      let nextCriteria: SelectionCriteria | null = null;

      if (nextMode === 'manual') {
        nextQuestionIds = input.questionIds ?? sim.fixedQuestionIds;
        if (!nextQuestionIds || nextQuestionIds.length === 0) {
          throw new InvariantViolationException(
            'S-02',
            'Manual simulation requires at least 1 question.'
          );
        }

        // Verify that all question IDs exist and are published/eligible (Q-11, A-03)
        for (const qId of nextQuestionIds) {
          const q = await this.questionRepo.findById(qId, txId);
          if (!q) {
            throw new InvariantViolationException(
              'A-03',
              `Question ${qId} not found for manual simulation.`
            );
          }
          if (!q.isEligibleForSimulation()) {
            throw new InvariantViolationException(
              'A-03',
              `Question ${qId} is not eligible for simulation (must be published and not trashed).`
            );
          }
        }
      } else {
        const criteriaProps =
          input.criteria !== undefined
            ? input.criteria
            : sim.selectionCriteria
            ? sim.selectionCriteria.props
            : null;
        if (!criteriaProps) {
          throw new InvariantViolationException(
            'S-05',
            'Criteria simulation requires valid SelectionCriteria.'
          );
        }
        nextCriteria = SelectionCriteria.create(criteriaProps);
        const candidates = await this.questionRepo.findByFilter({
          onlyEligibleForSimulation: true,
        });
        const selectionContext = await this.buildSelectionContext(
          nextCriteria,
          input.selectionContext,
          txId
        );
        const selected = QuestionSelectionService.selectEligibleQuestions(
          candidates,
          nextCriteria,
          selectionContext
        );
        nextQuestionIds = selected.map((q) => q.id);
      }

      const now = new Date().toISOString();
      const nextSync = sim.syncMetadata.advance(
        this.hlc.now().toString(),
        `sim-hash-${sim.id}-${Date.now()}`,
        now
      );

      sim.update({
        title: input.title,
        description: input.description,
        mode: nextMode,
        questionIds: nextQuestionIds,
        criteria: nextCriteria,
        timeLimitSeconds: input.timeLimitSeconds,
        correctionTiming: input.correctionTiming,
        syncMetadata: nextSync,
        updatedAt: now,
      });

      await this.simulationRepo.save(sim, txId);
      this.uow.collectEventsFrom(sim);

      return this.mapSimulationToDto(sim);
    });
  }

  public async getSimulation(id: string): Promise<SimulationDto | null> {
    const sim = await this.simulationRepo.findById(id);
    return sim ? this.mapSimulationToDto(sim) : null;
  }

  public async listSimulations(filter?: SimulationFilter): Promise<SimulationDto[]> {
    const list = await this.simulationRepo.findByFilter(filter);
    return list.map((s) => this.mapSimulationToDto(s));
  }

  public async deleteSimulation(id: string, trashBatchId?: string): Promise<void> {
    return this.uow.execute(async (txId) => {
      const sim = await this.simulationRepo.findById(id, txId);
      if (!sim) {
        throw new Error(`Simulation ${id} not found.`);
      }

      const deletedAt = new Date().toISOString();
      const batch = trashBatchId || `trash-${Date.now()}`;
      sim.moveToTrash(deletedAt, batch);

      await this.simulationRepo.save(sim, txId);
      this.uow.collectEventsFrom(sim);

      // Invariant S-06 / DS-06: cascade TrashBatchId to active attempts of this simulation
      if (this.attemptRepo) {
        const activeAttempts = await this.attemptRepo.findBySimulationId(id, false, txId);
        for (const attempt of activeAttempts) {
          if (attempt.lifecycle.isActive()) {
            attempt.moveToTrash(deletedAt, batch);
            await this.attemptRepo.save(attempt, txId);
            this.uow.collectEventsFrom(attempt);
          }
        }
      }
    });
  }

  public async restoreSimulation(id: string): Promise<SimulationDto> {
    return this.uow.execute(async (txId) => {
      const sim = await this.simulationRepo.findById(id, txId);
      if (!sim) {
        throw new Error(`Simulation ${id} not found.`);
      }

      const batchId = sim.lifecycle.trashBatchId;
      sim.restore();
      await this.simulationRepo.save(sim, txId);
      this.uow.collectEventsFrom(sim);

      // DS-06: restore attempts trashed in the same TrashBatchId
      if (this.attemptRepo && batchId) {
        const allAttempts = await this.attemptRepo.findBySimulationId(id, true, txId);
        for (const attempt of allAttempts) {
          if (!attempt.lifecycle.isActive() && attempt.lifecycle.trashBatchId === batchId) {
            attempt.restore();
            await this.attemptRepo.save(attempt, txId);
            this.uow.collectEventsFrom(attempt);
          }
        }
      }

      return this.mapSimulationToDto(sim);
    });
  }
}
