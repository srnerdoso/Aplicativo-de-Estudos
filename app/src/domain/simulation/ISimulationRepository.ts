import { Simulation, SimulationMode } from './Simulation';

export interface SimulationFilter {
  readonly mode?: SimulationMode;
  readonly includeTrashed?: boolean;
  readonly trashBatchId?: string;
  readonly offset?: number;
  readonly limit?: number;
}

export interface ISimulationRepository {
  save(simulation: Simulation, txId?: string | null): Promise<void>;
  findById(id: string, txId?: string | null): Promise<Simulation | null>;
  findByFilter(filter?: SimulationFilter, txId?: string | null): Promise<Simulation[]>;
  listAll(includeTrashed?: boolean, txId?: string | null): Promise<Simulation[]>;
  delete(id: string, txId?: string | null): Promise<void>;
}
