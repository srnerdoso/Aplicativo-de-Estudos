import { ISubtopicRepository } from '../../domain/knowledge/ISubtopicRepository';
import { Subtopic } from '../../domain/knowledge/Subtopic';
import { SnapshotableRepository } from '../db/InMemoryUnitOfWork';

export class InMemorySubtopicRepository implements ISubtopicRepository, SnapshotableRepository {
  private items: Map<string, Subtopic> = new Map();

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

  public createSnapshot(): unknown {
    const cloned = new Map<string, Subtopic>();
    for (const [id, item] of this.items.entries()) {
      cloned.set(id, this.cloneSubtopic(item));
    }
    return cloned;
  }

  public restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, Subtopic>;
    const restored = new Map<string, Subtopic>();
    for (const [id, item] of data.entries()) {
      restored.set(id, this.cloneSubtopic(item));
    }
    this.items = restored;
  }

  public async save(subtopic: Subtopic, _txId?: string | null): Promise<void> {
    this.items.set(subtopic.id, subtopic);
  }

  public async findById(id: string): Promise<Subtopic | null> {
    return this.items.get(id) ?? null;
  }

  public async findBySubjectId(subjectId: string, includeTrashed = false): Promise<Subtopic[]> {
    const list: Subtopic[] = [];
    for (const item of this.items.values()) {
      if (item.subjectId === subjectId && (includeTrashed || item.isActive)) {
        list.push(item);
      }
    }
    return list.sort((a, b) => a.orderIndex - b.orderIndex);
  }

  public async findByParentSubtopicId(
    parentSubtopicId: string,
    includeTrashed = false
  ): Promise<Subtopic[]> {
    const list: Subtopic[] = [];
    for (const item of this.items.values()) {
      if (item.parentSubtopicId === parentSubtopicId && (includeTrashed || item.isActive)) {
        list.push(item);
      }
    }
    return list.sort((a, b) => a.orderIndex - b.orderIndex);
  }

  public async findByName(
    subjectId: string,
    parentSubtopicId: string | null,
    name: string
  ): Promise<Subtopic | null> {
    const normalized = name.trim().toLowerCase();
    for (const item of this.items.values()) {
      if (
        item.subjectId === subjectId &&
        item.parentSubtopicId === parentSubtopicId &&
        item.name.trim().toLowerCase() === normalized &&
        item.isActive
      ) {
        return item;
      }
    }
    return null;
  }

  public async listAll(includeTrashed = false): Promise<Subtopic[]> {
    const list: Subtopic[] = [];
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
