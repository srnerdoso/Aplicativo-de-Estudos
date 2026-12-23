import {
  DisciplineRepository,
  LifecycleStatus,
} from "../../domain/knowledge";
import { DisciplineDto, toDisciplineDto } from "./discipline-dto";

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
  return disciplines.map(toDisciplineDto);
}
