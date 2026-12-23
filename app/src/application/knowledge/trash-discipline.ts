import { DisciplineId, TrashBatchId } from "../../domain/knowledge";
import {
  ApplicationError,
  Clock,
  EventBus,
  IdGenerator,
  UnitOfWork,
} from "../shared";
import { DisciplineDto, toDisciplineDto } from "./discipline-dto";
import { KnowledgeTransactionContext } from "./knowledge-transaction-context";

export interface TrashDisciplineInput {
  readonly disciplineId: string;
}

export class TrashDisciplineUseCase {
  public constructor(
    private readonly unitOfWork: UnitOfWork<KnowledgeTransactionContext>,
    private readonly eventBus: EventBus,
    private readonly idGenerator: IdGenerator,
    private readonly clock: Clock,
  ) {}

  public async execute(input: TrashDisciplineInput): Promise<DisciplineDto> {
    const disciplineId = DisciplineId.create(input.disciplineId);
    const batchId = TrashBatchId.create(this.idGenerator.nextId());
    const trashedAt = this.clock.nowIso();

    const { dto, events } = await this.unitOfWork.execute(async (context) => {
      const discipline =
        await context.disciplineRepository.findById(disciplineId);
      if (!discipline) {
        throw new ApplicationError(
          "DISCIPLINE_NOT_FOUND",
          `Discipline "${disciplineId.value}" was not found.`,
        );
      }

      discipline.moveToTrash(batchId, trashedAt);
      await context.disciplineRepository.save(discipline);

      return {
        dto: toDisciplineDto(discipline),
        events: discipline.pullDomainEvents(),
      };
    });

    await this.eventBus.publishAll(events);
    return dto;
  }
}
