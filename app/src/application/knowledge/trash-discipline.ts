import { DisciplineId, TrashBatchId } from "../../domain/knowledge";
import {
  ApplicationError,
  Clock,
  EventBus,
  IdGenerator,
  TransactionRunner,
} from "../shared";
import { DisciplineDto, toDisciplineDto } from "./discipline-dto";
import { KnowledgeTransactionContext } from "./knowledge-transaction-context";

export interface TrashDisciplineDeps {
  readonly transaction: TransactionRunner<KnowledgeTransactionContext>;
  readonly eventBus: EventBus;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface TrashDisciplineInput {
  readonly disciplineId: string;
}

export async function trashDiscipline(
  deps: TrashDisciplineDeps,
  input: TrashDisciplineInput,
): Promise<DisciplineDto> {
  const disciplineId = DisciplineId.create(input.disciplineId);
  const batchId = TrashBatchId.create(deps.idGenerator.nextId());
  const trashedAt = deps.clock.nowIso();

  const { dto, events } = await deps.transaction.execute(async (context) => {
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

  await deps.eventBus.publishAll(events);
  return dto;
}
