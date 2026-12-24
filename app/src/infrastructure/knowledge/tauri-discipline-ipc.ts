import { invoke } from "@tauri-apps/api/core";
import {
  KnowledgeDomainError,
  KnowledgeErrorCode,
  LifecycleStatus,
} from "../../domain/knowledge";
import {
  ApplicationError,
  ApplicationErrorCode,
} from "../../application/shared/application-error";

export interface DisciplineRecord {
  readonly id: string;
  readonly name: string;
  readonly status: LifecycleStatus;
  readonly trashedAt: string | null;
  readonly trashBatchId: string | null;
}

export interface IpcErrorPayload {
  readonly code: string;
  readonly message: string;
}

export class InfrastructureError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = "InfrastructureError";
    this.code = code;
  }
}

export interface DisciplineIpcClient {
  listDisciplines(status?: LifecycleStatus): Promise<readonly DisciplineRecord[]>;
  getDisciplineById(id: string): Promise<DisciplineRecord | null>;
  findDisciplinesByTrashBatch(
    batchId: string,
  ): Promise<readonly DisciplineRecord[]>;
  existsActiveDisciplineName(
    normalizedName: string,
    excludeId?: string,
  ): Promise<boolean>;
  saveDisciplinesBatch(records: readonly DisciplineRecord[]): Promise<void>;
}

const KNOWLEDGE_ERROR_CODES: ReadonlySet<string> = new Set<KnowledgeErrorCode>([
  "INVALID_IDENTIFIER",
  "EMPTY_NODE_NAME",
  "INVALID_LIFECYCLE_TRANSITION",
  "INVALID_TRASH_TIMESTAMP",
  "DUPLICATE_DISCIPLINE_NAME",
  "DISCIPLINE_NOT_ACTIVE",
  "DISCIPLINE_NOT_TRASHED",
]);

const APPLICATION_ERROR_CODES: ReadonlySet<string> =
  new Set<ApplicationErrorCode>(["DISCIPLINE_NOT_FOUND"]);

function extractIpcErrorPayload(error: unknown): IpcErrorPayload | null {
  if (typeof error === "object" && error !== null) {
    const record = error as Record<string, unknown>;
    if (
      typeof record.code === "string" &&
      typeof record.message === "string"
    ) {
      return { code: record.code, message: record.message };
    }
  }
  return null;
}

export function mapIpcError(error: unknown): Error {
  if (
    error instanceof KnowledgeDomainError ||
    error instanceof ApplicationError ||
    error instanceof InfrastructureError
  ) {
    return error;
  }

  const payload = extractIpcErrorPayload(error);
  if (payload !== null) {
    if (KNOWLEDGE_ERROR_CODES.has(payload.code)) {
      return new KnowledgeDomainError(
        payload.code as KnowledgeErrorCode,
        payload.message,
      );
    }
    if (APPLICATION_ERROR_CODES.has(payload.code)) {
      return new ApplicationError(
        payload.code as ApplicationErrorCode,
        payload.message,
      );
    }
    return new InfrastructureError(payload.code, payload.message);
  }

  if (error instanceof Error) {
    return new InfrastructureError("STORAGE_ERROR", error.message);
  }

  return new InfrastructureError("STORAGE_ERROR", String(error));
}

export function createTauriDisciplineIpcClient(): DisciplineIpcClient {
  return {
    async listDisciplines(status) {
      try {
        return await invoke<DisciplineRecord[]>("list_disciplines", {
          status: status ?? null,
        });
      } catch (error) {
        throw mapIpcError(error);
      }
    },

    async getDisciplineById(id) {
      try {
        return await invoke<DisciplineRecord | null>("get_discipline_by_id", {
          id,
        });
      } catch (error) {
        throw mapIpcError(error);
      }
    },

    async findDisciplinesByTrashBatch(batchId) {
      try {
        return await invoke<DisciplineRecord[]>(
          "find_disciplines_by_trash_batch",
          { batchId },
        );
      } catch (error) {
        throw mapIpcError(error);
      }
    },

    async existsActiveDisciplineName(normalizedName, excludeId) {
      try {
        return await invoke<boolean>("exists_active_discipline_name", {
          normalizedName,
          excludeId: excludeId ?? null,
        });
      } catch (error) {
        throw mapIpcError(error);
      }
    },

    async saveDisciplinesBatch(records) {
      try {
        await invoke<void>("save_disciplines_batch", { records });
      } catch (error) {
        throw mapIpcError(error);
      }
    },
  };
}
