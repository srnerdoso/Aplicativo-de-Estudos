import { ISubjectRepository } from '../../domain/knowledge/ISubjectRepository';
import { Subject } from '../../domain/knowledge/Subject';
import { SnapshotableRepository } from '../db/InMemoryUnitOfWork';

export class InMemorySubjectRepository implements ISubjectRepository, SnapshotableRepository {
  private items: Map<string, Subject> = new Map();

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

  public createSnapshot(): unknown {
    const cloned = new Map<string, Subject>();
    for (const [id, item] of this.items.entries()) {
      cloned.set(id, this.cloneSubject(item));
    }
    return cloned;
  }

  public restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, Subject>;
    const restored = new Map<string, Subject>();
    for (const [id, item] of data.entries()) {
      restored.set(id, this.cloneSubject(item));
    }
    this.items = restored;
  }

  public async save(subject: Subject, _txId?: string | null): Promise<void> {
    this.items.set(subject.id, subject);
  }

  public async findById(id: string): Promise<Subject | null> {
    return this.items.get(id) ?? null;
  }

  public async findByDisciplineId(disciplineId: string, includeTrashed = false): Promise<Subject[]> {
    const list: Subject[] = [];
    for (const item of this.items.values()) {
      if (item.disciplineId === disciplineId && (includeTrashed || item.isActive)) {
        list.push(item);
      }
    }
    return list.sort((a, b) => a.orderIndex - b.orderIndex);
  }

  public async findByName(disciplineId: string, name: string): Promise<Subject | null> {
    const normalized = name.trim().toLowerCase();
    for (const item of this.items.values()) {
      if (
        item.disciplineId === disciplineId &&
        item.name.trim().toLowerCase() === normalized &&
        item.isActive
      ) {
        return item;
      }
    }
    return null;
  }

  public async listAll(includeTrashed = false): Promise<Subject[]> {
    const list: Subject[] = [];
    for (const item of this.items.values()) {
      if (includeTrashed || item.isActive) {
        list.push(item);
      }
    }
    return list.sort((a, b) => a.orderIndex - b.orderIndex);
  }

  public async delete(id: string, _txId?: string | null): Promise<void> {
    this.items.delete(id);
  }

  public async existsById(id: string): Promise<boolean> {
    return this.items.has(id);
  }

  public clear(): void {
    this.items.clear();
  }
}
