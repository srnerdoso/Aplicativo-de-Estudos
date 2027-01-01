import {
  DisciplineId,
  KnowledgeDomainError,
  LifecycleStatus,
  Subject,
  SubjectRepository,
  isTrashedState,
} from "../../domain/knowledge";
import { SubjectDto, toSubjectDto } from "./subject-dto";

const ptBrCollator = new Intl.Collator("pt-BR");

function compareIds(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function compareActive(a: Subject, b: Subject): number {
  return (
    ptBrCollator.compare(a.name.value, b.name.value) ||
    compareIds(a.id.value, b.id.value)
  );
}

function compareTrashed(a: Subject, b: Subject): number {
  if (isTrashedState(a.lifecycle) && isTrashedState(b.lifecycle)) {
    const aMs = Date.parse(a.lifecycle.trashedAt);
    const bMs = Date.parse(b.lifecycle.trashedAt);
    if (bMs !== aMs) {
      return bMs - aMs;
    }
  }
  return compareActive(a, b);
}

export interface ListSubjectsDeps {
  readonly subjectRepository: SubjectRepository;
}

export interface ListSubjectsInput {
  readonly status?: LifecycleStatus;
  readonly disciplineId?: string;
}

export async function listSubjects(
  deps: ListSubjectsDeps,
  input: ListSubjectsInput = {},
): Promise<readonly SubjectDto[]> {
  const status = input.status ?? "active";
  if (status !== "active" && status !== "trashed") {
    throw new KnowledgeDomainError(
      "INVALID_LIFECYCLE_TRANSITION",
      `Invalid lifecycle status: ${String(status)}`,
    );
  }

  const disciplineId =
    input.disciplineId !== undefined
      ? DisciplineId.create(input.disciplineId)
      : undefined;

  const subjects = await deps.subjectRepository.listByLifecycle(
    status,
    disciplineId,
  );
  const comparator = status === "trashed" ? compareTrashed : compareActive;
  return [...subjects].sort(comparator).map(toSubjectDto);
}
