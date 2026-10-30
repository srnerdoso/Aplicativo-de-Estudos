import { Discipline } from './Discipline';

export interface IDisciplineRepository {
  save(discipline: Discipline, txId?: string | null): Promise<void>;
  findById(id: string): Promise<Discipline | null>;
  findByName(name: string): Promise<Discipline | null>;
  listAll(includeTrashed?: boolean): Promise<Discipline[]>;
  delete(id: string, txId?: string | null): Promise<void>;
  existsById(id: string): Promise<boolean>;
}
