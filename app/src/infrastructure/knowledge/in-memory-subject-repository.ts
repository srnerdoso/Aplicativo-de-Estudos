import {
  DisciplineId,
  LifecycleStatus,
  Subject,
  SubjectId,
  SubjectRepository,
  TrashBatchId,
  normalizeNodeName,
} from "../../domain/knowledge";
import { SubjectRecord } from "./tauri-subject-ipc";
import { fromSubjectRecord, toSubjectRecord } from "./tauri-subject-repository";

export class InMemorySubjectRepository implements SubjectRepository {
  private readonly records = new Map<string, SubjectRecord>();

  public async findById(id: SubjectId): Promise<Subject | null> {
    const record = this.records.get(id.value);
    return record === undefined ? null : fromSubjectRecord(record);
  }

  public async listByLifecycle(
    status: LifecycleStatus,
    disciplineId?: DisciplineId,
  ): Promise<readonly Subject[]> {
    const result: Subject[] = [];
    for (const record of this.records.values()) {
      if (record.status !== status) {
        continue;
      }
      if (
        disciplineId !== undefined &&
        record.disciplineId !== disciplineId.value
      ) {
        continue;
      }
      result.push(fromSubjectRecord(record));
    }
    return result;
  }

  public async existsActiveByNormalizedName(
    disciplineId: DisciplineId,
    normalizedName: string,
    excludeId?: SubjectId,
  ): Promise<boolean> {
    const target = normalizeNodeName(normalizedName);
    for (const record of this.records.values()) {
      if (excludeId !== undefined && record.id === excludeId.value) {
        continue;
      }
      if (
        record.disciplineId === disciplineId.value &&
        record.status === "active" &&
        normalizeNodeName(record.name) === target
      ) {
        return true;
      }
    }
    return false;
  }

  public async findByTrashBatchId(
    batchId: TrashBatchId,
  ): Promise<readonly Subject[]> {
    const result: Subject[] = [];
    for (const record of this.records.values()) {
      if (
        record.status === "trashed" &&
        record.trashBatchId === batchId.value
      ) {
        result.push(fromSubjectRecord(record));
      }
    }
    return result;
  }

  public async save(subject: Subject): Promise<void> {
    this.records.set(subject.id.value, toSubjectRecord(subject));
  }

  public clear(): void {
    this.records.clear();
  }
}
