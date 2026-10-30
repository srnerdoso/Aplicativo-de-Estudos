import { Discipline } from '../../domain/knowledge/Discipline';
import { IDisciplineRepository } from '../../domain/knowledge/IDisciplineRepository';
import { SnapshotableRepository } from '../db/InMemoryUnitOfWork';

export class InMemoryDisciplineRepository implements IDisciplineRepository, SnapshotableRepository {
  private items: Map<string, Discipline> = new Map();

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

  public createSnapshot(): unknown {
    const cloned = new Map<string, Discipline>();
    for (const [id, item] of this.items.entries()) {
      cloned.set(id, this.cloneDiscipline(item));
    }
    return cloned;
  }

  public restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, Discipline>;
    const restored = new Map<string, Discipline>();
    for (const [id, item] of data.entries()) {
      restored.set(id, this.cloneDiscipline(item));
    }
    this.items = restored;
  }

  public async save(discipline: Discipline, _txId?: string | null): Promise<void> {
    this.items.set(discipline.id, discipline);
  }

  public async findById(id: string): Promise<Discipline | null> {
    return this.items.get(id) ?? null;
  }

  public async findByName(name: string): Promise<Discipline | null> {
    const normalized = name.trim().toLowerCase();
    for (const item of this.items.values()) {
      if (item.name.trim().toLowerCase() === normalized && item.isActive) {
        return item;
      }
    }
    return null;
  }

  public async listAll(includeTrashed = false): Promise<Discipline[]> {
    const list: Discipline[] = [];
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
