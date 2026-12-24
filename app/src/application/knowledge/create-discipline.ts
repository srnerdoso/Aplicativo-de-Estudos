import {
  Discipline,
  DisciplineId,
  KnowledgeDomainError,
  NodeName,
} from "../../domain/knowledge";
import { EventBus, IdGenerator, TransactionRunner } from "../shared";
import { DisciplineDto, toDisciplineDto } from "./discipline-dto";
import { KnowledgeTransactionContext } from "./knowledge-transaction-context";

export interface CreateDisciplineDeps {
  readonly transaction: TransactionRunner<KnowledgeTransactionContext>;
  readonly eventBus: EventBus;
  readonly idGenerator: IdGenerator;
}

export interface CreateDisciplineInput {
  readonly name: string;
}

export async function createDiscipline(
  deps: CreateDisciplineDeps,
  input: CreateDisciplineInput,
): Promise<DisciplineDto> {
  const name = NodeName.create(input.name);
  const id = DisciplineId.create(deps.idGenerator.nextId());

  const { dto, events } = await deps.transaction.execute(async (context) => {
    const exists =
      await context.disciplineRepository.existsActiveByNormalizedName(
        name.normalized,
      );
    if (exists) {
      throw new KnowledgeDomainError(
        "DUPLICATE_DISCIPLINE_NAME",
        `An active discipline named "${name.value}" already exists.`,
      );
    }

    const discipline = Discipline.create(id, name);
    await context.disciplineRepository.save(discipline);

    return {
      dto: toDisciplineDto(discipline),
      events: discipline.pullDomainEvents(),
    };
  });

  await deps.eventBus.publishAll(events);
  return dto;
}
