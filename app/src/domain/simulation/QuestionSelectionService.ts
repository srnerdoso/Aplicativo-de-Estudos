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

    // 2. Filter by nodeRefs & enforce S-03 / S-04
    const targetDisciplineIds = new Set(criteria.nodeRefs.map((n) => n.disciplineId));
    const targetSubjectIds = new Set(
      criteria.nodeRefs.filter((n) => n.subjectId !== null).map((n) => n.subjectId!)
    );
    const targetSubtopicIds = new Set(
      criteria.nodeRefs.filter((n) => n.subtopicId !== null).map((n) => n.subtopicId!)
    );

    if (!criteria.allowMixedDisciplines && targetDisciplineIds.size > 1) {
      throw new InvariantViolationException(
        'S-03',
        'Cannot mix disciplines when allowMixedDisciplines is false.'
      );
    }

    if (!criteria.allowMixedSubjects && targetSubjectIds.size > 1) {
      throw new InvariantViolationException(
        'S-04',
        'Cannot mix subjects when allowMixedSubjects is false.'
      );
    }

    if (criteria.nodeRefs.length > 0) {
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

    // 5. Enforce S-03 / S-04 single-discipline / single-subject homogeneity on remaining pool
    if (!criteria.allowMixedDisciplines && pool.length > 0) {
      const anchorDisciplineId =
        targetDisciplineIds.size === 1
          ? [...targetDisciplineIds][0]
          : pool[0].classifications[0]?.disciplineId;
      if (anchorDisciplineId) {
        pool = pool.filter((q) =>
          q.classifications.some((c) => c.disciplineId === anchorDisciplineId)
        );
      }
    }

    if (!criteria.allowMixedSubjects && pool.length > 0) {
      const anchorSubjectId =
        targetSubjectIds.size === 1
          ? [...targetSubjectIds][0]
          : pool
              .flatMap((q) => q.classifications)
              .find((c) => c.subjectId !== null)?.subjectId ?? null;
      if (anchorSubjectId !== null) {
        pool = pool.filter((q) =>
          q.classifications.some((c) => c.subjectId === anchorSubjectId)
        );
      }
    }

    // 6. History filters (DS-05: prioritized union when multiple history filters are enabled)
    const useWeakPoints = Boolean(criteria.weakPointsOnly && context?.weakPointNodeIds);
    const usePreviouslyWrong = Boolean(
      criteria.previouslyWrong && context?.previouslyWrongQuestionIds
    );
    const useOnlyUnanswered = Boolean(
      criteria.onlyUnanswered && context?.previouslyAnsweredQuestionIds
    );

    const activeHistoryFilters =
      Number(useWeakPoints) + Number(usePreviouslyWrong) + Number(useOnlyUnanswered);

    if (activeHistoryFilters === 1) {
      if (useWeakPoints) {
        pool = pool.filter((q) =>
          q.classifications.some(
            (c) =>
              context!.weakPointNodeIds!.has(c.disciplineId) ||
              (c.subjectId && context!.weakPointNodeIds!.has(c.subjectId)) ||
              (c.subtopicId && context!.weakPointNodeIds!.has(c.subtopicId))
          )
        );
      } else if (usePreviouslyWrong) {
        pool = pool.filter((q) => context!.previouslyWrongQuestionIds!.has(q.id));
      } else if (useOnlyUnanswered) {
        pool = pool.filter((q) => !context!.previouslyAnsweredQuestionIds!.has(q.id));
      }
    } else if (activeHistoryFilters > 1) {
      const seen = new Set<string>();
      const prioritized: Question[] = [];

      const appendUnique = (items: Question[]) => {
        for (const q of items) {
          if (!seen.has(q.id)) {
            seen.add(q.id);
            prioritized.push(q);
          }
        }
      };

      if (useWeakPoints) {
        appendUnique(
          pool.filter((q) =>
            q.classifications.some(
              (c) =>
                context!.weakPointNodeIds!.has(c.disciplineId) ||
                (c.subjectId && context!.weakPointNodeIds!.has(c.subjectId)) ||
                (c.subtopicId && context!.weakPointNodeIds!.has(c.subtopicId))
            )
          )
        );
      }
      if (usePreviouslyWrong) {
        appendUnique(pool.filter((q) => context!.previouslyWrongQuestionIds!.has(q.id)));
      }
      if (useOnlyUnanswered) {
        appendUnique(pool.filter((q) => !context!.previouslyAnsweredQuestionIds!.has(q.id)));
      }

      pool = prioritized;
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
