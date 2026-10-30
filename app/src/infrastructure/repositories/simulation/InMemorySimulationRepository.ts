import {
  ISimulationRepository,
  SimulationFilter,
} from '../../../domain/simulation/ISimulationRepository';
import { Simulation } from '../../../domain/simulation/Simulation';
import { SnapshotableRepository } from '../../db/InMemoryUnitOfWork';

export class InMemorySimulationRepository
  implements ISimulationRepository, SnapshotableRepository
{
  private items = new Map<string, Simulation>();

  private cloneSimulation(sim: Simulation): Simulation {
    return sim.clone();
  }

  public createSnapshot(): unknown {
    const snapshotMap = new Map<string, Simulation>();
    for (const [id, sim] of this.items.entries()) {
      snapshotMap.set(id, this.cloneSimulation(sim));
    }
    return snapshotMap;
  }

  public restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, Simulation>;
    const restoredMap = new Map<string, Simulation>();
    for (const [id, sim] of data.entries()) {
      restoredMap.set(id, this.cloneSimulation(sim));
    }
    this.items = restoredMap;
  }

  public async save(simulation: Simulation, _txId?: string | null): Promise<void> {
    this.items.set(simulation.id, this.cloneSimulation(simulation));
  }

  public async findById(id: string, _txId?: string | null): Promise<Simulation | null> {
    const sim = this.items.get(id);
    return sim ? this.cloneSimulation(sim) : null;
  }

  public async findByFilter(
    filter?: SimulationFilter,
    _txId?: string | null
  ): Promise<Simulation[]> {
    let list = Array.from(this.items.values());

    if (!filter?.includeTrashed) {
      list = list.filter((s) => s.lifecycle.isActive());
    }

    if (filter?.mode) {
      list = list.filter((s) => s.mode === filter.mode);
    }

    if (filter?.trashBatchId) {
      list = list.filter((s) => s.lifecycle.trashBatchId === filter.trashBatchId);
    }

    const offset = filter?.offset ?? 0;
    const limit = filter?.limit ?? list.length;
    return list.slice(offset, offset + limit).map((s) => this.cloneSimulation(s));
  }

  public async listAll(
    includeTrashed = false,
    _txId?: string | null
  ): Promise<Simulation[]> {
    return this.findByFilter({ includeTrashed }, _txId);
  }

  public async delete(id: string, _txId?: string | null): Promise<void> {
    this.items.delete(id);
  }
}
