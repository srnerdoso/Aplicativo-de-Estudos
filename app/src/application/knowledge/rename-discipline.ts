import {
  DisciplineId,
  KnowledgeDomainError,
  NodeName,
  isActiveState,
} from "../../domain/knowledge";
import { ApplicationError, EventBus, TransactionRunner } from "../shared";
import { DisciplineDto, toDisciplineDto } from "./discipline-dto";
import { KnowledgeTransactionContext } from "./knowledge-transaction-context";

export interface RenameDisciplineDeps {
  readonly transaction: TransactionRunner<KnowledgeTransactionContext>;
  readonly eventBus: EventBus;
}

export interface RenameDisciplineInput {
  readonly disciplineId: string;
  readonly name: string;
}

export async function renameDiscipline(
  deps: RenameDisciplineDeps,
  input: RenameDisciplineInput,
): Promise<DisciplineDto> {
  const disciplineId = DisciplineId.create(input.disciplineId);
  const newName = NodeName.create(input.name);

  const { dto, events } = await deps.transaction.execute(async (context) => {
    const discipline =
      await context.disciplineRepository.findById(disciplineId);
    if (!discipline) {
      throw new ApplicationError(
        "DISCIPLINE_NOT_FOUND",
        `Discipline "${disciplineId.value}" was not found.`,
      );
    }

    if (!isActiveState(discipline.lifecycle)) {
      throw new KnowledgeDomainError(
        "DISCIPLINE_NOT_ACTIVE",
        "Only active disciplines can be renamed.",
      );
    }

    if (discipline.name.value === newName.value) {
      return {
        dto: toDisciplineDto(discipline),
        events: [],
      };
    }

    const exists =
      await context.disciplineRepository.existsActiveByNormalizedName(
        newName.normalized,
        discipline.id,
      );
    if (exists) {
      throw new KnowledgeDomainError(
        "DUPLICATE_DISCIPLINE_NAME",
        `An active discipline named "${newName.value}" already exists.`,
      );
    }

    discipline.rename(newName);
    await context.disciplineRepository.save(discipline);

    return {
      dto: toDisciplineDto(discipline),
      events: discipline.pullDomainEvents(),
    };
  });

  if (events.length > 0) {
    await deps.eventBus.publishAll(events);
  }
  return dto;
}
