import {
  IQuestionRepository,
  QuestionThematicFilter,
} from '../../domain/question/IQuestionRepository';
import { Question } from '../../domain/question/Question';
import { QuestionSnapshot } from '../../domain/question/QuestionSnapshot';
import { SnapshotableRepository } from '../db/InMemoryUnitOfWork';

interface RepositorySnapshotData {
  items: Map<string, Question>;
  historicalSnapshots: Map<string, QuestionSnapshot>;
}

export class InMemoryQuestionRepository implements IQuestionRepository, SnapshotableRepository {
  private items: Map<string, Question> = new Map();
  private historicalSnapshots: Map<string, QuestionSnapshot> = new Map();

  /**
   * Deep-clones a Question aggregate instance using Question.reconstitute().
   * Ensures mutated references during an uncommitted transaction never taint snapshots.
   */
  private cloneQuestion(q: Question): Question {
    return Question.reconstitute({
      id: q.id,
      version: q.version,
      statement: q.statement,
      statementFormat: q.statementFormat,
      content: q.content,
      difficulty: q.difficulty,
      classifications: [...q.classifications],
      status: q.status,
      originKind: q.originKind,
      explanation: q.explanation,
      tags: [...q.tags],
      lifecycle: q.lifecycle,
      syncMetadata: q.syncMetadata,
      createdAt: q.createdAt,
    });
  }

  public createSnapshot(): unknown {
    const clonedItems = new Map<string, Question>();
    for (const [id, q] of this.items.entries()) {
      clonedItems.set(id, this.cloneQuestion(q));
    }

    const data: RepositorySnapshotData = {
      items: clonedItems,
      historicalSnapshots: new Map(this.historicalSnapshots),
    };
    return data;
  }

  public restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as RepositorySnapshotData;
    const restoredItems = new Map<string, Question>();
    for (const [id, q] of data.items.entries()) {
      restoredItems.set(id, this.cloneQuestion(q));
    }
    this.items = restoredItems;
    this.historicalSnapshots = new Map(data.historicalSnapshots);
  }

  public async save(question: Question, _txId?: string | null): Promise<void> {
    this.items.set(question.id, question);
    // Also record current snapshot in history
    const key = `${question.id}:v${question.version}`;
    this.historicalSnapshots.set(key, question.toSnapshot());
  }

  public async findById(id: string): Promise<Question | null> {
    return this.items.get(id) ?? null;
  }

  public async findByFilter(filter?: QuestionThematicFilter): Promise<Question[]> {
    let list = Array.from(this.items.values());

    if (!filter) {
      return list.filter((q) => q.lifecycle.isActive());
    }

    if (!filter.includeTrashed) {
      list = list.filter((q) => q.lifecycle.isActive());
    }

    if (filter.onlyEligibleForSimulation) {
      list = list.filter((q) => q.isEligibleForSimulation());
    }

    if (filter.publicationStatuses && filter.publicationStatuses.length > 0) {
      const statuses = new Set(filter.publicationStatuses);
      list = list.filter((q) => statuses.has(q.publicationStatus));
    }

    if (filter.difficulties && filter.difficulties.length > 0) {
      const diffs = new Set(filter.difficulties);
      list = list.filter((q) => diffs.has(q.difficultyLevel));
    }

    if (filter.questionTypes && filter.questionTypes.length > 0) {
      const types = new Set(filter.questionTypes);
      list = list.filter((q) => types.has(q.content.questionType));
    }

    if (filter.disciplineIds && filter.disciplineIds.length > 0) {
      const discSet = new Set(filter.disciplineIds);
      list = list.filter((q) => q.classifications.some((c) => discSet.has(c.disciplineId)));
    }

    if (filter.subjectIds && filter.subjectIds.length > 0) {
      const subjSet = new Set(filter.subjectIds);
      list = list.filter((q) =>
        q.classifications.some((c) => c.subjectId !== null && subjSet.has(c.subjectId))
      );
    }

    if (filter.subtopicIds && filter.subtopicIds.length > 0) {
      const subtopicSet = new Set(filter.subtopicIds);
      list = list.filter((q) =>
        q.classifications.some((c) => c.subtopicId !== null && subtopicSet.has(c.subtopicId))
      );
    }

    if (filter.nodeRefs && filter.nodeRefs.length > 0) {
      list = list.filter((q) =>
        q.classifications.some((c) =>
          filter.nodeRefs!.some((ref) => {
            if (ref.kind === 'discipline') return c.disciplineId === ref.id;
            if (ref.kind === 'subject') return c.subjectId === ref.id;
            if (ref.kind === 'subtopic') return c.subtopicId === ref.id;
            return false;
          })
        )
      );
    }

    if (filter.offset !== undefined && filter.offset > 0) {
      list = list.slice(filter.offset);
    }

    if (filter.limit !== undefined && filter.limit > 0) {
      list = list.slice(0, filter.limit);
    }

    return list;
  }

  public async countByFilter(filter?: QuestionThematicFilter): Promise<number> {
    const list = await this.findByFilter({
      ...filter,
      offset: undefined,
      limit: undefined,
    });
    return list.length;
  }

  public async delete(id: string, _txId?: string | null): Promise<void> {
    this.items.delete(id);
  }

  public async findSnapshotByIdAndVersion(
    id: string,
    version?: number
  ): Promise<QuestionSnapshot | null> {
    if (version !== undefined) {
      const key = `${id}:v${version}`;
      const snap = this.historicalSnapshots.get(key);
      if (snap) return snap;
    }

    const question = this.items.get(id);
    if (!question) return null;

    if (version !== undefined && question.version !== version) {
      return null;
    }

    return question.toSnapshot();
  }

  public async saveSnapshot(snapshot: QuestionSnapshot, _txId?: string | null): Promise<void> {
    const key = `${snapshot.questionId}:v${snapshot.version}`;
    this.historicalSnapshots.set(key, snapshot);
  }

  public clear(): void {
    this.items.clear();
    this.historicalSnapshots.clear();
  }
}
