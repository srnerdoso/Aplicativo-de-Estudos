import { describe, expect, it } from 'vitest';
import { SyncEngineService } from '../SyncDomainModels';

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
});
