import { Attempt, AttemptStatus } from './Attempt';

export interface AttemptFilter {
  readonly simulationId?: string;
  readonly status?: AttemptStatus;
  readonly includeTrashed?: boolean;
  readonly trashBatchId?: string;
  readonly sinceDate?: string;
  readonly offset?: number;
  readonly limit?: number;
}

export interface IAttemptRepository {
  save(attempt: Attempt, txId?: string | null): Promise<void>;
  findById(id: string, txId?: string | null): Promise<Attempt | null>;
  findActiveAttempt(txId?: string | null): Promise<Attempt | null>;
  findActiveInProgressAttempt(txId?: string | null): Promise<Attempt | null>;
  findByFilter(filter?: AttemptFilter, txId?: string | null): Promise<Attempt[]>;
  findBySimulationId(
    simulationId: string,
    includeTrashed?: boolean,
    txId?: string | null
  ): Promise<Attempt[]>;
  listFinishedAttempts(
    options?: { sinceDate?: string; includeTrashed?: boolean },
    txId?: string | null
  ): Promise<Attempt[]>;
  delete(id: string, txId?: string | null): Promise<void>;
}
