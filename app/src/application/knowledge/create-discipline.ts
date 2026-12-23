import {
  Discipline,
  DisciplineId,
  KnowledgeDomainError,
  NodeName,
} from "../../domain/knowledge";
import { EventBus, IdGenerator, UnitOfWork } from "../shared";
import { DisciplineDto, toDisciplineDto } from "./discipline-dto";
import { KnowledgeTransactionContext } from "./knowledge-transaction-context";

export interface CreateDisciplineInput {
  readonly name: string;
}

export class CreateDisciplineUseCase {
  public constructor(
    private readonly unitOfWork: UnitOfWork<KnowledgeTransactionContext>,
    private readonly eventBus: EventBus,
    private readonly idGenerator: IdGenerator,
  ) {}

  public async execute(input: CreateDisciplineInput): Promise<DisciplineDto> {
    const name = NodeName.create(input.name);
    const id = DisciplineId.create(this.idGenerator.nextId());

    const { dto, events } = await this.unitOfWork.execute(async (context) => {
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

    await this.eventBus.publishAll(events);
    return dto;
  }
}
