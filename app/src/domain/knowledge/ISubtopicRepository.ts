import { Subtopic } from './Subtopic';

export interface ISubtopicRepository {
  save(subtopic: Subtopic, txId?: string | null): Promise<void>;
  findById(id: string): Promise<Subtopic | null>;
  findBySubjectId(subjectId: string, includeTrashed?: boolean): Promise<Subtopic[]>;
  findByParentSubtopicId(parentSubtopicId: string, includeTrashed?: boolean): Promise<Subtopic[]>;
  findByName(
    subjectId: string,
    parentSubtopicId: string | null,
    name: string
  ): Promise<Subtopic | null>;
  listAll(includeTrashed?: boolean): Promise<Subtopic[]>;
  delete(id: string, txId?: string | null): Promise<void>;
  existsById(id: string): Promise<boolean>;
}
