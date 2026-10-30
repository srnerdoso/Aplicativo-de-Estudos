import { describe, it, expect } from 'vitest';
import {
  HybridLogicalClock,
  HlcTimestamp,
  SyncMetadata,
  LifecycleState,
  KnowledgeNodeRef,
  DifficultyLevel,
  DifficultyLevelVo,
  InvariantViolationException,
} from '../shared';

describe('Shared Kernel Domain Value Objects & Invariants', () => {
  describe('HybridLogicalClock & HlcTimestamp (Invariant Y-01)', () => {
    it('creates HLC and generates strictly monotonic timestamps on wall clock progress', () => {
      const hlc = new HybridLogicalClock('device-A');
      const t1 = hlc.now(1000);
      const t2 = hlc.now(1001);

      expect(t1.wallTimeMs).toBe(1000);
      expect(t1.counter).toBe(0);
      expect(t1.deviceId).toBe('device-A');

      expect(t2.wallTimeMs).toBe(1001);
      expect(t2.counter).toBe(0);
      expect(t1.compareTo(t2)).toBeLessThan(0);
    });

    it('increments counter monotonically when wall clock drifts backwards or is unchanged', () => {
      const hlc = new HybridLogicalClock('device-A');
      const t1 = hlc.now(1000);
      const t2 = hlc.now(1000); // same wall clock
      const t3 = hlc.now(950);  // backward drift!

      expect(t1.wallTimeMs).toBe(1000);
      expect(t1.counter).toBe(0);

      expect(t2.wallTimeMs).toBe(1000);
      expect(t2.counter).toBe(1);

      expect(t3.wallTimeMs).toBe(1000); // maintained last wall time
      expect(t3.counter).toBe(2);

      expect(t1.compareTo(t2)).toBeLessThan(0);
      expect(t2.compareTo(t3)).toBeLessThan(0);
    });

    it('correctly serializes to zero-padded string and parses back', () => {
      const ts = new HlcTimestamp({
        wallTimeMs: 1700000000000,
        counter: 42,
        deviceId: 'device-1',
      });
      const str = ts.toString();
      expect(str).toBe('01700000000000-002a-device-1');

      const parsed = HlcTimestamp.parse(str);
      expect(parsed.wallTimeMs).toBe(1700000000000);
      expect(parsed.counter).toBe(42);
      expect(parsed.deviceId).toBe('device-1');
      expect(parsed.equals(ts)).toBe(true);
    });

    it('handles causal message receive according to Lamport rules', () => {
      const hlcA = new HybridLogicalClock('device-A');
      const hlcB = new HybridLogicalClock('device-B');

      const tA1 = hlcA.now(1000);
      // B receives tA1 while B's wall clock is only at 900
      const tB1 = hlcB.receive(tA1, 900);

      expect(tB1.wallTimeMs).toBe(1000);
      expect(tB1.counter).toBe(1);
      expect(tB1.deviceId).toBe('device-B');
      expect(tB1.compareTo(tA1)).toBeGreaterThan(0);
    });

    it('throws InvariantViolationException Y-01 on invalid parameters or malformed string', () => {
      expect(() => new HlcTimestamp({ wallTimeMs: -1, counter: 0, deviceId: 'dev' })).toThrow(
        InvariantViolationException
      );
      expect(() => new HlcTimestamp({ wallTimeMs: 100, counter: 70000, deviceId: 'dev' })).toThrow(
        InvariantViolationException
      );
      expect(() => new HlcTimestamp({ wallTimeMs: 100, counter: 0, deviceId: '' })).toThrow(
        InvariantViolationException
      );
      expect(() => HlcTimestamp.parse('invalid-hlc-string')).toThrow(InvariantViolationException);
    });
  });

  describe('SyncMetadata (Invariants Y-01 & Y-02)', () => {
    it('creates initial SyncMetadata with null base revision', () => {
      const meta = SyncMetadata.createInitial('rev-001', 'hash-abc', '2026-10-29T12:00:00Z');
      expect(meta.syncRevision).toBe('rev-001');
      expect(meta.syncBaseRevision).toBeNull();
      expect(meta.syncContentHash).toBe('hash-abc');
      expect(meta.updatedAt).toBe('2026-10-29T12:00:00Z');
    });

    it('advances revision monotonically and records base revision', () => {
      const initial = SyncMetadata.createInitial('rev-001', 'hash-1');
      const advanced = initial.advance('rev-002', 'hash-2', '2026-10-29T13:00:00Z');

      expect(advanced.syncRevision).toBe('rev-002');
      expect(advanced.syncBaseRevision).toBe('rev-001');
      expect(advanced.syncContentHash).toBe('hash-2');
    });

    it('throws InvariantViolationException Y-01 if advance revision is not greater', () => {
      const meta = SyncMetadata.createInitial('rev-005', 'hash-1');
      expect(() => meta.advance('rev-005', 'hash-2')).toThrow(InvariantViolationException);
      expect(() => meta.advance('rev-004', 'hash-2')).toThrow(InvariantViolationException);
    });

    it('throws InvariantViolationException on empty revision or content hash', () => {
      expect(() => SyncMetadata.createInitial('', 'hash-1')).toThrow(InvariantViolationException);
      expect(() => SyncMetadata.createInitial('rev-1', '')).toThrow(InvariantViolationException);
    });
  });

  describe('LifecycleState (Invariants L-01 & L-02)', () => {
    it('creates active state with null deletedAt and trashBatchId', () => {
      const active = LifecycleState.active();
      expect(active.isActive()).toBe(true);
      expect(active.isTrashed()).toBe(false);
      expect(active.deletedAt).toBeNull();
      expect(active.trashBatchId).toBeNull();
    });

    it('moves active state to trash and restores back to active', () => {
      const active = LifecycleState.active();
      const trashed = active.moveToTrash('2026-10-29T14:00:00Z', 'batch-123');

      expect(trashed.isActive()).toBe(false);
      expect(trashed.isTrashed()).toBe(true);
      expect(trashed.deletedAt).toBe('2026-10-29T14:00:00Z');
      expect(trashed.trashBatchId).toBe('batch-123');

      const restored = trashed.restore();
      expect(restored.isActive()).toBe(true);
      expect(restored.isTrashed()).toBe(false);
      expect(restored.deletedAt).toBeNull();
      expect(restored.trashBatchId).toBeNull();
    });

    it('throws InvariantViolationException L-01 on invalid state combinations', () => {
      // active cannot have deletedAt
      expect(
        () =>
          new LifecycleState({
            status: 'active',
            deletedAt: '2026-10-29T00:00:00Z',
            trashBatchId: null,
          })
      ).toThrow(InvariantViolationException);

      // trashed requires deletedAt and trashBatchId
      expect(
        () =>
          new LifecycleState({
            status: 'trashed',
            deletedAt: null,
            trashBatchId: 'batch-1',
          })
      ).toThrow(InvariantViolationException);
    });

    it('throws InvariantViolationException L-01 when moving already trashed item to trash', () => {
      const trashed = LifecycleState.trashed('2026-10-29T00:00:00Z', 'batch-1');
      expect(() => trashed.moveToTrash('2026-10-29T01:00:00Z', 'batch-2')).toThrow(
        InvariantViolationException
      );
    });

    it('throws InvariantViolationException L-02 when restoring active item', () => {
      const active = LifecycleState.active();
      expect(() => active.restore()).toThrow(InvariantViolationException);
    });
  });

  describe('KnowledgeNodeRef (Invariant K-01)', () => {
    it('creates node refs for discipline, subject, and subtopic with accurate kind and id', () => {
      const disc = KnowledgeNodeRef.forDiscipline('disc-1');
      expect(disc.kind).toBe('discipline');
      expect(disc.id).toBe('disc-1');
      expect(disc.disciplineId).toBe('disc-1');
      expect(disc.subjectId).toBeNull();
      expect(disc.subtopicId).toBeNull();
      expect(disc.toKey()).toBe('discipline:disc-1');

      const subj = KnowledgeNodeRef.forSubject('disc-1', 'subj-2');
      expect(subj.kind).toBe('subject');
      expect(subj.id).toBe('subj-2');
      expect(subj.subjectId).toBe('subj-2');
      expect(subj.toKey()).toBe('subject:subj-2');

      const subtopic = KnowledgeNodeRef.forSubtopic('disc-1', 'subj-2', 'sub-3');
      expect(subtopic.kind).toBe('subtopic');
      expect(subtopic.id).toBe('sub-3');
      expect(subtopic.subtopicId).toBe('sub-3');
      expect(subtopic.toKey()).toBe('subtopic:sub-3');
    });

    it('throws InvariantViolationException K-01 on invalid node hierarchy', () => {
      // Empty disciplineId
      expect(() => KnowledgeNodeRef.forDiscipline('')).toThrow(InvariantViolationException);

      // Subtopic without subject
      expect(
        () =>
          new KnowledgeNodeRef({
            disciplineId: 'disc-1',
            subjectId: null,
            subtopicId: 'sub-1',
          })
      ).toThrow(InvariantViolationException);
    });
  });

  describe('DifficultyLevel & DifficultyLevelVo (Invariant Q-05)', () => {
    it('creates DifficultyLevelVo with correct weights (EASY=1.0, MEDIUM=1.5, HARD=2.0)', () => {
      const easy = DifficultyLevelVo.easy();
      expect(easy.level).toBe(DifficultyLevel.EASY);
      expect(easy.weight).toBe(1.0);

      const medium = DifficultyLevelVo.medium();
      expect(medium.level).toBe(DifficultyLevel.MEDIUM);
      expect(medium.weight).toBe(1.5);

      const hard = DifficultyLevelVo.hard();
      expect(hard.level).toBe(DifficultyLevel.HARD);
      expect(hard.weight).toBe(2.0);
    });

    it('parses case-insensitively from string', () => {
      const d1 = DifficultyLevelVo.from('easy');
      expect(d1.level).toBe('EASY');
      expect(d1.weight).toBe(1.0);

      const d2 = DifficultyLevelVo.from('Medium');
      expect(d2.level).toBe('MEDIUM');
      expect(d2.weight).toBe(1.5);

      const d3 = DifficultyLevelVo.from('HARD');
      expect(d3.level).toBe('HARD');
      expect(d3.weight).toBe(2.0);
    });

    it('throws InvariantViolationException Q-05 on invalid difficulty string', () => {
      expect(() => DifficultyLevelVo.from('extreme')).toThrow(InvariantViolationException);
      expect(() => DifficultyLevelVo.from('')).toThrow(InvariantViolationException);
    });
  });
});
