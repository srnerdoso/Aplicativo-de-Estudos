import { Discipline } from '../../domain/knowledge/Discipline';
import { IKnowledgeRepository } from '../../domain/knowledge/IKnowledgeRepository';
import { Subject } from '../../domain/knowledge/Subject';
import { Subtopic } from '../../domain/knowledge/Subtopic';
import { SqliteDisciplineRepository } from './SqliteDisciplineRepository';
import { SqliteSubjectRepository } from './SqliteSubjectRepository';
import { SqliteSubtopicRepository } from './SqliteSubtopicRepository';

export class SqliteKnowledgeRepository implements IKnowledgeRepository {
  constructor(
    private readonly disciplineRepo: SqliteDisciplineRepository,
    private readonly subjectRepo: SqliteSubjectRepository,
    private readonly subtopicRepo: SqliteSubtopicRepository,
  ) {}

  public async findDisciplineById(id: string): Promise<Discipline | null> {
    return this.disciplineRepo.findById(id);
  }

  public async saveDiscipline(discipline: Discipline, txId?: string | null): Promise<void> {
    await this.disciplineRepo.save(discipline, txId);
  }

  public async listDisciplines(includeTrashed = false): Promise<Discipline[]> {
    return this.disciplineRepo.listAll(includeTrashed);
  }

  public async deleteDiscipline(id: string, txId?: string | null): Promise<void> {
    await this.disciplineRepo.delete(id, txId);
  }

  public async findSubjectById(id: string): Promise<Subject | null> {
    return this.subjectRepo.findById(id);
  }

  public async saveSubject(subject: Subject, txId?: string | null): Promise<void> {
    await this.subjectRepo.save(subject, txId);
  }

  public async listSubjectsByDiscipline(disciplineId: string, includeTrashed = false): Promise<Subject[]> {
    return this.subjectRepo.findByDisciplineId(disciplineId, includeTrashed);
  }

  public async listSubjects(includeTrashed = false): Promise<Subject[]> {
    return this.subjectRepo.listAll(includeTrashed);
  }

  public async deleteSubject(id: string, txId?: string | null): Promise<void> {
    await this.subjectRepo.delete(id, txId);
  }

  public async findSubtopicById(id: string): Promise<Subtopic | null> {
    return this.subtopicRepo.findById(id);
  }

  public async saveSubtopic(subtopic: Subtopic, txId?: string | null): Promise<void> {
    await this.subtopicRepo.save(subtopic, txId);
  }

  public async listSubtopicsBySubject(subjectId: string, includeTrashed = false): Promise<Subtopic[]> {
    return this.subtopicRepo.findBySubjectId(subjectId, includeTrashed);
  }

  public async listSubtopics(includeTrashed = false): Promise<Subtopic[]> {
    return this.subtopicRepo.listAll(includeTrashed);
  }

  public async deleteSubtopic(id: string, txId?: string | null): Promise<void> {
    await this.subtopicRepo.delete(id, txId);
  }
}
