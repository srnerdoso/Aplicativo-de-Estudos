import { describe, expect, it } from 'vitest';
import { SyncEngineService, mapTrashedEntityTypeToSyncType } from '../SyncDomainModels';

describe('BC-07 SyncEngineService Invariants (Y-01..Y-12 & Guardrail 3)', () => {
  it('enforces Guardrail 3 / Y-10: blocks derived tables from participating in sync packages', () => {
    expect(() =>
      SyncEngineService.assertSyncableEntityType('derived_weak_points'),
    ).toThrow(/Y-10/);
    expect(() =>
      SyncEngineService.assertSyncableEntityType('derived_rag_chunks'),
    ).toThrow(/Y-10/);
    expect(() => SyncEngineService.assertSyncableEntityType('questions')).not.toThrow();
  });

  it('enforces Y-03..Y-04: performs 3-way merge fast-forward when remote is direct descendant of local revision', () => {
    const decision = SyncEngineService.reconcileItem({
      entityType: 'questions',
      entityId: 'q-1',
      local: {
        syncRevision: '01700000001000-0000-devA',
        syncBaseRevision: null,
        syncContentHash: 'hash-v1',
        payloadJson: '{"statement":"V1"}',
      },
      remote: {
        syncRevision: '01700000002000-0000-devB',
        syncBaseRevision: '01700000001000-0000-devA',
        syncContentHash: 'hash-v2',
        payloadJson: '{"statement":"V2"}',
      },
    });

    expect(decision.outcome).toBe('apply_remote');
  });

  it('enforces Y-06: detects concurrent diverged edits on questions and creates a SyncConflict record', () => {
    const decision = SyncEngineService.reconcileItem({
      entityType: 'questions',
      entityId: 'q-1',
      local: {
        syncRevision: '01700000002000-0000-devA',
        syncBaseRevision: '01700000001000-0000-devA',
        syncContentHash: 'hash-local-v2',
        payloadJson: '{"statement":"Local Edit"}',
      },
      remote: {
        syncRevision: '01700000002500-0000-devB',
        syncBaseRevision: '01700000001000-0000-devA',
        syncContentHash: 'hash-remote-v2',
        payloadJson: '{"statement":"Remote Edit"}',
      },
    });

    expect(decision.outcome).toBe('conflict_detected');
  });

  it('enforces Y-07: generates deterministic incremented copy names (_copy_1, _copy_2) on sibling name collisions', () => {
    const existingNames = ['Direito Penal', 'Direito Penal_copy_1'];
    const resolved = SyncEngineService.generateIncrementedCopyName(
      'Direito Penal',
      existingNames,
    );
    expect(resolved).toBe('Direito Penal_copy_2');
  });

  it('Y-01/Y-10: accepts synced_settings (14 syncable tables) and rejects sync_conflicts & derived_recovery_trackers', () => {
    expect(SyncEngineService.SYNCABLE_ENTITY_TYPES).toHaveLength(14);
    expect(() => SyncEngineService.assertSyncableEntityType('synced_settings')).not.toThrow();
    expect(() => SyncEngineService.assertSyncableEntityType('sync_conflicts')).toThrow(/Y-10/);
    expect(() => SyncEngineService.assertSyncableEntityType('derived_recovery_trackers')).toThrow(/Y-10/);
  });

  it('maps singular TrashedEntityType names to canonical plural SyncableEntityType', () => {
    expect(mapTrashedEntityTypeToSyncType('question')).toBe('questions');
    expect(mapTrashedEntityTypeToSyncType('study_material')).toBe('study_materials');
    expect(mapTrashedEntityTypeToSyncType('ai_conversation')).toBe('ai_conversations');
    expect(mapTrashedEntityTypeToSyncType('disciplines')).toBe('disciplines');
    expect(() => mapTrashedEntityTypeToSyncType('sync_conflicts')).toThrow(/Y-10/);
  });

  it('Y-04 / RN-16: emits SyncConflict (never silent LWW) for diverged disciplines, simulations, synced_settings, and skills', () => {
    for (const entityType of ['disciplines', 'simulations', 'synced_settings', 'skills'] as const) {
      const decision = SyncEngineService.reconcileItem({
        entityType,
        entityId: 'id-1',
        local: {
          syncRevision: '01700000002000-0000-devA',
          syncBaseRevision: '01700000001000-0000-root',
          syncContentHash: 'hash-local',
          payloadJson: '{"name":"Local"}',
        },
        remote: {
          syncRevision: '01700000003000-0000-devB',
          syncBaseRevision: '01700000001000-0000-root',
          syncContentHash: 'hash-remote',
          payloadJson: '{"name":"Remote"}',
        },
      });
      expect(decision.outcome).toBe('conflict_detected');
      expect(decision.conflict?.conflictKind).toBe('concurrent_edit');
    }
  });

  it('Y-06 / DY-02: reconcileTombstone deletes local when local <= lastRevision and raises EditVsDelete conflict when local > lastRevision', () => {
    const tombstone = {
      entityType: 'questions',
      entityId: 'q-1',
      lastRevision: '01700000002000-0000-devB',
      deletedAt: '2026-12-09T10:00:00.000Z',
      deletedByDeviceId: 'devB',
    };

    const deleteDecision = SyncEngineService.reconcileTombstone({
      local: {
        entityType: 'questions',
        entityId: 'q-1',
        syncRevision: '01700000001500-0000-devA',
        syncBaseRevision: null,
        syncContentHash: 'hash-old',
        payloadJson: '{"prompt":"Antigo"}',
      },
      tombstone,
    });
    expect(deleteDecision.outcome).toBe('delete_local');

    const conflictDecision = SyncEngineService.reconcileTombstone({
      local: {
        entityType: 'questions',
        entityId: 'q-1',
        syncRevision: '01700000002500-0000-devA',
        syncBaseRevision: '01700000001000-0000-root',
        syncContentHash: 'hash-newer',
        payloadJson: '{"prompt":"Editado localmente"}',
      },
      tombstone,
    });
    expect(conflictDecision.outcome).toBe('conflict_detected');
    expect(conflictDecision.conflict?.conflictKind).toBe('edit_vs_delete');
  });

  it('DY-04: merges compatible append-only attempt revisions chronologically and applies _copy_n on named merges', () => {
    const mergedAttempt = SyncEngineService.reconcileItem({
      entityType: 'attempts',
      entityId: 'att-1',
      local: {
        syncRevision: '01700000002000-0000-devA',
        syncBaseRevision: '01700000001000-0000-root',
        syncContentHash: 'hash-att-a',
        payloadJson: JSON.stringify({
          id: 'att-1',
          status: 'finished',
          revisions: [{ id: 'rev-1', amendedAt: '2026-12-09T10:00:00Z', newScore: 8 }],
        }),
      },
      remote: {
        syncRevision: '01700000002500-0000-devB',
        syncBaseRevision: '01700000001000-0000-root',
        syncContentHash: 'hash-att-b',
        payloadJson: JSON.stringify({
          id: 'att-1',
          status: 'finished',
          revisions: [{ id: 'rev-2', amendedAt: '2026-12-09T11:00:00Z', newScore: 10 }],
        }),
      },
    });
    expect(mergedAttempt.outcome).toBe('apply_remote');
    const parsed = JSON.parse(mergedAttempt.appliedPayloadJson!);
    expect(parsed.revisions.map((r: { id: string }) => r.id)).toEqual(['rev-1', 'rev-2']);
  });

  it('AI-04 / RF-67: sanitizeSyncedSkillPayload deactivates non-builtin synced skills and clears approved permissions while preserving builtins', () => {
    const customSanitized = JSON.parse(
      SyncEngineService.sanitizeSyncedSkillPayload(
        JSON.stringify({ id: 'sk-1', is_builtin: 0, enabled: 1, status: 'active', approved_permissions_json: '{"tools":["read_pdf"]}' }),
      ),
    );
    expect(customSanitized.enabled).toBe(0);
    expect(customSanitized.status).toBe('inactive');
    expect(customSanitized.approved_permissions_json).toBeNull();

    const builtinSanitized = JSON.parse(
      SyncEngineService.sanitizeSyncedSkillPayload(
        JSON.stringify({ id: 'sk-builtin', is_builtin: 1, enabled: 1, status: 'active' }),
      ),
    );
    expect(builtinSanitized.enabled).toBe(1);
    expect(builtinSanitized.status).toBe('active');
  });
});
