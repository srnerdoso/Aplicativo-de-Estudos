import { StagedOperation } from '../../domain/ai/AiDomainModels';
import { InvariantViolationException } from '../../domain/shared/DomainException';

/**
 * Payload proposed by AI for `reorganize_knowledge_tree` staged operations (AI-05).
 */
export interface ReorganizeKnowledgeTreeAction {
  readonly action: 'create_discipline' | 'create_subject' | 'create_subtopic' | 'rename_node' | 'move_node';
  readonly targetNodeId?: string;
  readonly parentNodeId?: string;
  readonly name?: string;
  readonly reason?: string;
}

export interface ReorganizeKnowledgeTreePayload {
  readonly summary?: string;
  readonly rationale?: string;
  readonly actions: ReadonlyArray<ReorganizeKnowledgeTreeAction>;
}

/**
 * Payload proposed by AI for `study_plan_recommendation` staged operations (AI-05).
 */
export interface StudyPlanSessionItem {
  readonly disciplineId?: string;
  readonly subjectId?: string;
  readonly topicTitle: string;
  readonly priority: 'high' | 'medium' | 'low';
  readonly estimatedMinutes: number;
  readonly recommendedActivity: 'review_material' | 'practice_questions' | 'recovery_simulation';
}

export interface StudyPlanRecommendationPayload {
  readonly summary?: string;
  readonly goalTitle: string;
  readonly horizonDays?: number;
  readonly items: ReadonlyArray<StudyPlanSessionItem>;
}

export interface IReorganizeKnowledgeTreeExecutor {
  execute(payload: ReorganizeKnowledgeTreePayload, operation: StagedOperation): Promise<void>;
}

export interface IStudyPlanRecommendationExecutor {
  execute(payload: StudyPlanRecommendationPayload, operation: StagedOperation): Promise<void>;
}

export function parseReorganizeKnowledgeTreePayload(
  payloadJson: string,
): ReorganizeKnowledgeTreePayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payloadJson);
  } catch {
    throw new InvariantViolationException(
      'AI-05',
      'Invalid JSON payload for reorganize_knowledge_tree staged operation.',
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new InvariantViolationException(
      'AI-05',
      'reorganize_knowledge_tree payload must be a JSON object.',
    );
  }

  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.actions) || record.actions.length === 0) {
    throw new InvariantViolationException(
      'AI-05',
      'reorganize_knowledge_tree payload must contain at least one action.',
    );
  }

  return record as unknown as ReorganizeKnowledgeTreePayload;
}

export function parseStudyPlanRecommendationPayload(
  payloadJson: string,
): StudyPlanRecommendationPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(payloadJson);
  } catch {
    throw new InvariantViolationException(
      'AI-05',
      'Invalid JSON payload for study_plan_recommendation staged operation.',
    );
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new InvariantViolationException(
      'AI-05',
      'study_plan_recommendation payload must be a JSON object.',
    );
  }

  const record = parsed as Record<string, unknown>;
  if (typeof record.goalTitle !== 'string' || !record.goalTitle.trim()) {
    throw new InvariantViolationException(
      'AI-05',
      'study_plan_recommendation payload requires a non-empty goalTitle.',
    );
  }
  if (!Array.isArray(record.items) || record.items.length === 0) {
    throw new InvariantViolationException(
      'AI-05',
      'study_plan_recommendation payload must contain at least one study plan item.',
    );
  }

  return record as unknown as StudyPlanRecommendationPayload;
}

export interface StagedOperationHandlerRegistry {
  readonly onReorganizeKnowledgeTree?: IReorganizeKnowledgeTreeExecutor;
  readonly onStudyPlanRecommendation?: IStudyPlanRecommendationExecutor;
  readonly onCreateDraftQuestion?: (operation: StagedOperation) => Promise<void>;
  readonly onCreateDraftSimulation?: (operation: StagedOperation) => Promise<void>;
}

/**
 * Dispatches approved `StagedOperation`s to their domain-specific executors.
 *
 * CompositionRoot.ts wiring note (do not edit CompositionRoot.ts from BC-05 worker):
 * In `CompositionRoot.ts`, pass `createStagedOperationDispatcher({ ... })` as the
 * `onApproveStagedOperation` callback of `AiApplicationService`, binding:
 * - `onCreateDraftQuestion`: existing question creation flow (`BC-01`)
 * - `onCreateDraftSimulation`: `ApproveStagedSimulationUseCase` (`BC-01` + `BC-02`)
 * - `onReorganizeKnowledgeTree`: adapter delegating to `KnowledgeApplicationService` (`BC-01`)
 * - `onStudyPlanRecommendation`: adapter persisting/activating the recommended study plan (`BC-03`/`BC-08`)
 */
export function createStagedOperationDispatcher(
  registry: StagedOperationHandlerRegistry,
): (operation: StagedOperation) => Promise<void> {
  return async (operation: StagedOperation): Promise<void> => {
    switch (operation.kind) {
      case 'create_draft_question': {
        if (registry.onCreateDraftQuestion) {
          await registry.onCreateDraftQuestion(operation);
        }
        return;
      }
      case 'create_draft_simulation': {
        if (registry.onCreateDraftSimulation) {
          await registry.onCreateDraftSimulation(operation);
        }
        return;
      }
      case 'reorganize_knowledge_tree': {
        const payload = parseReorganizeKnowledgeTreePayload(operation.payloadJson);
        if (!registry.onReorganizeKnowledgeTree) {
          throw new InvariantViolationException(
            'AI-05',
            'No executor registered for reorganize_knowledge_tree staged operation.',
          );
        }
        await registry.onReorganizeKnowledgeTree.execute(payload, operation);
        return;
      }
      case 'study_plan_recommendation': {
        const payload = parseStudyPlanRecommendationPayload(operation.payloadJson);
        if (!registry.onStudyPlanRecommendation) {
          throw new InvariantViolationException(
            'AI-05',
            'No executor registered for study_plan_recommendation staged operation.',
          );
        }
        await registry.onStudyPlanRecommendation.execute(payload, operation);
        return;
      }
    }
  };
}
