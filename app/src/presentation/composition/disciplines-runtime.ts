import {
  DisciplineUseCases,
  createDisciplineUseCases,
} from "../../application/knowledge";
import {
  Clock,
  IdGenerator,
  InProcessEventBus,
} from "../../application/shared";
import { LifecycleStatus } from "../../domain/knowledge";
import {
  DisciplineIpcClient,
  DisciplineRecord,
  TauriDisciplineRepository,
  TauriKnowledgeUnitOfWork,
  createTauriDisciplineIpcClient,
} from "../../infrastructure/knowledge";
import {
  DisciplinesStore,
  createDisciplinesStore,
} from "../stores/disciplines-store";

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function createInMemoryDisciplineIpcClient(): DisciplineIpcClient {
  const records = new Map<string, DisciplineRecord>([
    [
      "00000000-0000-4000-8000-000000000001",
      {
        id: "00000000-0000-4000-8000-000000000001",
        name: "Direito Constitucional",
        status: "active",
        trashedAt: null,
        trashBatchId: null,
      },
    ],
    [
      "00000000-0000-4000-8000-000000000002",
      {
        id: "00000000-0000-4000-8000-000000000002",
        name: "Cálculo I",
        status: "active",
        trashedAt: null,
        trashBatchId: null,
      },
    ],
  ]);

  return {
    async listDisciplines(status?: LifecycleStatus) {
      const target = status ?? "active";
      return Array.from(records.values())
        .filter((record) => record.status === target)
        .map((record) => ({ ...record }));
    },

    async getDisciplineById(id: string) {
      const found = records.get(id);
      return found ? { ...found } : null;
    },

    async findDisciplinesByTrashBatch(batchId: string) {
      return Array.from(records.values())
        .filter((record) => record.trashBatchId === batchId)
        .map((record) => ({ ...record }));
    },

    async existsActiveDisciplineName(normalizedName: string, excludeId?: string) {
      const target = normalizedName.trim().normalize("NFC").toLowerCase();
      for (const record of records.values()) {
        if (record.status !== "active") {
          continue;
        }
        if (excludeId && record.id === excludeId) {
          continue;
        }
        if (record.name.trim().normalize("NFC").toLowerCase() === target) {
          return true;
        }
      }
      return false;
    },

    async saveDisciplinesBatch(batch: readonly DisciplineRecord[]) {
      for (const record of batch) {
        records.set(record.id, { ...record });
      }
    },
  };
}

export function createAppDisciplineUseCases(): DisciplineUseCases {
  const ipc = isTauriRuntime()
    ? createTauriDisciplineIpcClient()
    : createInMemoryDisciplineIpcClient();

  const unitOfWork = new TauriKnowledgeUnitOfWork(ipc);
  const disciplineRepository = new TauriDisciplineRepository(ipc);
  const eventBus = new InProcessEventBus();
  const clock: Clock = {
    nowIso: () => new Date().toISOString(),
  };
  const idGenerator: IdGenerator = {
    nextId: () => crypto.randomUUID(),
  };

  return createDisciplineUseCases({
    unitOfWork,
    disciplineRepository,
    eventBus,
    clock,
    idGenerator,
  });
}

let defaultStore: DisciplinesStore | null = null;

export function getDisciplinesStore(): DisciplinesStore {
  if (defaultStore === null) {
    defaultStore = createDisciplinesStore(createAppDisciplineUseCases());
  }
  return defaultStore;
}
