import { KnowledgeTransactionContext } from "../../application/knowledge";
import { TransactionRunner } from "../../application/shared/transaction-runner";
import { DisciplineIpcClient, mapIpcError } from "./tauri-discipline-ipc";
import { TauriDisciplineRepository } from "./tauri-discipline-repository";

export class TauriKnowledgeTransactionRunner
  implements TransactionRunner<KnowledgeTransactionContext>
{
  public constructor(private readonly ipc: DisciplineIpcClient) {}

  public async execute<T>(
    work: (context: KnowledgeTransactionContext) => Promise<T>,
  ): Promise<T> {
    const disciplineRepository = new TauriDisciplineRepository(this.ipc);
    const context: KnowledgeTransactionContext = { disciplineRepository };

    try {
      const result = await work(context);
      const staged = disciplineRepository.getStagedRecords();
      if (staged.length > 0) {
        try {
          await this.ipc.saveDisciplinesBatch(staged);
        } catch (error) {
          throw mapIpcError(error);
        }
      }
      disciplineRepository.clearStaged();
      return result;
    } catch (error) {
      disciplineRepository.clearStaged();
      throw error;
    }
  }
}
