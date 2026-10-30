import { describe, expect, it } from 'vitest';
import { Discipline } from '../Discipline';
import { KnowledgeHierarchyPolicy } from '../KnowledgeHierarchyPolicy';
import { Subject } from '../Subject';
import { Subtopic } from '../Subtopic';
import { InvariantViolationException } from '../../shared/DomainException';
import { HybridLogicalClock } from '../../shared/HybridLogicalClock';
import { LifecycleState } from '../../shared/LifecycleState';
import { SyncMetadata } from '../../shared/SyncMetadata';

describe('BC-01 Knowledge Tree Domain & Invariants (K-01..K-07)', () => {
  const clock = new HybridLogicalClock('test-dev');
  const makeSync = () => SyncMetadata.createInitial(clock.now().toString(), 'hash');

  describe('Invariant K-01: Non-Empty Identifiers and Names', () => {
    it('rejects empty or whitespace-only Discipline id', () => {
      expect(() =>
        Discipline.create({ id: '', name: 'Direito Constitucional', syncMetadata: makeSync() })
      ).toThrow(InvariantViolationException);

      expect(() =>
        Discipline.create({ id: '   ', name: 'Direito Constitucional', syncMetadata: makeSync() })
      ).toThrow(InvariantViolationException);
    });

    it('rejects empty or whitespace-only Discipline name', () => {
      expect(() =>
        Discipline.create({ id: 'disc-1', name: '', syncMetadata: makeSync() })
      ).toThrow(InvariantViolationException);

      expect(() =>
        Discipline.create({ id: 'disc-1', name: '   ', syncMetadata: makeSync() })
      ).toThrow(InvariantViolationException);
    });

    it('rejects Discipline name exceeding 160 characters', () => {
      const longName = 'A'.repeat(161);
      expect(() =>
        Discipline.create({ id: 'disc-1', name: longName, syncMetadata: makeSync() })
      ).toThrow(InvariantViolationException);
    });

    it('accepts boundary valid names (1 char and 160 chars) and trims whitespace', () => {
      const d1 = Discipline.create({ id: 'disc-1', name: ' X ', syncMetadata: makeSync() });
      expect(d1.name).toBe('X');

      const max160 = 'B'.repeat(160);
      const d2 = Discipline.create({ id: 'disc-2', name: max160, syncMetadata: makeSync() });
      expect(d2.name).toBe(max160);
    });
  });

  describe('Invariant K-02: Hierarchical Tree Integrity & Sibling Uniqueness', () => {
    it('enforces that Discipline cannot have a parent', () => {
      expect(() =>
        KnowledgeHierarchyPolicy.assertHierarchyIntegrity(
          { nodeType: 'discipline', parentId: 'parent-id' },
          new Map()
        )
      ).toThrow(InvariantViolationException);
    });

    it('enforces that Subject requires a valid non-empty disciplineId', () => {
      expect(() =>
        Subject.create({ id: 'subj-1', disciplineId: '', name: 'Controle de Constitucionalidade', syncMetadata: makeSync() })
      ).toThrow(InvariantViolationException);
    });

    it('enforces that Subtopic requires a valid non-empty subjectId', () => {
      expect(() =>
        Subtopic.create({ id: 'sub-1', subjectId: '', name: 'Ação Direta de Inconstitucionalidade', syncMetadata: makeSync() })
      ).toThrow(InvariantViolationException);
    });

    it('prevents Subtopic from being parent of itself', () => {
      expect(() =>
        Subtopic.create({
          id: 'sub-1',
          subjectId: 'subj-1',
          parentSubtopicId: 'sub-1',
          name: 'Autoreferência',
          syncMetadata: makeSync(),
        })
      ).toThrow(InvariantViolationException);
    });

    it('enforces case-insensitive sibling uniqueness in same scope', () => {
      const d1 = Discipline.create({ id: 'disc-1', name: 'Direito Administrativo', syncMetadata: makeSync() });
      expect(() =>
        KnowledgeHierarchyPolicy.assertUniqueSiblingName('direito administrativo', [d1])
      ).toThrow(InvariantViolationException);
    });

    it('allows identical name across different parent scopes', () => {
      const s1 = Subject.create({ id: 'subj-1', disciplineId: 'disc-1', name: 'Introdução', syncMetadata: makeSync() });
      expect(s1.name).toBe('Introdução');
      // In a different discipline (disc-2), 'Introdução' is valid:
      expect(() =>
        KnowledgeHierarchyPolicy.assertUniqueSiblingName('Introdução', [])
      ).not.toThrow();
    });
  });

  describe('Invariant K-03: Directed Acyclic Graph (DAG) 3-State DFS Cycle Detection', () => {
    it('strictly prohibits direct self-prerequisite (A -> A)', () => {
      const s1 = Subject.create({ id: 'subj-A', disciplineId: 'disc-1', name: 'Módulo A', syncMetadata: makeSync() });
      expect(() =>
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('subj-A', ['subj-A'], [s1])
      ).toThrow(InvariantViolationException);
    });

    it('detects 2-node cycle (A -> B -> A)', () => {
      const sA = Subject.create({ id: 'A', disciplineId: 'disc-1', name: 'Node A', prerequisiteIds: ['B'], syncMetadata: makeSync() });
      const sB = Subject.create({ id: 'B', disciplineId: 'disc-1', name: 'Node B', syncMetadata: makeSync() });

      expect(() =>
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('B', ['A'], [sA, sB])
      ).toThrow(InvariantViolationException);
    });

    it('detects 3-node cycle (A -> B -> C -> A) with informative trace', () => {
      const sA = Subject.create({ id: 'A', disciplineId: 'disc-1', name: 'Node A', prerequisiteIds: ['B'], syncMetadata: makeSync() });
      const sB = Subject.create({ id: 'B', disciplineId: 'disc-1', name: 'Node B', prerequisiteIds: ['C'], syncMetadata: makeSync() });
      const sC = Subject.create({ id: 'C', disciplineId: 'disc-1', name: 'Node C', syncMetadata: makeSync() });

      let caughtErr: InvariantViolationException | null = null;
      try {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('C', ['A'], [sA, sB, sC]);
      } catch (err) {
        caughtErr = err as InvariantViolationException;
      }

      expect(caughtErr).not.toBeNull();
      expect(caughtErr?.invariantId).toBe('K-03');
      expect(caughtErr?.message).toContain('cycle detected');
    });

    it('Diamond DAG (Acyclic) is completely valid and passes', () => {
      // D is leaf prereq
      // B requires D, C requires D
      // A requires B and C
      const sD = Subject.create({ id: 'D', disciplineId: 'disc-1', name: 'Base D', syncMetadata: makeSync() });
      const sB = Subject.create({ id: 'B', disciplineId: 'disc-1', name: 'Intermediate B', prerequisiteIds: ['D'], syncMetadata: makeSync() });
      const sC = Subject.create({ id: 'C', disciplineId: 'disc-1', name: 'Intermediate C', prerequisiteIds: ['D'], syncMetadata: makeSync() });
      const sA = Subject.create({ id: 'A', disciplineId: 'disc-1', name: 'Advanced A', prerequisiteIds: ['B', 'C'], syncMetadata: makeSync() });

      expect(() =>
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('A', ['B', 'C'], [sD, sB, sC, sA])
      ).not.toThrow();
    });

    it('ignores prerequisites of trashed nodes during cycle detection', () => {
      // sB was pointing to sA, but sB is trashed.
      // Proposing sA to depend on sB would cycle if sB were active (A -> B -> A),
      // but since sB is trashed, it is not traversed and no cycle is triggered.
      const sB = Subject.create({ id: 'B', disciplineId: 'disc-1', name: 'B', prerequisiteIds: ['A'], syncMetadata: makeSync() });
      sB.moveToTrash(new Date().toISOString(), 'batch-1', makeSync());
      const sA = Subject.create({ id: 'A', disciplineId: 'disc-1', name: 'A', syncMetadata: makeSync() });

      expect(() =>
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('A', ['B'], [sA, sB])
      ).not.toThrow();
    });
  });

  describe('Invariant K-04: Transitive Dependency Resolution', () => {
    it('resolves linear prerequisite chain in topological order', () => {
      // A -> B -> C (A requires B, B requires C)
      const sC = Subject.create({ id: 'C', disciplineId: 'disc-1', name: 'C', syncMetadata: makeSync() });
      const sB = Subject.create({ id: 'B', disciplineId: 'disc-1', name: 'B', prerequisiteIds: ['C'], syncMetadata: makeSync() });
      const sA = Subject.create({ id: 'A', disciplineId: 'disc-1', name: 'A', prerequisiteIds: ['B'], syncMetadata: makeSync() });

      const transitive = KnowledgeHierarchyPolicy.resolveTransitivePrerequisites('A', [sA, sB, sC]);
      expect(transitive).toEqual(['C', 'B']);
    });

    it('resolves diamond graph without duplicate entries', () => {
      const sD = Subject.create({ id: 'D', disciplineId: 'disc-1', name: 'D', syncMetadata: makeSync() });
      const sB = Subject.create({ id: 'B', disciplineId: 'disc-1', name: 'B', prerequisiteIds: ['D'], syncMetadata: makeSync() });
      const sC = Subject.create({ id: 'C', disciplineId: 'disc-1', name: 'C', prerequisiteIds: ['D'], syncMetadata: makeSync() });
      const sA = Subject.create({ id: 'A', disciplineId: 'disc-1', name: 'A', prerequisiteIds: ['B', 'C'], syncMetadata: makeSync() });

      const transitive = KnowledgeHierarchyPolicy.resolveTransitivePrerequisites('A', [sA, sB, sC, sD]);
      expect(transitive).toContain('D');
      expect(transitive).toContain('B');
      expect(transitive).toContain('C');
      expect(new Set(transitive).size).toBe(3);
    });

    it('returns empty array for node without prerequisites', () => {
      const sA = Subject.create({ id: 'A', disciplineId: 'disc-1', name: 'A', syncMetadata: makeSync() });
      expect(KnowledgeHierarchyPolicy.resolveTransitivePrerequisites('A', [sA])).toEqual([]);
    });
  });

  describe('Invariant K-05: Deactivation & Trash Cascade', () => {
    it('collects all active children and descendants when trashing Discipline', () => {
      const sub1 = Subject.create({ id: 'subj-1', disciplineId: 'disc-1', name: 'S1', syncMetadata: makeSync() });
      const sub2 = Subject.create({ id: 'subj-2', disciplineId: 'disc-1', name: 'S2', syncMetadata: makeSync() });
      const st1 = Subtopic.create({ id: 'st-1', subjectId: 'subj-1', name: 'ST1', syncMetadata: makeSync() });
      const st2 = Subtopic.create({ id: 'st-2', subjectId: 'subj-2', name: 'ST2', syncMetadata: makeSync() });

      const result = KnowledgeHierarchyPolicy.collectCascadeDeactivation(
        'disc-1',
        'discipline',
        [sub1, sub2],
        [st1, st2]
      );

      expect(result.disciplineIds).toEqual(['disc-1']);
      expect(result.subjectIds).toEqual(['subj-1', 'subj-2']);
      expect(result.subtopicIds).toEqual(['st-1', 'st-2']);
    });

    it('forbids restoring child when parent is trashed', () => {
      const trashedLifecycle = LifecycleState.trashed(new Date().toISOString(), 'batch-1');
      expect(() =>
        KnowledgeHierarchyPolicy.assertCanRestore('subject', 'disc-1', trashedLifecycle)
      ).toThrow(InvariantViolationException);
    });

    it('permits restoring child when parent is active', () => {
      const activeLifecycle = LifecycleState.active();
      expect(() =>
        KnowledgeHierarchyPolicy.assertCanRestore('subject', 'disc-1', activeLifecycle)
      ).not.toThrow();
    });
  });

  describe('Invariant K-06: Maximum Depth Constraint', () => {
    it('allows nesting up to depth 4', () => {
      const st1 = Subtopic.create({ id: 'st-1', subjectId: 'subj-1', name: 'L1', syncMetadata: makeSync() });
      const st2 = Subtopic.create({ id: 'st-2', subjectId: 'subj-1', parentSubtopicId: 'st-1', name: 'L2', syncMetadata: makeSync() });
      const st3 = Subtopic.create({ id: 'st-3', subjectId: 'subj-1', parentSubtopicId: 'st-2', name: 'L3', syncMetadata: makeSync() });
      const st4 = Subtopic.create({ id: 'st-4', subjectId: 'subj-1', parentSubtopicId: 'st-3', name: 'L4', syncMetadata: makeSync() });

      const list = [st1, st2, st3, st4];
      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-1', list)).toBe(1);
      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-2', list)).toBe(2);
      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-3', list)).toBe(3);
      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-4', list)).toBe(4);

      expect(() =>
        KnowledgeHierarchyPolicy.assertDepthConstraint('st-3', list)
      ).not.toThrow();
    });

    it('rejects nesting that would exceed depth 4 (depth 5)', () => {
      const st1 = { id: 'st-1', parentSubtopicId: null };
      const st2 = { id: 'st-2', parentSubtopicId: 'st-1' };
      const st3 = { id: 'st-3', parentSubtopicId: 'st-2' };
      const st4 = { id: 'st-4', parentSubtopicId: 'st-3' };

      // Attempting to attach child to st-4 would produce depth 5:
      expect(() =>
        KnowledgeHierarchyPolicy.assertDepthConstraint('st-4', [st1, st2, st3, st4])
      ).toThrow(InvariantViolationException);
    });
  });

  describe('Invariant K-07: Cross-Discipline Prerequisite Prohibition', () => {
    it('rejects prerequisite belonging to a different discipline', () => {
      const map = new Map<string, string>([
        ['subj-dir-adm', 'disc-direito'],
        ['subj-bio-cel', 'disc-biologia'],
      ]);

      expect(() =>
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          'disc-direito',
          ['subj-bio-cel'],
          map
        )
      ).toThrow(InvariantViolationException);
    });

    it('accepts prerequisites belonging to the same discipline', () => {
      const map = new Map<string, string>([
        ['subj-licitacao', 'disc-direito'],
        ['subj-contratos', 'disc-direito'],
      ]);

      expect(() =>
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          'disc-direito',
          ['subj-licitacao'],
          map
        )
      ).not.toThrow();
    });
  });

  describe('Aggregate Domain Events & Reconstitution', () => {
    it('accumulates DisciplineCreatedEvent and drains buffer via pullDomainEvents', () => {
      const disc = Discipline.create({ id: 'disc-ev', name: 'Eventos', syncMetadata: makeSync() });
      expect(disc.peekDomainEvents().length).toBe(1);
      expect(disc.peekDomainEvents()[0].eventName).toBe('DisciplineCreated');

      const pulled = disc.pullDomainEvents();
      expect(pulled.length).toBe(1);
      expect(disc.peekDomainEvents().length).toBe(0);
    });
  });
});
