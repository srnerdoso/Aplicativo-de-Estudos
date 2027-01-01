import { invoke } from "@tauri-apps/api/core";
import { LifecycleStatus } from "../../domain/knowledge";
import { DisciplineRecord, mapIpcError } from "./tauri-discipline-ipc";

export interface SubjectRecord {
  readonly id: string;
  readonly disciplineId: string;
  readonly name: string;
  readonly status: LifecycleStatus;
  readonly trashedAt: string | null;
  readonly trashBatchId: string | null;
}

export interface SubjectIpcClient {
  listSubjects(
    status?: LifecycleStatus,
    disciplineId?: string,
  ): Promise<readonly SubjectRecord[]>;
  getSubjectById(id: string): Promise<SubjectRecord | null>;
  findSubjectsByTrashBatch(
    batchId: string,
  ): Promise<readonly SubjectRecord[]>;
  existsActiveSubjectByNormalizedName(
    disciplineId: string,
    normalizedName: string,
    excludeId?: string,
  ): Promise<boolean>;
  saveKnowledgeBatch(
    disciplines: readonly DisciplineRecord[],
    subjects: readonly SubjectRecord[],
  ): Promise<void>;
}

export function createTauriSubjectIpcClient(): SubjectIpcClient {
  return {
    async listSubjects(status, disciplineId) {
      try {
        return await invoke<SubjectRecord[]>("list_subjects", {
          status: status ?? null,
          disciplineId: disciplineId ?? null,
        });
      } catch (error) {
        throw mapIpcError(error);
      }
    },

    async getSubjectById(id) {
      try {
        return await invoke<SubjectRecord | null>("get_subject_by_id", {
          id,
        });
      } catch (error) {
        throw mapIpcError(error);
      }
    },

    async findSubjectsByTrashBatch(batchId) {
      try {
        return await invoke<SubjectRecord[]>(
          "find_subjects_by_trash_batch",
          { batchId },
        );
      } catch (error) {
        throw mapIpcError(error);
      }
    },

    async existsActiveSubjectByNormalizedName(
      disciplineId,
      normalizedName,
      excludeId,
    ) {
      try {
        return await invoke<boolean>(
          "exists_active_subject_by_normalized_name",
          {
            disciplineId,
            normalizedName,
            excludeId: excludeId ?? null,
          },
        );
      } catch (error) {
        throw mapIpcError(error);
      }
    },

    async saveKnowledgeBatch(disciplines, subjects) {
      try {
        await invoke<void>("save_knowledge_batch", {
          disciplines,
          subjects,
        });
      } catch (error) {
        throw mapIpcError(error);
      }
    },
  };
}
