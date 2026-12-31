import { DisciplineId } from "./discipline-id";
import { LifecycleStatus } from "./lifecycle-state";
import { Subject } from "./Subject";
import { SubjectId } from "./subject-id";
import { TrashBatchId } from "./trash-batch-id";

export interface SubjectRepository {
  findById(id: SubjectId): Promise<Subject | null>;
  listByLifecycle(
    status: LifecycleStatus,
    disciplineId?: DisciplineId,
  ): Promise<readonly Subject[]>;
  existsActiveByNormalizedName(
    disciplineId: DisciplineId,
    normalizedName: string,
    excludeId?: SubjectId,
  ): Promise<boolean>;
  findByTrashBatchId(batchId: TrashBatchId): Promise<readonly Subject[]>;
  save(subject: Subject): Promise<void>;
}
