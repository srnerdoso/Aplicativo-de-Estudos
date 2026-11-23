import { Discipline } from '../../domain/knowledge/Discipline';
import { Subject } from '../../domain/knowledge/Subject';
import { Subtopic } from '../../domain/knowledge/Subtopic';
import { IKnowledgeRepository } from '../../domain/knowledge/IKnowledgeRepository';
import { IDisciplineRepository } from '../../domain/knowledge/IDisciplineRepository';
import { ISubjectRepository } from '../../domain/knowledge/ISubjectRepository';
import { ISubtopicRepository } from '../../domain/knowledge/ISubtopicRepository';
import { SnapshotableRepository } from '../db/InMemoryUnitOfWork';

export class InMemoryKnowledgeRepository
  implements
    IKnowledgeRepository,
    IDisciplineRepository,
    ISubjectRepository,
    ISubtopicRepository,
    SnapshotableRepository
{
  private disciplines: Map<string, Discipline> = new Map();
  private subjects: Map<string, Subject> = new Map();
  private subtopics: Map<string, Subtopic> = new Map();

  private cloneDiscipline(d: Discipline): Discipline {
    return Discipline.reconstitute({
      id: d.id,
      name: d.name,
      code: d.code,
      orderIndex: d.orderIndex,
      description: d.description,
      prerequisiteIds: [...d.prerequisiteIds],
      lifecycle: d.lifecycle,
      syncMetadata: d.syncMetadata,
      createdAt: d.createdAt,
    });
  }

  private cloneSubject(s: Subject): Subject {
    return Subject.reconstitute({
      id: s.id,
      disciplineId: s.disciplineId,
      name: s.name,
      code: s.code,
      orderIndex: s.orderIndex,
      description: s.description,
      prerequisiteIds: [...s.prerequisiteIds],
      lifecycle: s.lifecycle,
      syncMetadata: s.syncMetadata,
      createdAt: s.createdAt,
    });
  }

  private cloneSubtopic(st: Subtopic): Subtopic {
    return Subtopic.reconstitute({
      id: st.id,
      subjectId: st.subjectId,
      parentSubtopicId: st.parentSubtopicId,
      name: st.name,
      code: st.code,
      orderIndex: st.orderIndex,
      description: st.description,
      prerequisiteIds: [...st.prerequisiteIds],
      lifecycle: st.lifecycle,
      syncMetadata: st.syncMetadata,
      createdAt: st.createdAt,
    });
  }

  public async deleteDiscipline(id: string, _txId?: string | null): Promise<void> {
    this.disciplines.delete(id);
  }

  public async deleteSubject(id: string, _txId?: string | null): Promise<void> {
    this.subjects.delete(id);
  }

  public async deleteSubtopic(id: string, _txId?: string | null): Promise<void> {
    this.subtopics.delete(id);
  }

  public createSnapshot(): unknown {
    const dMap = new Map<string, Discipline>();
    for (const [id, d] of this.disciplines.entries()) {
      dMap.set(id, this.cloneDiscipline(d));
    }
    const sMap = new Map<string, Subject>();
    for (const [id, s] of this.subjects.entries()) {
      sMap.set(id, this.cloneSubject(s));
    }
    const stMap = new Map<string, Subtopic>();
    for (const [id, st] of this.subtopics.entries()) {
      stMap.set(id, this.cloneSubtopic(st));
    }
    return { disciplines: dMap, subjects: sMap, subtopics: stMap };
  }

  public restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as {
      disciplines: Map<string, Discipline>;
      subjects: Map<string, Subject>;
      subtopics: Map<string, Subtopic>;
    };
    const dMap = new Map<string, Discipline>();
    for (const [id, d] of data.disciplines.entries()) {
      dMap.set(id, this.cloneDiscipline(d));
    }
    const sMap = new Map<string, Subject>();
    for (const [id, s] of data.subjects.entries()) {
      sMap.set(id, this.cloneSubject(s));
    }
    const stMap = new Map<string, Subtopic>();
    for (const [id, st] of data.subtopics.entries()) {
      stMap.set(id, this.cloneSubtopic(st));
    }
    this.disciplines = dMap;
    this.subjects = sMap;
    this.subtopics = stMap;
  }

  // --- Discipline Methods ---
  public async findDisciplineById(id: string): Promise<Discipline | null> {
    const d = this.disciplines.get(id);
    return d ? this.cloneDiscipline(d) : null;
  }

  public async saveDiscipline(discipline: Discipline, _txId?: string | null): Promise<void> {
    this.disciplines.set(discipline.id, this.cloneDiscipline(discipline));
  }

  public async listDisciplines(includeTrashed = false): Promise<Discipline[]> {
    return [...this.disciplines.values()]
      .filter((d) => includeTrashed || d.isActive)
      .map((d) => this.cloneDiscipline(d));
  }

  // --- Subject Methods ---
  public async findSubjectById(id: string): Promise<Subject | null> {
    const s = this.subjects.get(id);
    return s ? this.cloneSubject(s) : null;
  }

  public async saveSubject(subject: Subject, _txId?: string | null): Promise<void> {
    this.subjects.set(subject.id, this.cloneSubject(subject));
  }

  public async listSubjectsByDiscipline(
    disciplineId: string,
    includeTrashed = false,
  ): Promise<Subject[]> {
    return [...this.subjects.values()]
      .filter((s) => s.disciplineId === disciplineId && (includeTrashed || s.isActive))
      .map((s) => this.cloneSubject(s));
  }

  public async listSubjects(includeTrashed = false): Promise<Subject[]> {
    return [...this.subjects.values()]
      .filter((s) => includeTrashed || s.isActive)
      .map((s) => this.cloneSubject(s));
  }

  // --- Subtopic Methods ---
  public async findSubtopicById(id: string): Promise<Subtopic | null> {
    const st = this.subtopics.get(id);
    return st ? this.cloneSubtopic(st) : null;
  }

  public async saveSubtopic(subtopic: Subtopic, _txId?: string | null): Promise<void> {
    this.subtopics.set(subtopic.id, this.cloneSubtopic(subtopic));
  }

  public async listSubtopicsBySubject(
    subjectId: string,
    includeTrashed = false,
  ): Promise<Subtopic[]> {
    return [...this.subtopics.values()]
      .filter((st) => st.subjectId === subjectId && (includeTrashed || st.isActive))
      .map((st) => this.cloneSubtopic(st));
  }

  public async listSubtopics(includeTrashed = false): Promise<Subtopic[]> {
    return [...this.subtopics.values()]
      .filter((st) => includeTrashed || st.isActive)
      .map((st) => this.cloneSubtopic(st));
  }

  // --- Interface Compatibility with IDisciplineRepository ---
  async save(entity: Discipline | Subject | Subtopic, txId?: string | null): Promise<void> {
    if (entity instanceof Discipline) {
      await this.saveDiscipline(entity, txId);
    } else if (entity instanceof Subject) {
      await this.saveSubject(entity, txId);
    } else if (entity instanceof Subtopic) {
      await this.saveSubtopic(entity, txId);
    }
  }

  async findById(id: string): Promise<any> {
    return (
      (await this.findDisciplineById(id)) ??
      (await this.findSubjectById(id)) ??
      (await this.findSubtopicById(id))
    );
  }

  async findByName(arg1: string, arg2?: string | null, arg3?: string): Promise<any> {
    if (typeof arg3 === 'string') {
      // Subtopic findByName(subjectId, parentSubtopicId, name)
      for (const st of this.subtopics.values()) {
        if (
          st.subjectId === arg1 &&
          st.parentSubtopicId === arg2 &&
          st.name.trim().toLowerCase() === arg3.trim().toLowerCase() &&
          st.isActive
        ) {
          return this.cloneSubtopic(st);
        }
      }
      return null;
    }
    if (typeof arg2 === 'string') {
      // Subject findByName(disciplineId, name)
      for (const s of this.subjects.values()) {
        if (
          s.disciplineId === arg1 &&
          s.name.trim().toLowerCase() === arg2.trim().toLowerCase() &&
          s.isActive
        ) {
          return this.cloneSubject(s);
        }
      }
      return null;
    }
    // Discipline findByName(name)
    for (const d of this.disciplines.values()) {
      if (d.name.trim().toLowerCase() === arg1.trim().toLowerCase() && d.isActive) {
        return this.cloneDiscipline(d);
      }
    }
    return null;
  }

  async listAll(includeTrashed = false): Promise<any[]> {
    return this.listDisciplines(includeTrashed);
  }

  async delete(id: string): Promise<void> {
    this.disciplines.delete(id);
    this.subjects.delete(id);
    this.subtopics.delete(id);
  }

  async existsById(id: string): Promise<boolean> {
    return this.disciplines.has(id) || this.subjects.has(id) || this.subtopics.has(id);
  }

  async findByDisciplineId(disciplineId: string, includeTrashed = false): Promise<Subject[]> {
    return this.listSubjectsByDiscipline(disciplineId, includeTrashed);
  }

  async findBySubjectId(subjectId: string, includeTrashed = false): Promise<Subtopic[]> {
    return this.listSubtopicsBySubject(subjectId, includeTrashed);
  }

  async findByParentSubtopicId(
    parentSubtopicId: string,
    includeTrashed = false,
  ): Promise<Subtopic[]> {
    return [...this.subtopics.values()]
      .filter((st) => st.parentSubtopicId === parentSubtopicId && (includeTrashed || st.isActive))
      .map((st) => this.cloneSubtopic(st));
  }
}
