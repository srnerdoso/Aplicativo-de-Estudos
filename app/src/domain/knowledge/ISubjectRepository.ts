import { Subject } from './Subject';

export interface ISubjectRepository {
  save(subject: Subject, txId?: string | null): Promise<void>;
  findById(id: string): Promise<Subject | null>;
  findByDisciplineId(disciplineId: string, includeTrashed?: boolean): Promise<Subject[]>;
  findByName(disciplineId: string, name: string): Promise<Subject | null>;
  listAll(includeTrashed?: boolean): Promise<Subject[]>;
  delete(id: string, txId?: string | null): Promise<void>;
  existsById(id: string): Promise<boolean>;
}
