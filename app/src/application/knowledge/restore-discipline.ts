import {
  Discipline,
  DisciplineId,
  KnowledgeDomainError,
  KnowledgeDomainEvent,
  isTrashedState,
} from "../../domain/knowledge";
import { ApplicationError, EventBus, UnitOfWork } from "../shared";
import { DisciplineDto, toDisciplineDto } from "./discipline-dto";
import { KnowledgeTransactionContext } from "./knowledge-transaction-context";

export interface RestoreDisciplineInput {
  readonly disciplineId: string;
}

export class RestoreDisciplineUseCase {
  public constructor(
    private readonly unitOfWork: UnitOfWork<KnowledgeTransactionContext>,
    private readonly eventBus: EventBus,
  ) {}

  public async execute(input: RestoreDisciplineInput): Promise<DisciplineDto> {
    const disciplineId = DisciplineId.create(input.disciplineId);

    const { dto, events } = await this.unitOfWork.execute(async (context) => {
      const target = await context.disciplineRepository.findById(disciplineId);
      if (!target) {
        throw new ApplicationError(
          "DISCIPLINE_NOT_FOUND",
          `Discipline "${disciplineId.value}" was not found.`,
        );
      }

      if (!isTrashedState(target.lifecycle)) {
        throw new KnowledgeDomainError(
          "DISCIPLINE_NOT_TRASHED",
          "Only trashed disciplines can be restored.",
        );
      }

      const batchMembers =
        await context.disciplineRepository.findByTrashBatchId(
          target.lifecycle.batchId,
        );
      const toRestore: Discipline[] = batchMembers.some((member) =>
        member.id.equals(target.id),
      )
        ? [...batchMembers]
        : [target, ...batchMembers];

      const seenNormalizedNames = new Set<string>();
      for (const discipline of toRestore) {
        if (seenNormalizedNames.has(discipline.name.normalized)) {
          throw new KnowledgeDomainError(
            "DUPLICATE_DISCIPLINE_NAME",
            `Duplicate discipline name "${discipline.name.value}" within the same trash batch.`,
          );
        }
        seenNormalizedNames.add(discipline.name.normalized);

        const conflict =
          await context.disciplineRepository.existsActiveByNormalizedName(
            discipline.name.normalized,
            discipline.id,
          );
        if (conflict) {
          throw new KnowledgeDomainError(
            "DUPLICATE_DISCIPLINE_NAME",
            `An active discipline named "${discipline.name.value}" already exists.`,
          );
        }
      }

      const allEvents: KnowledgeDomainEvent[] = [];
      let restoredTarget: Discipline = target;

      for (const discipline of toRestore) {
        discipline.restore();
        await context.disciplineRepository.save(discipline);
        allEvents.push(...discipline.pullDomainEvents());
        if (discipline.id.equals(target.id)) {
          restoredTarget = discipline;
        }
      }

      return {
        dto: toDisciplineDto(restoredTarget),
        events: allEvents,
      };
    });

    await this.eventBus.publishAll(events);
    return dto;
  }
}
