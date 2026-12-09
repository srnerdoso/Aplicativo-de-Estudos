import { InvariantViolationException } from '../shared/DomainException';

export interface SyncItemDescriptor {
  readonly entityType: string;
  readonly entityId: string;
  readonly syncRevision: string;
  readonly syncBaseRevision?: string | null;
  readonly syncContentHash: string;
  readonly payloadJson: string;
}

export type SyncConflictKind = 'concurrent_edit' | 'edit_vs_delete';

export interface Tombstone {
  readonly entityType: SyncableEntityType | string;
  readonly entityId: string;
  readonly lastRevision: string;
  readonly deletedAt: string;
  readonly deletedByDeviceId: string;
}

export interface SyncConflict {
  readonly id: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly conflictKind: SyncConflictKind;
  readonly localRevision: string;
  readonly remoteRevision: string;
  readonly localPayloadJson: string;
  readonly remotePayloadJson: string;
  readonly basePayloadJson?: string | null;
  readonly detectedAt: string;
  readonly resolvedAt?: string | null;
}

export type SyncReconcileOutcome =
  | 'no_op'
  | 'apply_remote'
  | 'keep_local'
  | 'conflict_detected';

export interface SyncReconcileDecision {
  readonly outcome: SyncReconcileOutcome;
  readonly conflict?: SyncConflict;
  readonly appliedPayloadJson?: string;
}

export type TombstoneReconcileOutcome =
  | 'no_op'
  | 'delete_local'
  | 'conflict_detected';

export interface TombstoneReconcileDecision {
  readonly outcome: TombstoneReconcileOutcome;
  readonly conflict?: SyncConflict;
}

const TRASHED_TO_SYNCABLE_MAP: Record<string, SyncableEntityType> = {
  discipline: 'disciplines',
  disciplines: 'disciplines',
  subject: 'subjects',
  subjects: 'subjects',
  subtopic: 'subtopics',
  subtopics: 'subtopics',
  question: 'questions',
  questions: 'questions',
  simulation: 'simulations',
  simulations: 'simulations',
  attempt: 'attempts',
  attempts: 'attempts',
  study_material: 'study_materials',
  study_materials: 'study_materials',
  skill: 'skills',
  skills: 'skills',
  ai_conversation: 'ai_conversations',
  ai_conversations: 'ai_conversations',
};

export function mapTrashedEntityTypeToSyncType(entityType: string): SyncableEntityType {
  const mapped = TRASHED_TO_SYNCABLE_MAP[entityType];
  if (!mapped) {
    SyncEngineService.assertSyncableEntityType(entityType);
    return entityType as SyncableEntityType;
  }
  return mapped;
}

export class SyncEngineService {
  public static readonly SYNCABLE_ENTITY_TYPES = [
    'disciplines',
    'subjects',
    'subtopics',
    'questions',
    'question_classifications',
    'simulations',
    'attempts',
    'attempt_responses',
    'answer_revisions',
    'study_materials',
    'skills',
    'ai_conversations',
    'sync_tombstones',
    'synced_settings',
  ] as const;

  public static readonly LOCAL_ONLY_ENTITY_TYPES = ['sync_conflicts'] as const;

  public static readonly DERIVED_ENTITY_TYPES = [
    'derived_weak_points',
    'derived_rag_chunks',
    'derived_rag_chunks_fts',
    'derived_recovery_trackers',
  ] as const;

  public static assertSyncableEntityType(entityType: string): void {
    if (
      (SyncEngineService.LOCAL_ONLY_ENTITY_TYPES as readonly string[]).includes(
        entityType,
      )
    ) {
      throw new InvariantViolationException(
        'Y-10',
        `Local-only operational table '${entityType}' is strictly forbidden from participating in cloud synchronization (Y-01 / Y-02).`,
      );
    }

    if (
      (SyncEngineService.DERIVED_ENTITY_TYPES as readonly string[]).includes(
        entityType,
      )
    ) {
      throw new InvariantViolationException(
        'Y-10',
        `Derived table '${entityType}' is strictly forbidden from participating in cloud synchronization (Guardrail 3 / RN-21).`,
      );
    }

    if (
      !(SyncEngineService.SYNCABLE_ENTITY_TYPES as readonly string[]).includes(
        entityType,
      )
    ) {
      throw new InvariantViolationException(
        'Y-10',
        `Unknown or non-syncable entity type '${entityType}'.`,
      );
    }
  }

  public static reconcileItem(input: {
    entityType: string;
    entityId: string;
    local?: {
      syncRevision: string;
      syncBaseRevision?: string | null;
      syncContentHash: string;
      payloadJson: string;
    } | null;
    remote: {
      syncRevision: string;
      syncBaseRevision?: string | null;
      syncContentHash: string;
      payloadJson: string;
    };
  }): SyncReconcileDecision {
    SyncEngineService.assertSyncableEntityType(input.entityType);

    const { local, remote, entityType, entityId } = input;

    // If local does not exist, adopt remote
    if (!local) {
      return {
        outcome: 'apply_remote',
        appliedPayloadJson: remote.payloadJson,
      };
    }

    // Identical content hash -> no-op
    if (local.syncContentHash === remote.syncContentHash) {
      return { outcome: 'no_op' };
    }

    // Fast-forward: remote is direct descendant of local revision
    if (remote.syncBaseRevision === local.syncRevision) {
      return {
        outcome: 'apply_remote',
        appliedPayloadJson: remote.payloadJson,
      };
    }

    // Local is direct descendant of remote
    if (local.syncBaseRevision === remote.syncRevision) {
      return { outcome: 'keep_local' };
    }

    // For attempts (DY-04): merge compatible append-only revision lists chronologically when immutable status matches
    if (entityType === 'attempts') {
      const mergedAttemptJson = SyncEngineService.tryMergeAttemptRevisions(
        local.payloadJson,
        remote.payloadJson,
      );
      if (mergedAttemptJson !== null) {
        return {
          outcome: 'apply_remote',
          appliedPayloadJson: mergedAttemptJson,
        };
      }
    }

    // Diverged edits across all syncable entities: emit SyncConflict (Y-04 / RN-16) — no silent LWW overwrite
    const conflict: SyncConflict = {
      id: `conflict-${entityId}-${Date.now()}`,
      entityType,
      entityId,
      conflictKind: 'concurrent_edit',
      localRevision: local.syncRevision,
      remoteRevision: remote.syncRevision,
      localPayloadJson: local.payloadJson,
      remotePayloadJson: remote.payloadJson,
      basePayloadJson: null,
      detectedAt: new Date().toISOString(),
      resolvedAt: null,
    };
    return {
      outcome: 'conflict_detected',
      conflict,
    };
  }

  public static reconcileTombstone(input: {
    local?: SyncItemDescriptor | null;
    tombstone: Tombstone;
  }): TombstoneReconcileDecision {
    const { local, tombstone } = input;
    SyncEngineService.assertSyncableEntityType(tombstone.entityType);

    if (!local) {
      return { outcome: 'no_op' };
    }

    if (local.syncRevision <= tombstone.lastRevision) {
      return { outcome: 'delete_local' };
    }

    const conflict: SyncConflict = {
      id: `conflict-evd-${tombstone.entityId}-${Date.now()}`,
      entityType: tombstone.entityType,
      entityId: tombstone.entityId,
      conflictKind: 'edit_vs_delete',
      localRevision: local.syncRevision,
      remoteRevision: tombstone.lastRevision,
      localPayloadJson: local.payloadJson,
      remotePayloadJson: JSON.stringify({ deleted: true, tombstone }),
      basePayloadJson: null,
      detectedAt: new Date().toISOString(),
      resolvedAt: null,
    };

    return {
      outcome: 'conflict_detected',
      conflict,
    };
  }

  public static sanitizeSyncedSkillPayload(payloadJson: string): string {
    try {
      const parsed = JSON.parse(payloadJson) as Record<string, unknown>;
      const isBuiltin =
        parsed.is_builtin === 1 ||
        parsed.is_builtin === true ||
        parsed.isBuiltin === true;
      if (isBuiltin) {
        return JSON.stringify(parsed);
      }

      if ('enabled' in parsed) {
        parsed.enabled = 0;
      }
      if ('status' in parsed || !('enabled' in parsed)) {
        parsed.status = 'inactive';
      }
      if ('approved_permissions_json' in parsed) {
        parsed.approved_permissions_json = null;
      }
      if ('approvedPermissionsJson' in parsed) {
        parsed.approvedPermissionsJson = null;
      }
      return JSON.stringify(parsed);
    } catch {
      return payloadJson;
    }
  }

  public static mergeConflictPayloads(
    conflict: SyncConflict,
    existingSiblingNames: ReadonlyArray<string> = [],
  ): string {
    if (conflict.conflictKind === 'edit_vs_delete') {
      return conflict.localPayloadJson;
    }

    try {
      const localObj = JSON.parse(conflict.localPayloadJson) as Record<string, unknown>;
      const remoteObj = JSON.parse(conflict.remotePayloadJson) as Record<string, unknown>;

      if (conflict.entityType === 'questions') {
        const mergedTags = Array.from(
          new Set([
            ...(Array.isArray(localObj.tags) ? (localObj.tags as string[]) : []),
            ...(Array.isArray(remoteObj.tags) ? (remoteObj.tags as string[]) : []),
          ]),
        );
        const mergedClassifications = Array.from(
          new Set([
            ...(Array.isArray(localObj.classifications)
              ? (localObj.classifications as unknown[])
              : []),
            ...(Array.isArray(remoteObj.classifications)
              ? (remoteObj.classifications as unknown[])
              : []),
          ]),
        );
        return JSON.stringify({
          ...localObj,
          ...(mergedTags.length > 0 ? { tags: mergedTags } : {}),
          ...(mergedClassifications.length > 0
            ? { classifications: mergedClassifications }
            : {}),
        });
      }

      if (conflict.entityType === 'attempts') {
        const merged = SyncEngineService.tryMergeAttemptRevisions(
          conflict.localPayloadJson,
          conflict.remotePayloadJson,
        );
        if (merged !== null) {
          return merged;
        }
      }

      if (
        ['disciplines', 'subjects', 'subtopics', 'simulations', 'skills'].includes(
          conflict.entityType,
        )
      ) {
        const candidateName =
          typeof remoteObj.name === 'string'
            ? remoteObj.name
            : typeof remoteObj.title === 'string'
              ? remoteObj.title
              : null;
        if (candidateName) {
          const incremented = SyncEngineService.generateIncrementedCopyName(
            candidateName,
            existingSiblingNames,
          );
          return JSON.stringify({
            ...remoteObj,
            ...('name' in remoteObj ? { name: incremented } : { title: incremented }),
          });
        }
      }

      return JSON.stringify({ ...localObj, ...remoteObj });
    } catch {
      return conflict.localPayloadJson;
    }
  }

  private static tryMergeAttemptRevisions(
    localJson: string,
    remoteJson: string,
  ): string | null {
    try {
      const localObj = JSON.parse(localJson) as Record<string, unknown>;
      const remoteObj = JSON.parse(remoteJson) as Record<string, unknown>;
      const isFinished = (s: unknown) => s === 'finished' || s === 'completed';

      if (
        isFinished(localObj.status) &&
        localObj.status === remoteObj.status &&
        Array.isArray(localObj.revisions) &&
        Array.isArray(remoteObj.revisions)
      ) {
        const byId = new Map<string, Record<string, unknown>>();
        for (const rev of [...localObj.revisions, ...remoteObj.revisions]) {
          if (rev && typeof rev === 'object' && typeof (rev as Record<string, unknown>).id === 'string') {
            byId.set((rev as Record<string, unknown>).id as string, rev as Record<string, unknown>);
          }
        }
        const mergedRevisions = Array.from(byId.values()).sort((a, b) =>
          String(a.amendedAt ?? '').localeCompare(String(b.amendedAt ?? '')),
        );
        return JSON.stringify({
          ...localObj,
          revisions: mergedRevisions,
        });
      }
      return null;
    } catch {
      return null;
    }
  }

  public static generateIncrementedCopyName(
    baseName: string,
    existingNames: ReadonlyArray<string>,
  ): string {
    const rawBase = baseName.replace(/_copy_\d+$/, '');
    let maxCopyNum = 0;
    let baseExists = false;
    const prefix = `${rawBase}_copy_`;

    for (const name of existingNames) {
      if (name === rawBase) {
        baseExists = true;
      } else if (name.startsWith(prefix)) {
        const suffix = name.slice(prefix.length);
        if (/^\d+$/.test(suffix)) {
          const num = parseInt(suffix, 10);
          if (num > maxCopyNum) {
            maxCopyNum = num;
          }
        }
      }
    }

    if (!baseExists && maxCopyNum === 0) {
      return rawBase;
    }

    return `${rawBase}_copy_${maxCopyNum + 1}`;
  }
}

export type SyncableEntityType =
  (typeof SyncEngineService.SYNCABLE_ENTITY_TYPES)[number];
