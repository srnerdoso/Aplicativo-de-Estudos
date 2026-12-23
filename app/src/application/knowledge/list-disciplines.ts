import {
  DisciplineRepository,
  LifecycleStatus,
} from "../../domain/knowledge";
import { DisciplineDto, toDisciplineDto } from "./discipline-dto";

export interface ListDisciplinesInput {
  readonly status?: LifecycleStatus;
}

export class ListDisciplinesUseCase {
  public constructor(
    private readonly disciplineRepository: DisciplineRepository,
  ) {}

  public async execute(
    input: ListDisciplinesInput = {},
  ): Promise<readonly DisciplineDto[]> {
    const status = input.status ?? "active";
    const disciplines =
      await this.disciplineRepository.listByLifecycle(status);
    return disciplines.map(toDisciplineDto);
  }
}
