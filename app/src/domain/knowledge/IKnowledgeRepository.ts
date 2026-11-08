import { Discipline } from './Discipline';
import { Subject } from './Subject';
import { Subtopic } from './Subtopic';

export interface IKnowledgeRepository {
  findDisciplineById(id: string): Promise<Discipline | null>;
  saveDiscipline(discipline: Discipline, txId?: string | null): Promise<void>;
  listDisciplines(includeTrashed?: boolean): Promise<Discipline[]>;

  findSubjectById(id: string): Promise<Subject | null>;
  saveSubject(subject: Subject, txId?: string | null): Promise<void>;
  listSubjectsByDiscipline(disciplineId: string, includeTrashed?: boolean): Promise<Subject[]>;
  listSubjects(includeTrashed?: boolean): Promise<Subject[]>;

  findSubtopicById(id: string): Promise<Subtopic | null>;
  saveSubtopic(subtopic: Subtopic, txId?: string | null): Promise<void>;
  listSubtopicsBySubject(subjectId: string, includeTrashed?: boolean): Promise<Subtopic[]>;
  listSubtopics(includeTrashed?: boolean): Promise<Subtopic[]>;
}
