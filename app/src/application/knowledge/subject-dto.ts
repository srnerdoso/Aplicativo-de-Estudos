import { LifecycleStatus, Subject, isTrashedState } from "../../domain/knowledge";

export interface SubjectDto {
  readonly id: string;
  readonly disciplineId: string;
  readonly name: string;
  readonly status: LifecycleStatus;
  readonly trashedAt: string | null;
  readonly trashBatchId: string | null;
}

export function toSubjectDto(subject: Subject): SubjectDto {
  const lifecycle = subject.lifecycle;
  return {
    id: subject.id.value,
    disciplineId: subject.disciplineId.value,
    name: subject.name.value,
    status: lifecycle.status,
    trashedAt: isTrashedState(lifecycle) ? lifecycle.trashedAt : null,
    trashBatchId: isTrashedState(lifecycle) ? lifecycle.batchId.value : null,
  };
}
