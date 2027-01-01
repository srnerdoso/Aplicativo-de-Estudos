import {
  DisciplineId,
  KnowledgeDomainError,
  LifecycleState,
  LifecycleStatus,
  NodeName,
  Subject,
  SubjectId,
  SubjectRepository,
  TrashBatchId,
  createActiveState,
  createTrashedState,
  normalizeNodeName,
} from "../../domain/knowledge";
import { mapIpcError } from "./tauri-discipline-ipc";
import { SubjectIpcClient, SubjectRecord } from "./tauri-subject-ipc";

export function toSubjectRecord(subject: Subject): SubjectRecord {
  const lifecycle = subject.lifecycle;
  return {
    id: subject.id.value,
    disciplineId: subject.disciplineId.value,
    name: subject.name.value,
    status: lifecycle.status,
    trashedAt: lifecycle.status === "trashed" ? lifecycle.trashedAt : null,
    trashBatchId:
      lifecycle.status === "trashed" ? lifecycle.batchId.value : null,
  };
}

export function fromSubjectRecord(record: SubjectRecord): Subject {
  let lifecycle: LifecycleState;
  if (record.status === "active") {
    if (record.trashedAt !== null || record.trashBatchId !== null) {
      throw new KnowledgeDomainError(
        "INVALID_LIFECYCLE_TRANSITION",
        "Active subject record cannot have trashedAt or trashBatchId.",
      );
    }
    lifecycle = createActiveState();
  } else if (record.status === "trashed") {
    lifecycle = createTrashedState(
      record.trashedAt ?? "",
      TrashBatchId.create(record.trashBatchId ?? ""),
    );
  } else {
    throw new KnowledgeDomainError(
      "INVALID_LIFECYCLE_TRANSITION",
      `Invalid lifecycle status: '${String(record.status)}'.`,
    );
  }

  return Subject.rehydrate({
    id: SubjectId.create(record.id),
    disciplineId: DisciplineId.create(record.disciplineId),
    name: NodeName.create(record.name),
    lifecycle,
  });
}

export class TauriSubjectRepository implements SubjectRepository {
  private readonly staged = new Map<string, SubjectRecord>();

  public constructor(private readonly ipc: SubjectIpcClient) {}

  public async findById(id: SubjectId): Promise<Subject | null> {
    const pending = this.staged.get(id.value);
    if (pending !== undefined) {
      return fromSubjectRecord(pending);
    }

    try {
      const record = await this.ipc.getSubjectById(id.value);
      return record === null ? null : fromSubjectRecord(record);
    } catch (error) {
      throw mapIpcError(error);
    }
  }

  public async listByLifecycle(
    status: LifecycleStatus,
    disciplineId?: DisciplineId,
  ): Promise<readonly Subject[]> {
    try {
      const persisted = await this.ipc.listSubjects(
        status,
        disciplineId?.value,
      );
      const merged = new Map<string, SubjectRecord>();
      for (const record of persisted) {
        merged.set(record.id, record);
      }
      for (const [id, pending] of this.staged.entries()) {
        const matchesDiscipline =
          disciplineId === undefined ||
          pending.disciplineId === disciplineId.value;
        if (pending.status === status && matchesDiscipline) {
          merged.set(id, pending);
        } else {
          merged.delete(id);
        }
      }
      return Array.from(merged.values()).map(fromSubjectRecord);
    } catch (error) {
      throw mapIpcError(error);
    }
  }

  public async existsActiveByNormalizedName(
    disciplineId: DisciplineId,
    normalizedName: string,
    excludeId?: SubjectId,
  ): Promise<boolean> {
    const target = normalizeNodeName(normalizedName);
    for (const [id, pending] of this.staged.entries()) {
      if (excludeId !== undefined && id === excludeId.value) {
        continue;
      }
      if (
        pending.disciplineId === disciplineId.value &&
        pending.status === "active" &&
        normalizeNodeName(pending.name) === target
      ) {
        return true;
      }
    }

    try {
      const existsInDb = await this.ipc.existsActiveSubjectByNormalizedName(
        disciplineId.value,
        target,
        excludeId?.value,
      );
      if (!existsInDb) {
        return false;
      }

      if (this.staged.size === 0) {
        return true;
      }

      const activePersisted = await this.ipc.listSubjects(
        "active",
        disciplineId.value,
      );
      for (const record of activePersisted) {
        if (excludeId !== undefined && record.id === excludeId.value) {
          continue;
        }
        const stagedOverride = this.staged.get(record.id);
        const effective = stagedOverride ?? record;
        if (
          effective.disciplineId === disciplineId.value &&
          effective.status === "active" &&
          normalizeNodeName(effective.name) === target
        ) {
          return true;
        }
      }
      return false;
    } catch (error) {
      throw mapIpcError(error);
    }
  }

  public async findByTrashBatchId(
    batchId: TrashBatchId,
  ): Promise<readonly Subject[]> {
    try {
      const persisted = await this.ipc.findSubjectsByTrashBatch(batchId.value);
      const merged = new Map<string, SubjectRecord>();
      for (const record of persisted) {
        merged.set(record.id, record);
      }
      for (const [id, pending] of this.staged.entries()) {
        if (
          pending.status === "trashed" &&
          pending.trashBatchId === batchId.value
        ) {
          merged.set(id, pending);
        } else {
          merged.delete(id);
        }
      }
      return Array.from(merged.values()).map(fromSubjectRecord);
    } catch (error) {
      throw mapIpcError(error);
    }
  }

  public async save(subject: Subject): Promise<void> {
    this.staged.set(subject.id.value, toSubjectRecord(subject));
  }

  public getStagedRecords(): readonly SubjectRecord[] {
    return Array.from(this.staged.values());
  }

  public clearStaged(): void {
    this.staged.clear();
  }
}
