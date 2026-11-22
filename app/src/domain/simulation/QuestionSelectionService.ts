import { InvariantViolationException } from '../shared/DomainException';
import { createSeededRandom } from '../shared/SeededPrng';
import { Question } from '../question/Question';
import { SelectionCriteria } from './SelectionCriteria';

export interface SelectionContext {
  readonly previouslyAnsweredQuestionIds?: ReadonlySet<string>;
  readonly previouslyWrongQuestionIds?: ReadonlySet<string>;
  readonly weakPointNodeIds?: ReadonlySet<string>;
}

export class QuestionSelectionService {
  public static selectEligibleQuestions(
    candidates: ReadonlyArray<Question>,
    criteria: SelectionCriteria,
    context?: SelectionContext
  ): Question[] {
    // 1. Must be eligible for simulation (ACTIVE & not trashed)
    let pool = candidates.filter((q) => q.isEligibleForSimulation());

    // 2. Filter by nodeRefs
    if (criteria.nodeRefs.length > 0) {
      const targetDisciplineIds = new Set(criteria.nodeRefs.map((n) => n.disciplineId));
      const targetSubjectIds = new Set(
        criteria.nodeRefs.filter((n) => n.subjectId !== null).map((n) => n.subjectId!)
      );
      const targetSubtopicIds = new Set(
        criteria.nodeRefs.filter((n) => n.subtopicId !== null).map((n) => n.subtopicId!)
      );

      pool = pool.filter((q) => {
        return q.classifications.some((c) => {
          if (targetSubtopicIds.size > 0 && c.subtopicId && targetSubtopicIds.has(c.subtopicId)) {
            return true;
          }
          if (targetSubjectIds.size > 0 && c.subjectId && targetSubjectIds.has(c.subjectId)) {
            return true;
          }
          if (targetDisciplineIds.size > 0 && targetDisciplineIds.has(c.disciplineId)) {
            return true;
          }
          return false;
        });
      });
    }

    // 3. Filter by difficulties if specified
    if (criteria.difficulties && criteria.difficulties.length > 0) {
      const diffSet = new Set(criteria.difficulties);
      pool = pool.filter((q) => diffSet.has(q.difficultyLevel));
    }

    // 4. Filter by questionTypes if specified
    if (criteria.questionTypes && criteria.questionTypes.length > 0) {
      const typeSet = new Set(criteria.questionTypes);
      pool = pool.filter((q) => typeSet.has(q.content.questionType));
    }

    // 5. Filter by unanswered if requested
    if (criteria.onlyUnanswered && context?.previouslyAnsweredQuestionIds) {
      pool = pool.filter((q) => !context.previouslyAnsweredQuestionIds!.has(q.id));
    }

    // 6. Filter by previously wrong if requested
    if (criteria.previouslyWrong && context?.previouslyWrongQuestionIds) {
      pool = pool.filter((q) => context.previouslyWrongQuestionIds!.has(q.id));
    }

    // 7. Filter by weak points if requested
    if (criteria.weakPointsOnly && context?.weakPointNodeIds) {
      pool = pool.filter((q) =>
        q.classifications.some(
          (c) =>
            context.weakPointNodeIds!.has(c.disciplineId) ||
            (c.subjectId && context.weakPointNodeIds!.has(c.subjectId)) ||
            (c.subtopicId && context.weakPointNodeIds!.has(c.subtopicId))
        )
      );
    }

    if (pool.length === 0) {
      throw new InvariantViolationException(
        'S-05',
        'No eligible published questions match the simulation criteria.'
      );
    }

    // 8. Randomization or slice
    const selected = [...pool];
    if (criteria.randomize) {
      const rng = criteria.seed ? createSeededRandom(criteria.seed) : Math.random;
      for (let i = selected.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [selected[i], selected[j]] = [selected[j], selected[i]];
      }
    }

    return selected.slice(0, criteria.requestedCount);
  }
}
