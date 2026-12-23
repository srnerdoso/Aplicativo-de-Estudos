import { Discipline } from "./Discipline";
import { DisciplineId } from "./discipline-id";
import { LifecycleStatus } from "./lifecycle-state";
import { TrashBatchId } from "./trash-batch-id";

export interface DisciplineRepository {
  findById(id: DisciplineId): Promise<Discipline | null>;
  listByLifecycle(status: LifecycleStatus): Promise<readonly Discipline[]>;
  existsActiveByNormalizedName(
    normalizedName: string,
    excludeId?: DisciplineId,
  ): Promise<boolean>;
  findByTrashBatchId(batchId: TrashBatchId): Promise<readonly Discipline[]>;
  save(discipline: Discipline): Promise<void>;
}
