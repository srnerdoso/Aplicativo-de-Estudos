import { DisciplineRepository } from "../../domain/knowledge";

export interface KnowledgeTransactionContext {
  readonly disciplineRepository: DisciplineRepository;
}
