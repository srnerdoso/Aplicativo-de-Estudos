import { DifficultyLevelType } from '../shared/DifficultyLevel';
import { KnowledgeNodeRef } from '../shared/KnowledgeNodeRef';
import { Question } from './Question';
import { QuestionSnapshot, QuestionType } from './QuestionSnapshot';

export interface QuestionThematicFilter {
  readonly nodeRefs?: ReadonlyArray<KnowledgeNodeRef>;
  readonly disciplineIds?: ReadonlyArray<string>;
  readonly subjectIds?: ReadonlyArray<string>;
  readonly subtopicIds?: ReadonlyArray<string>;
  readonly difficulties?: ReadonlyArray<DifficultyLevelType>;
  readonly questionTypes?: ReadonlyArray<QuestionType>;
  readonly publicationStatuses?: ReadonlyArray<'draft' | 'published'>;
  readonly onlyEligibleForSimulation?: boolean;
  readonly includeTrashed?: boolean;
  readonly limit?: number;
  readonly offset?: number;
}

export interface IQuestionRepository {
  save(question: Question, txId?: string | null): Promise<void>;
  findById(id: string, txId?: string | null): Promise<Question | null>;
  findByFilter(filter?: QuestionThematicFilter): Promise<Question[]>;
  countByFilter(filter?: QuestionThematicFilter): Promise<number>;
  delete(id: string, txId?: string | null): Promise<void>;
  findSnapshotByIdAndVersion(id: string, version?: number): Promise<QuestionSnapshot | null>;
  saveSnapshot(snapshot: QuestionSnapshot, txId?: string | null): Promise<void>;
}
