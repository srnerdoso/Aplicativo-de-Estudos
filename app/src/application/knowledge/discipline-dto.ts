import { Discipline, LifecycleStatus } from "../../domain/knowledge";

export interface DisciplineDto {
  readonly id: string;
  readonly name: string;
  readonly status: LifecycleStatus;
  readonly trashedAt: string | null;
  readonly trashBatchId: string | null;
}

export function toDisciplineDto(discipline: Discipline): DisciplineDto {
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
