import { InvariantViolationException } from '../shared/DomainException';

export interface SyncItemDescriptor {
  readonly entityType: string;
  readonly entityId: string;
  readonly syncRevision: string;
  readonly syncBaseRevision?: string | null;
  readonly syncContentHash: string;
  readonly payloadJson: string;
}

export interface Tombstone {
  readonly entityType: string;
  readonly entityId: string;
  readonly deletedAt: string;
  readonly deletedByDeviceId: string;
}

export interface SyncConflict {
  readonly id: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly localRevision: string;
  readonly remoteRevision: string;
  readonly localPayloadJson: string;
  readonly remotePayloadJson: string;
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
    'sync_conflicts',
  ] as const;

  public static readonly DERIVED_ENTITY_TYPES = [
    'derived_weak_points',
    'derived_rag_chunks',
    'derived_rag_chunks_fts',
  ] as const;

  public static assertSyncableEntityType(entityType: string): void {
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

    // Diverged edits:
    // For questions: detect concurrent conflict (Y-06)
    if (entityType === 'questions') {
      const conflict: SyncConflict = {
        id: `conflict-${entityId}-${Date.now()}`,
        entityType,
        entityId,
        localRevision: local.syncRevision,
        remoteRevision: remote.syncRevision,
        localPayloadJson: local.payloadJson,
        remotePayloadJson: remote.payloadJson,
        detectedAt: new Date().toISOString(),
        resolvedAt: null,
      };
      return {
        outcome: 'conflict_detected',
        conflict,
      };
    }

    // For attempts: attempts are append-only (Y-08); never overwrite completed attempts destructively
    if (entityType === 'attempts') {
      return { outcome: 'keep_local' };
    }

    // Last-Write-Wins (LWW) via HLC timestamp comparison (Y-03, Y-04)
    if (remote.syncRevision > local.syncRevision) {
      return {
        outcome: 'apply_remote',
        appliedPayloadJson: remote.payloadJson,
      };
    }

    return { outcome: 'keep_local' };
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
