import {
  AttemptFilter,
  IAttemptRepository,
} from '../../../domain/simulation/IAttemptRepository';
import { Attempt } from '../../../domain/simulation/Attempt';
import { SnapshotableRepository } from '../../db/InMemoryUnitOfWork';

export class InMemoryAttemptRepository implements IAttemptRepository, SnapshotableRepository {
  private items = new Map<string, Attempt>();

  private cloneAttempt(att: Attempt): Attempt {
    return att.clone();
  }

  public createSnapshot(): unknown {
    const snapshotMap = new Map<string, Attempt>();
    for (const [id, att] of this.items.entries()) {
      snapshotMap.set(id, this.cloneAttempt(att));
    }
    return snapshotMap;
  }

  public restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, Attempt>;
    const restoredMap = new Map<string, Attempt>();
    for (const [id, att] of data.entries()) {
      restoredMap.set(id, this.cloneAttempt(att));
    }
    this.items = restoredMap;
  }

  public async save(attempt: Attempt, _txId?: string | null): Promise<void> {
    this.items.set(attempt.id, this.cloneAttempt(attempt));
  }

  public async findById(id: string, _txId?: string | null): Promise<Attempt | null> {
    const att = this.items.get(id);
    return att ? this.cloneAttempt(att) : null;
  }

  public async findActiveInProgressAttempt(_txId?: string | null): Promise<Attempt | null> {
    for (const att of this.items.values()) {
      if (att.lifecycle.isActive() && att.status === 'in_progress') {
        return this.cloneAttempt(att);
      }
    }
    return null;
  }

  public async findActiveAttempt(_txId?: string | null): Promise<Attempt | null> {
    let foundPaused: Attempt | null = null;
    for (const att of this.items.values()) {
      if (att.lifecycle.isActive()) {
        if (att.status === 'in_progress') {
          return this.cloneAttempt(att);
        }
        if (att.status === 'paused' && !foundPaused) {
          foundPaused = att;
        }
      }
    }
    return foundPaused ? this.cloneAttempt(foundPaused) : null;
  }

  public async findByFilter(
    filter?: AttemptFilter,
    _txId?: string | null
  ): Promise<Attempt[]> {
    let list = Array.from(this.items.values());

    if (!filter?.includeTrashed) {
      list = list.filter((a) => a.lifecycle.isActive());
    }

    if (filter?.simulationId) {
      list = list.filter((a) => a.simulationId === filter.simulationId);
    }

    if (filter?.status) {
      list = list.filter((a) => a.status === filter.status);
    }

    if (filter?.trashBatchId) {
      list = list.filter((a) => a.lifecycle.trashBatchId === filter.trashBatchId);
    }

    if (filter?.sinceDate) {
      const sinceTime = new Date(filter.sinceDate).getTime();
      list = list.filter(
        (a) => new Date(a.finishedAt || a.startedAt).getTime() >= sinceTime
      );
    }

    const offset = filter?.offset ?? 0;
    const limit = filter?.limit ?? list.length;
    return list.slice(offset, offset + limit).map((a) => this.cloneAttempt(a));
  }

  public async findBySimulationId(
    simulationId: string,
    includeTrashed = false,
    _txId?: string | null
  ): Promise<Attempt[]> {
    return this.findByFilter({ simulationId, includeTrashed }, _txId);
  }

  public async listFinishedAttempts(
    options?: { sinceDate?: string; includeTrashed?: boolean },
    _txId?: string | null
  ): Promise<Attempt[]> {
    return this.findByFilter(
      {
        status: 'finished',
        sinceDate: options?.sinceDate,
        includeTrashed: options?.includeTrashed ?? false,
      },
      _txId
    );
  }

  public async delete(id: string, _txId?: string | null): Promise<void> {
    this.items.delete(id);
  }
}
