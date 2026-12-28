import {
  Discipline,
  DisciplineRepository,
  LifecycleStatus,
  isTrashedState,
} from "../../domain/knowledge";
import { DisciplineDto, toDisciplineDto } from "./discipline-dto";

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

function compareActive(a: Discipline, b: Discipline): number {
  return (
    ptBrCollator.compare(a.name.value, b.name.value) ||
    compareIds(a.id.value, b.id.value)
  );
}

function compareTrashed(a: Discipline, b: Discipline): number {
  if (isTrashedState(a.lifecycle) && isTrashedState(b.lifecycle)) {
    const aMs = Date.parse(a.lifecycle.trashedAt);
    const bMs = Date.parse(b.lifecycle.trashedAt);
    if (bMs !== aMs) {
      return bMs - aMs;
    }
  }
  return compareActive(a, b);
}

export interface ListDisciplinesDeps {
  readonly disciplineRepository: DisciplineRepository;
}

export interface ListDisciplinesInput {
  readonly status?: LifecycleStatus;
}

export async function listDisciplines(
  deps: ListDisciplinesDeps,
  input: ListDisciplinesInput = {},
): Promise<readonly DisciplineDto[]> {
  const status = input.status ?? "active";
  const disciplines =
    await deps.disciplineRepository.listByLifecycle(status);
  const comparator = status === "trashed" ? compareTrashed : compareActive;
  return [...disciplines].sort(comparator).map(toDisciplineDto);
}
