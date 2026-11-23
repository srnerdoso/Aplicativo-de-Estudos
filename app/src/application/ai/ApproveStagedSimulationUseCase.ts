import { Discipline } from '../../domain/knowledge/Discipline';
import { IDisciplineRepository } from '../../domain/knowledge/IDisciplineRepository';
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import { Question } from '../../domain/question/Question';
import { ThematicClassification } from '../../domain/question/ThematicClassification';
import { ISimulationRepository } from '../../domain/simulation/ISimulationRepository';
import { Simulation } from '../../domain/simulation/Simulation';
import { DifficultyLevelVo } from '../../domain/shared/DifficultyLevel';
import { InvariantViolationException } from '../../domain/shared/DomainException';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import {
  QuestionApplicationService,
  QuestionCreationInput,
} from '../question/QuestionApplicationService';

export interface ProposedDisciplineInput {
  name: string;
  subjectName?: string;
}

export interface StagedNewQuestionInput extends Omit<QuestionCreationInput, 'isDraft'> {
  disciplineId?: string;
  proposedDiscipline?: ProposedDisciplineInput;
  subjectId?: string | null;
  subtopicId?: string | null;
}

export interface StagedSimulationWithNewQuestionsPayload {
  id?: string;
  title: string;
  description?: string;
  mode?: 'manual' | 'criteria' | 'recovery';
  questionIds?: string[];
  newQuestions?: StagedNewQuestionInput[];
  proposedDiscipline?: ProposedDisciplineInput;
  criteria?: { nodeRefIds: string[]; difficulties?: string[]; count?: number };
  timeLimitSeconds?: number | null;
}

export interface ApproveStagedSimulationResult {
  simulationId: string;
  createdQuestionIds: string[];
  createdDisciplineId?: string;
  createdDisciplineName?: string;
}

export class ApproveStagedSimulationUseCase {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly questionRepo: IQuestionRepository,
    private readonly simulationRepo: ISimulationRepository,
    private readonly disciplineRepo: IDisciplineRepository,
    private readonly clock: HybridLogicalClock,
  ) {}

  public async execute(
    payload: StagedSimulationWithNewQuestionsPayload,
  ): Promise<ApproveStagedSimulationResult> {
    const newQuestions = Array.isArray(payload.newQuestions) ? payload.newQuestions : [];
    const existingQuestionIds = Array.isArray(payload.questionIds) ? [...payload.questionIds] : [];

    return this.uow.execute(async (txId) => {
      // 1. Validate existing questionIds inside the same transaction (A-03)
      for (const qId of existingQuestionIds) {
        const existingQ = await this.questionRepo.findById(qId, txId);
        if (!existingQ) {
          throw new InvariantViolationException(
            'A-03',
            `Question ${qId} not found for manual simulation.`,
          );
        }
        if (!existingQ.isEligibleForSimulation()) {
          throw new InvariantViolationException(
            'A-03',
            `Question ${qId} is not eligible for simulation (must be published and not trashed).`,
          );
        }
      }

      // 2. Read active disciplines inside the same transaction for resolution/auto-creation (Issue #38)
      const activeDisciplines = await this.disciplineRepo.listAll(false);
      const createdDisciplines: Discipline[] = [];
      let createdDisciplineId: string | undefined;
      let createdDisciplineName: string | undefined;

      const resolveOrCreateDisciplineId = async (
        proposed?: ProposedDisciplineInput,
      ): Promise<string> => {
        const requestedName = proposed?.name?.trim() || payload.proposedDiscipline?.name?.trim();
        if (requestedName) {
          const normalized = requestedName.toLowerCase();
          const existing = activeDisciplines.find(
            (d) => d.name.trim().toLowerCase() === normalized,
          );
          if (existing) {
            return existing.id;
          }
          const newDiscId = `disc-ai-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
          const discSync = SyncMetadata.createInitial(
            this.clock.now().toString(),
            `disc-hash-${newDiscId}`,
          );
          const discipline = Discipline.create({
            id: newDiscId,
            name: requestedName,
            orderIndex: activeDisciplines.length,
            syncMetadata: discSync,
          });
          await this.disciplineRepo.save(discipline, txId);
          activeDisciplines.push(discipline);
          createdDisciplines.push(discipline);
          if (!createdDisciplineId) {
            createdDisciplineId = discipline.id;
            createdDisciplineName = discipline.name;
          }
          return discipline.id;
        }

        if (activeDisciplines.length > 0) {
          return activeDisciplines[0].id;
        }

        // Fallback: create "Geral" when no active discipline exists
        const fallbackId = `disc-ai-geral-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
        const discSync = SyncMetadata.createInitial(
          this.clock.now().toString(),
          `disc-hash-${fallbackId}`,
        );
        const fallbackDiscipline = Discipline.create({
          id: fallbackId,
          name: 'Geral',
          orderIndex: 0,
          syncMetadata: discSync,
        });
        await this.disciplineRepo.save(fallbackDiscipline, txId);
        activeDisciplines.push(fallbackDiscipline);
        createdDisciplines.push(fallbackDiscipline);
        if (!createdDisciplineId) {
          createdDisciplineId = fallbackDiscipline.id;
          createdDisciplineName = fallbackDiscipline.name;
        }
        return fallbackDiscipline.id;
      };

      // 3. Create and persist all newQuestions as published (ACTIVE, ai_staged) inside the same transaction
      const createdQuestionIds: string[] = [];
      const createdQuestions: Question[] = [];

      for (let i = 0; i < newQuestions.length; i++) {
        const item = newQuestions[i];
        const qId =
          item.id?.trim() ||
          `q-ai-${Date.now()}-${i}-${Math.random().toString(36).substring(2, 7)}`;

        let classifications: ThematicClassification[] = [];
        if (Array.isArray(item.classifications) && item.classifications.length > 0) {
          classifications = QuestionApplicationService.normalizeClassifications(
            item.classifications,
          );
        } else {
          const explicitDiscId = item.disciplineId?.trim();
          const discId = explicitDiscId || (await resolveOrCreateDisciplineId(item.proposedDiscipline));
          classifications = [
            new ThematicClassification({
              disciplineId: discId,
              subjectId: item.subjectId ?? null,
              subtopicId: item.subtopicId ?? null,
              isPrimary: true,
            }),
          ];
        }

        const content = QuestionApplicationService.buildContentFromInput(
          {
            kind: item.kind,
            options: item.options,
            shuffleLocked: item.shuffleLocked,
            correctOptionId: item.correctOptionId,
            correctOptionIds: item.correctOptionIds,
            items: item.items,
            trueFalseValue: item.trueFalseValue,
            assertion: item.assertion,
            reason: item.reason,
            relationType: item.relationType,
            referenceAnswer: item.referenceAnswer,
            expectedKeywords: item.expectedKeywords,
            maxScore: item.maxScore,
          },
          item.statement,
        );

        const syncMetadata = SyncMetadata.createInitial(
          this.clock.now().toString(),
          `q-hash-${qId}`,
        );

        const question = Question.createPublished({
          id: qId,
          statement: item.statement,
          statementFormat: item.statementFormat,
          difficulty: DifficultyLevelVo.from(item.difficulty),
          content,
          explanation: item.explanation,
          classifications,
          originKind: 'ai_staged',
          tags: item.tags,
          syncMetadata,
        });

        await this.questionRepo.save(question, txId);
        createdQuestions.push(question);
        createdQuestionIds.push(question.id);
      }

      // 4. Create and persist Simulation referencing existing + newly created questions
      const allQuestionIds = [...existingQuestionIds, ...createdQuestionIds];
      const simId =
        payload.id?.trim() ||
        `sim-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const simSync = SyncMetadata.createInitial(
        this.clock.now().toString(),
        `sim-hash-${simId}`,
      );

      const simulation = Simulation.createManual({
        id: simId,
        title: payload.title,
        description: payload.description,
        questionIds: allQuestionIds,
        timeLimitSeconds: payload.timeLimitSeconds,
        syncMetadata: simSync,
      });

      await this.simulationRepo.save(simulation, txId);

      // 5. Collect domain events from all aggregates (dispatched only after commit)
      for (const disc of createdDisciplines) {
        this.uow.collectEventsFrom(disc);
      }
      for (const q of createdQuestions) {
        this.uow.collectEventsFrom(q);
      }
      this.uow.collectEventsFrom(simulation);

      return {
        simulationId: simulation.id,
        createdQuestionIds,
        ...(createdDisciplineId
          ? { createdDisciplineId, createdDisciplineName }
          : {}),
      };
    });
  }
}
