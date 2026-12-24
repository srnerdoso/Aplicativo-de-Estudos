import {
  Discipline,
  DisciplineId,
  DisciplineRepository,
  LifecycleStatus,
  NodeName,
  TrashBatchId,
  createActiveState,
  createTrashedState,
} from "../../domain/knowledge";
import {
  DisciplineIpcClient,
  DisciplineRecord,
  mapIpcError,
} from "./tauri-discipline-ipc";

export function toDisciplineRecord(discipline: Discipline): DisciplineRecord {
  const lifecycle = discipline.lifecycle;
  return {
    id: discipline.id.value,
    name: discipline.name.value,
    status: lifecycle.status,
    trashedAt: lifecycle.status === "trashed" ? lifecycle.trashedAt : null,
    trashBatchId:
      lifecycle.status === "trashed" ? lifecycle.batchId.value : null,
  };
}

export function fromDisciplineRecord(record: DisciplineRecord): Discipline {
  const lifecycle =
    record.status === "trashed"
      ? createTrashedState(
          record.trashedAt ?? "",
          TrashBatchId.create(record.trashBatchId ?? ""),
        )
      : createActiveState();

  return Discipline.rehydrate({
    id: DisciplineId.create(record.id),
    name: NodeName.create(record.name),
    lifecycle,
  });
}

function normalizeName(name: string): string {
  return name.trim().normalize("NFC").toLowerCase();
}

export class TauriDisciplineRepository implements DisciplineRepository {
  private readonly staged = new Map<string, DisciplineRecord>();

  public constructor(private readonly ipc: DisciplineIpcClient) {}

  public async findById(id: DisciplineId): Promise<Discipline | null> {
    const pending = this.staged.get(id.value);
    if (pending !== undefined) {
      return fromDisciplineRecord(pending);
    }

    try {
      const record = await this.ipc.getDisciplineById(id.value);
      return record === null ? null : fromDisciplineRecord(record);
    } catch (error) {
      throw mapIpcError(error);
    }
  }

  public async listByLifecycle(
    status: LifecycleStatus,
  ): Promise<readonly Discipline[]> {
    try {
      const persisted = await this.ipc.listDisciplines(status);
      const merged = new Map<string, DisciplineRecord>();
      for (const record of persisted) {
        merged.set(record.id, record);
      }
      for (const [id, pending] of this.staged.entries()) {
        if (pending.status === status) {
          merged.set(id, pending);
        } else {
          merged.delete(id);
        }
      }
      return Array.from(merged.values()).map(fromDisciplineRecord);
    } catch (error) {
      throw mapIpcError(error);
    }
  }

  public async existsActiveByNormalizedName(
    normalizedName: string,
    excludeId?: DisciplineId,
  ): Promise<boolean> {
    const target = normalizeName(normalizedName);
    for (const [id, pending] of this.staged.entries()) {
      if (excludeId !== undefined && id === excludeId.value) {
        continue;
      }
      if (pending.status === "active" && normalizeName(pending.name) === target) {
        return true;
      }
    }

    try {
      const existsInDb = await this.ipc.existsActiveDisciplineName(
        target,
        excludeId?.value,
      );
      if (!existsInDb) {
        return false;
      }

      if (this.staged.size === 0) {
        return true;
      }

      // Check whether any persisted match was overridden by a staged update.
      const activePersisted = await this.ipc.listDisciplines("active");
      for (const record of activePersisted) {
        if (excludeId !== undefined && record.id === excludeId.value) {
          continue;
        }
        const stagedOverride = this.staged.get(record.id);
        const effective = stagedOverride ?? record;
        if (
          effective.status === "active" &&
          normalizeName(effective.name) === target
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
  ): Promise<readonly Discipline[]> {
    try {
      const persisted = await this.ipc.findDisciplinesByTrashBatch(
        batchId.value,
      );
      const merged = new Map<string, DisciplineRecord>();
      for (const record of persisted) {
        merged.set(record.id, record);
      }
      for (const [id, pending] of this.staged.entries()) {
        if (pending.trashBatchId === batchId.value) {
          merged.set(id, pending);
        } else {
          merged.delete(id);
        }
      }
      return Array.from(merged.values()).map(fromDisciplineRecord);
    } catch (error) {
      throw mapIpcError(error);
    }
  }

  public async save(discipline: Discipline): Promise<void> {
    this.staged.set(discipline.id.value, toDisciplineRecord(discipline));
  }

  public getStagedRecords(): readonly DisciplineRecord[] {
    return Array.from(this.staged.values());
  }

  public clearStaged(): void {
    this.staged.clear();
  }
}
