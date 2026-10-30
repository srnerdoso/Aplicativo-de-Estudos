import { describe, expect, it } from 'vitest';
import { Discipline } from '../Discipline';
import { Subject } from '../Subject';
import { Subtopic } from '../Subtopic';
import {
  KnowledgeHierarchyPolicy,
  NamedKnowledgeNode,
} from '../KnowledgeHierarchyPolicy';
import { InvariantViolationException } from '../../shared/DomainException';
import { HybridLogicalClock } from '../../shared/HybridLogicalClock';
import { LifecycleState } from '../../shared/LifecycleState';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { InMemoryDisciplineRepository } from '../../../infrastructure/repositories/InMemoryDisciplineRepository';
import { InMemorySubjectRepository } from '../../../infrastructure/repositories/InMemorySubjectRepository';
import { InMemorySubtopicRepository } from '../../../infrastructure/repositories/InMemorySubtopicRepository';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { DomainEvent } from '../../shared/DomainEvent';

describe('BC-01 Adversarial Stress Test Suite: Knowledge Tree & DAG Engine', () => {
  const clock = new HybridLogicalClock('challenger-m2-node');
  const makeSync = (hash = 'test-hash') =>
    SyncMetadata.createInitial(clock.now().toString(), hash);

  /**
   * Helper to build mock NamedKnowledgeNode objects for DAG tests
   */
  const makeMockNode = (
    id: string,
    prerequisiteIds: string[] = [],
    nodeType: 'discipline' | 'subject' | 'subtopic' = 'subject',
    isActive = true
  ): NamedKnowledgeNode => ({
    id,
    nodeType,
    name: `Node ${id}`,
    code: `CODE-${id}`,
    orderIndex: 0,
    prerequisiteIds,
    lifecycle: isActive ? LifecycleState.active() : LifecycleState.trashed(new Date().toISOString(), 'trash-b1'),
    syncMetadata: makeSync(),
    isActive,
  });

  // =========================================================================
  // SCENARIO 1: Diamond-Shaped DAGs and Complex Confluence
  // =========================================================================
  describe('1. Diamond-Shaped DAGs & Complex Acyclic Confluence', () => {
    it('approves a canonical Diamond DAG (A -> [B, C] -> D) with no false-positive cycle', () => {
      // D is the base (no prereqs)
      // B requires D, C requires D
      // A requires B and C
      const nodeD = makeMockNode('D', []);
      const nodeB = makeMockNode('B', ['D']);
      const nodeC = makeMockNode('C', ['D']);
      const nodeA = makeMockNode('A', ['B', 'C']);

      const nodes = [nodeD, nodeB, nodeC, nodeA];

      expect(() => {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('A', ['B', 'C'], nodes);
      }).not.toThrow();

      const sorted = KnowledgeHierarchyPolicy.computeTopologicalSort(nodes);
      expect(sorted).toHaveLength(4);

      const rankMap = new Map(sorted.map((s) => [s.id, s.topologicalRank]));
      expect(rankMap.get('D')!).toBeLessThan(rankMap.get('B')!);
      expect(rankMap.get('D')!).toBeLessThan(rankMap.get('C')!);
      expect(rankMap.get('B')!).toBeLessThan(rankMap.get('A')!);
      expect(rankMap.get('C')!).toBeLessThan(rankMap.get('A')!);

      const nodeAResult = sorted.find((s) => s.id === 'A')!;
      expect(nodeAResult.transitivePrerequisiteIds).toHaveLength(3);
      expect(nodeAResult.transitivePrerequisiteIds).toEqual(
        expect.arrayContaining(['D', 'B', 'C'])
      );
      // Ensure no duplicates in transitive dependencies
      expect(new Set(nodeAResult.transitivePrerequisiteIds).size).toBe(3);
    });

    it('approves a multi-layer diamond grid (9 nodes in 3 confluent layers) without false cycles', () => {
      // Layer 0: Root sources (L0_1, L0_2, L0_3)
      const l0_1 = makeMockNode('L0_1', []);
      const l0_2 = makeMockNode('L0_2', []);
      const l0_3 = makeMockNode('L0_3', []);

      // Layer 1: Confluent middle nodes
      const l1_1 = makeMockNode('L1_1', ['L0_1', 'L0_2']);
      const l1_2 = makeMockNode('L1_2', ['L0_2', 'L0_3']);
      const l1_3 = makeMockNode('L1_3', ['L0_1', 'L0_3']);

      // Layer 2: Final sink node depending on all layer 1 nodes
      const l2_sink = makeMockNode('L2_SINK', ['L1_1', 'L1_2', 'L1_3']);

      const allGridNodes = [l0_1, l0_2, l0_3, l1_1, l1_2, l1_3, l2_sink];

      expect(() => {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(
          'L2_SINK',
          ['L1_1', 'L1_2', 'L1_3'],
          allGridNodes
        );
      }).not.toThrow();

      const sorted = KnowledgeHierarchyPolicy.computeTopologicalSort(allGridNodes);
      expect(sorted).toHaveLength(7);

      const rankMap = new Map(sorted.map((s) => [s.id, s.topologicalRank]));
      // Verify every dependency constraint
      for (const node of allGridNodes) {
        const nodeRank = rankMap.get(node.id)!;
        for (const prereqId of node.prerequisiteIds) {
          const prereqRank = rankMap.get(prereqId)!;
          expect(prereqRank).toBeLessThan(nodeRank);
        }
      }

      // L2_SINK transitive prerequisites must contain all 6 other nodes exactly once
      const sinkDto = sorted.find((s) => s.id === 'L2_SINK')!;
      expect(sinkDto.transitivePrerequisiteIds).toHaveLength(6);
      expect(new Set(sinkDto.transitivePrerequisiteIds).size).toBe(6);
    });

    it('approves criss-cross / butterfly DAG dependencies (A, B both require X, Y)', () => {
      const x = makeMockNode('X', []);
      const y = makeMockNode('Y', []);
      const a = makeMockNode('A', ['X', 'Y']);
      const b = makeMockNode('B', ['X', 'Y']);

      expect(() => {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('A', ['X', 'Y'], [x, y, a, b]);
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('B', ['X', 'Y'], [x, y, a, b]);
      }).not.toThrow();

      const sorted = KnowledgeHierarchyPolicy.computeTopologicalSort([x, y, a, b]);
      const rankMap = new Map(sorted.map((s) => [s.id, s.topologicalRank]));
      expect(rankMap.get('X')!).toBeLessThan(rankMap.get('A')!);
      expect(rankMap.get('Y')!).toBeLessThan(rankMap.get('A')!);
      expect(rankMap.get('X')!).toBeLessThan(rankMap.get('B')!);
      expect(rankMap.get('Y')!).toBeLessThan(rankMap.get('B')!);
    });
  });

  // =========================================================================
  // SCENARIO 2: Deep and Complex Indirect Cycle Detection
  // =========================================================================
  describe('2. Deep Indirect Cycle Detection (3-State DFS Verification)', () => {
    it('detects a 5-node indirect cycle (A -> B -> C -> D -> E -> A)', () => {
      const a = makeMockNode('A', ['B']);
      const b = makeMockNode('B', ['C']);
      const c = makeMockNode('C', ['D']);
      const d = makeMockNode('D', ['E']);
      const e = makeMockNode('E', []); // Proposed to depend on A

      let caught: InvariantViolationException | null = null;
      try {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('E', ['A'], [a, b, c, d, e]);
      } catch (err) {
        caught = err as InvariantViolationException;
      }

      expect(caught).not.toBeNull();
      expect(caught?.invariantId).toBe('K-03');
      expect(caught?.message).toContain('cycle detected');
      expect(caught?.message).toMatch(/A.*B.*C.*D.*E/);
    });

    it('detects a 15-node deep indirect chain cycle (N0 -> N1 -> ... -> N14 -> N0)', () => {
      const chainNodes: NamedKnowledgeNode[] = [];
      const nodeCount = 15;

      for (let i = 0; i < nodeCount; i++) {
        const id = `N${i}`;
        const prereqs = i < nodeCount - 1 ? [`N${i + 1}`] : [];
        chainNodes.push(makeMockNode(id, prereqs));
      }

      // Proposing N14 -> N0 completes the 15-node cycle
      let caught: InvariantViolationException | null = null;
      try {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(
          'N14',
          ['N0'],
          chainNodes
        );
      } catch (err) {
        caught = err as InvariantViolationException;
      }

      expect(caught).not.toBeNull();
      expect(caught?.invariantId).toBe('K-03');
      expect(caught?.message).toContain('cycle detected');
    });

    it('detects a cycle in a disconnected component while inspecting a separate node', () => {
      // Component 1: X -> Y (acyclic)
      const x = makeMockNode('X', ['Y']);
      const y = makeMockNode('Y', []);

      // Component 2: Disconnected cycle C1 -> C2 -> C3 -> C1
      const c1 = makeMockNode('C1', ['C2']);
      const c2 = makeMockNode('C2', ['C3']);
      const c3 = makeMockNode('C3', ['C1']);

      // Attempting to mutate X in Component 1 must still trigger cycle error due to C1-C2-C3
      expect(() => {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('X', ['Y'], [x, y, c1, c2, c3]);
      }).toThrow(InvariantViolationException);
    });

    it('detects figure-8 dual cycles sharing a pivot node (A -> B -> A and A -> C -> A)', () => {
      const a = makeMockNode('A', ['B']);
      const b = makeMockNode('B', ['A']); // Cycle 1: A <-> B
      const c = makeMockNode('C', ['A']); // Cycle 2: A <-> C

      expect(() => {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('A', ['B', 'C'], [a, b, c]);
      }).toThrow(InvariantViolationException);
    });
  });

  // =========================================================================
  // SCENARIO 3: Self-Referencing Node Dependency Checks
  // =========================================================================
  describe('3. Self-Referencing Node Dependency & Boundary Validation', () => {
    it('rejects immediate self-prerequisite (A -> A) with exact K-03 invariant', () => {
      const nodeA = makeMockNode('NODE_A', []);

      let caught: InvariantViolationException | null = null;
      try {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(
          'NODE_A',
          ['NODE_A'],
          [nodeA]
        );
      } catch (err) {
        caught = err as InvariantViolationException;
      }

      expect(caught).not.toBeNull();
      expect(caught?.invariantId).toBe('K-03');
      expect(caught?.message).toContain('Self-prerequisite prohibited');
      expect(caught?.message).toContain('NODE_A');
    });

    it('rejects self-prerequisite embedded within a multi-item prerequisite array', () => {
      const b = makeMockNode('NODE_B', []);
      const a = makeMockNode('NODE_A', []);

      expect(() => {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(
          'NODE_A',
          ['NODE_B', 'NODE_A'],
          [b, a]
        );
      }).toThrow(InvariantViolationException);
    });

    it('rejects Discipline self-dependency in setPrerequisites', () => {
      const disc = Discipline.create({
        id: 'disc-self',
        name: 'Constitucional',
        syncMetadata: makeSync(),
      });

      expect(() => {
        disc.setPrerequisites(['disc-self'], makeSync());
      }).toThrow(InvariantViolationException);
    });

    it('rejects Subject self-dependency in setPrerequisites', () => {
      const subj = Subject.create({
        id: 'subj-self',
        disciplineId: 'disc-1',
        name: 'Direitos Fundamentais',
        syncMetadata: makeSync(),
      });

      expect(() => {
        subj.setPrerequisites(['subj-self'], makeSync());
      }).toThrow(InvariantViolationException);
    });

    it('rejects Subtopic self-dependency in setPrerequisites', () => {
      const sub = Subtopic.create({
        id: 'sub-self',
        subjectId: 'subj-1',
        name: 'Habeas Corpus',
        syncMetadata: makeSync(),
      });

      expect(() => {
        sub.setPrerequisites(['sub-self'], makeSync());
      }).toThrow(InvariantViolationException);
    });

    it('rejects Subtopic parent self-reference in Subtopic.create (parentSubtopicId === id)', () => {
      expect(() => {
        Subtopic.create({
          id: 'sub-loop',
          subjectId: 'subj-1',
          parentSubtopicId: 'sub-loop',
          name: 'Self Parent Loop',
          syncMetadata: makeSync(),
        });
      }).toThrow(InvariantViolationException);
    });
  });

  // =========================================================================
  // SCENARIO 4: Subtopic Depth Boundary Checks (Depth 4 vs Depth 5)
  // =========================================================================
  describe('4. Subtopic Depth Boundary Checks (Depth 4 Admitted vs Depth 5 Rejected)', () => {
    it('accepts valid 4-tier subtopic hierarchy (depths 1, 2, 3, and 4)', () => {
      // Level 1: Direct child under Subject
      const st1 = { id: 'st-1', parentSubtopicId: null };
      // Level 2: Child of st-1
      const st2 = { id: 'st-2', parentSubtopicId: 'st-1' };
      // Level 3: Child of st-2
      const st3 = { id: 'st-3', parentSubtopicId: 'st-2' };
      // Level 4: Child of st-3 (maximum permitted depth)
      const st4 = { id: 'st-4', parentSubtopicId: 'st-3' };

      const tree = [st1, st2, st3, st4];

      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-1', tree)).toBe(1);
      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-2', tree)).toBe(2);
      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-3', tree)).toBe(3);
      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-4', tree)).toBe(4);

      // Verifying that attaching st-4 to st-3 does not throw
      expect(() => {
        KnowledgeHierarchyPolicy.assertDepthConstraint('st-3', [st1, st2, st3]);
      }).not.toThrow();
    });

    it('strictly rejects depth 5 when attempting to nest under a depth 4 subtopic', () => {
      const st1 = { id: 'st-1', parentSubtopicId: null };
      const st2 = { id: 'st-2', parentSubtopicId: 'st-1' };
      const st3 = { id: 'st-3', parentSubtopicId: 'st-2' };
      const st4 = { id: 'st-4', parentSubtopicId: 'st-3' };

      const existingTree = [st1, st2, st3, st4];

      // Proposing to attach a new subtopic under st-4 (would be depth 5)
      let caught: InvariantViolationException | null = null;
      try {
        KnowledgeHierarchyPolicy.assertDepthConstraint('st-4', existingTree);
      } catch (err) {
        caught = err as InvariantViolationException;
      }

      expect(caught).not.toBeNull();
      expect(caught?.invariantId).toBe('K-06');
      expect(caught?.message).toContain('maximum nesting depth of 4');
    });

    it('allows wide sibling trees where multiple branches reach depth 4 independently', () => {
      // Branch Alpha: st1 -> st2 -> st3 -> st4
      const st1 = { id: 'st-1', parentSubtopicId: null };
      const st2 = { id: 'st-2', parentSubtopicId: 'st-1' };
      const st3 = { id: 'st-3', parentSubtopicId: 'st-2' };
      const st4 = { id: 'st-4', parentSubtopicId: 'st-3' };

      // Branch Beta: st1 -> st2_b -> st3_b -> st4_b
      const st2_b = { id: 'st-2b', parentSubtopicId: 'st-1' };
      const st3_b = { id: 'st-3b', parentSubtopicId: 'st-2b' };
      const st4_b = { id: 'st-4b', parentSubtopicId: 'st-3b' };

      const wideTree = [st1, st2, st3, st4, st2_b, st3_b, st4_b];

      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-4', wideTree)).toBe(4);
      expect(KnowledgeHierarchyPolicy.computeSubtopicDepth('st-4b', wideTree)).toBe(4);

      // Both branch ends must reject adding a child (depth 5)
      expect(() => {
        KnowledgeHierarchyPolicy.assertDepthConstraint('st-4', wideTree);
      }).toThrow(InvariantViolationException);
      expect(() => {
        KnowledgeHierarchyPolicy.assertDepthConstraint('st-4b', wideTree);
      }).toThrow(InvariantViolationException);
    });

    it('gracefully handles non-existent parentSubtopicId without crashing', () => {
      // If parentSubtopicId cannot be found in existingSubtopics, cursor terminates safely
      expect(() => {
        KnowledgeHierarchyPolicy.assertDepthConstraint('non-existent-parent', []);
      }).not.toThrow();
    });
  });

  // =========================================================================
  // SCENARIO 5: Cross-Discipline Prerequisite Ban (Invariant K-07)
  // =========================================================================
  describe('5. Cross-Discipline Prerequisite Ban (Invariant K-07)', () => {
    it('strictly forbids a Subject in Discipline A from depending on a Subject in Discipline B', () => {
      const nodeDisciplineMap = new Map<string, string>([
        ['subj-direito-penal', 'disc-direito'],
        ['subj-bioquimica', 'disc-biologia'],
      ]);

      let caught: InvariantViolationException | null = null;
      try {
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          'disc-direito',
          ['subj-bioquimica'],
          nodeDisciplineMap
        );
      } catch (err) {
        caught = err as InvariantViolationException;
      }

      expect(caught).not.toBeNull();
      expect(caught?.invariantId).toBe('K-07');
      expect(caught?.message).toContain('Cross-discipline prerequisite prohibited');
      expect(caught?.message).toContain('disc-direito');
      expect(caught?.message).toContain('disc-biologia');
    });

    it('strictly forbids a Subtopic in Discipline A from depending on a Subtopic in Discipline B', () => {
      const subtopicDisciplineMap = new Map<string, string>([
        ['sub-art-5', 'disc-direito'],
        ['sub-genetica-mendeliana', 'disc-biologia'],
      ]);

      expect(() => {
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          'disc-direito',
          ['sub-genetica-mendeliana'],
          subtopicDisciplineMap
        );
      }).toThrow(InvariantViolationException);
    });

    it('detects a foreign discipline in a mixed list of valid and invalid prerequisites', () => {
      const map = new Map<string, string>([
        ['prereq-valid-1', 'disc-matematica'],
        ['prereq-valid-2', 'disc-matematica'],
        ['prereq-foreign', 'disc-fisica'],
      ]);

      expect(() => {
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          'disc-matematica',
          ['prereq-valid-1', 'prereq-valid-2', 'prereq-foreign'],
          map
        );
      }).toThrow(InvariantViolationException);
    });

    it('allows prerequisites across different subjects within the same discipline', () => {
      // Subtopic in Subject A (Discipline 1) depending on Subtopic in Subject B (Discipline 1)
      const map = new Map<string, string>([
        ['sub-subj1', 'disc-engenharia'],
        ['sub-subj2', 'disc-engenharia'],
      ]);

      expect(() => {
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          'disc-engenharia',
          ['sub-subj2'],
          map
        );
      }).not.toThrow();
    });
  });

  // =========================================================================
  // SCENARIO 6: Cascade Soft-Deletion, Atomic Restoration, & Trashed Node Isolation
  // =========================================================================
  describe('6. Cascade Soft-Deletion & Atomic Restoration Preconditions (K-05)', () => {
    it('recursively cascades deactivation from Discipline down to all Subjects and Subtopics', () => {
      const sub1 = { id: 's-1', disciplineId: 'd-1', lifecycle: LifecycleState.active() };
      const sub2 = { id: 's-2', disciplineId: 'd-1', lifecycle: LifecycleState.active() };
      const subOther = { id: 's-other', disciplineId: 'd-2', lifecycle: LifecycleState.active() };

      const st1 = { id: 'st-1', subjectId: 's-1', lifecycle: LifecycleState.active() };
      const st2 = { id: 'st-2', subjectId: 's-1', lifecycle: LifecycleState.active() };
      const st3 = { id: 'st-3', subjectId: 's-2', lifecycle: LifecycleState.active() };
      const stOther = { id: 'st-other', subjectId: 's-other', lifecycle: LifecycleState.active() };

      const result = KnowledgeHierarchyPolicy.collectCascadeDeactivation(
        'd-1',
        'discipline',
        [sub1, sub2, subOther],
        [st1, st2, st3, stOther]
      );

      expect(result.disciplineIds).toEqual(['d-1']);
      expect(result.subjectIds).toEqual(['s-1', 's-2']);
      expect(result.subtopicIds).toEqual(['st-1', 'st-2', 'st-3']);
      expect(result.subjectIds).not.toContain('s-other');
      expect(result.subtopicIds).not.toContain('st-other');
    });

    it('cascades deactivation from Subject to all its child Subtopics only', () => {
      const st1 = { id: 'st-1', subjectId: 's-1', lifecycle: LifecycleState.active() };
      const st2 = { id: 'st-2', subjectId: 's-1', lifecycle: LifecycleState.active() };
      const st3 = { id: 'st-3', subjectId: 's-2', lifecycle: LifecycleState.active() };

      const result = KnowledgeHierarchyPolicy.collectCascadeDeactivation(
        's-1',
        'subject',
        [],
        [st1, st2, st3]
      );

      expect(result.disciplineIds).toHaveLength(0);
      expect(result.subjectIds).toEqual(['s-1']);
      expect(result.subtopicIds).toEqual(['st-1', 'st-2']);
      expect(result.subtopicIds).not.toContain('st-3');
    });

    it('enforces that restoring a Subject requires an active parent Discipline', () => {
      const trashedParent = LifecycleState.trashed(new Date().toISOString(), 'batch-1');
      const activeParent = LifecycleState.active();

      // Parent is trashed: restoration MUST be denied
      expect(() => {
        KnowledgeHierarchyPolicy.assertCanRestore('subject', 'd-1', trashedParent);
      }).toThrow(InvariantViolationException);

      // Parent is active: restoration MUST be admitted
      expect(() => {
        KnowledgeHierarchyPolicy.assertCanRestore('subject', 'd-1', activeParent);
      }).not.toThrow();

      // Parent is null for non-discipline: restoration MUST be denied
      expect(() => {
        KnowledgeHierarchyPolicy.assertCanRestore('subject', null, null);
      }).toThrow(InvariantViolationException);
    });

    it('enforces that restoring a Subtopic requires an active parent Subject', () => {
      const trashedSubject = LifecycleState.trashed(new Date().toISOString(), 'batch-1');
      const activeSubject = LifecycleState.active();

      expect(() => {
        KnowledgeHierarchyPolicy.assertCanRestore('subtopic', 's-1', trashedSubject);
      }).toThrow(InvariantViolationException);

      expect(() => {
        KnowledgeHierarchyPolicy.assertCanRestore('subtopic', 's-1', activeSubject);
      }).not.toThrow();
    });

    it('permits restoring a Discipline without parent constraint', () => {
      expect(() => {
        KnowledgeHierarchyPolicy.assertCanRestore('discipline', null, null);
      }).not.toThrow();
    });

    it('excludes trashed nodes from topological sort and ignores their inactive prerequisites', () => {
      const active1 = makeMockNode('ACT_1', []);
      const active2 = makeMockNode('ACT_2', ['ACT_1', 'TRASHED_NODE']);
      const trashedNode = makeMockNode('TRASHED_NODE', ['ACT_2'], 'subject', false); // Would cycle if active

      const sorted = KnowledgeHierarchyPolicy.computeTopologicalSort([active1, active2, trashedNode]);

      expect(sorted).toHaveLength(2);
      expect(sorted.map((s) => s.id)).toEqual(['ACT_1', 'ACT_2']);
      expect(sorted.map((s) => s.id)).not.toContain('TRASHED_NODE');
    });
  });

  // =========================================================================
  // SCENARIO 7: Large-Scale DAG Performance & Topological Ordering Verification
  // =========================================================================
  describe('7. Large-Scale DAG Performance & Scalability Benchmarks', () => {
    it('executes topological sort on a 60-node multi-layered DAG in under 50ms', () => {
      // 6 layers of 10 nodes each = 60 nodes
      const layers = 6;
      const nodesPerLayer = 10;
      const allBenchmarkNodes: NamedKnowledgeNode[] = [];

      for (let l = 0; l < layers; l++) {
        for (let i = 0; i < nodesPerLayer; i++) {
          const id = `L${l}_N${i}`;
          const prereqs: string[] = [];
          if (l > 0) {
            // Prerequisite on 2 nodes from previous layer
            prereqs.push(`L${l - 1}_N${i % nodesPerLayer}`);
            prereqs.push(`L${l - 1}_N${(i + 1) % nodesPerLayer}`);
          }
          allBenchmarkNodes.push(makeMockNode(id, prereqs));
        }
      }

      expect(allBenchmarkNodes).toHaveLength(60);

      const startTime = performance.now();
      const sorted = KnowledgeHierarchyPolicy.computeTopologicalSort(allBenchmarkNodes);
      const elapsedMs = performance.now() - startTime;

      // 1. Performance constraint: MUST complete in under 50ms
      expect(elapsedMs).toBeLessThan(50);

      // 2. Completeness: all 60 nodes present
      expect(sorted).toHaveLength(60);

      // 3. Mathematical topological order verification:
      // For EVERY node, every prerequisite MUST appear strictly earlier in the sort order!
      const rankMap = new Map(sorted.map((s) => [s.id, s.topologicalRank]));
      for (const node of allBenchmarkNodes) {
        const nodeRank = rankMap.get(node.id)!;
        for (const prereqId of node.prerequisiteIds) {
          const prereqRank = rankMap.get(prereqId)!;
          expect(prereqRank).toBeLessThan(nodeRank);
        }
      }

      // 4. Consecutive ranks from 1 to 60
      const ranks = sorted.map((s) => s.topologicalRank);
      for (let i = 0; i < 60; i++) {
        expect(ranks[i]).toBe(i + 1);
      }
    });

    it('executes topological sort on a 100-node dense DAG in under 50ms', () => {
      // 10 layers of 10 nodes each = 100 nodes
      const layers = 10;
      const nodesPerLayer = 10;
      const nodes100: NamedKnowledgeNode[] = [];

      for (let l = 0; l < layers; l++) {
        for (let i = 0; i < nodesPerLayer; i++) {
          const id = `NODE_${l}_${i}`;
          const prereqs: string[] = [];
          if (l > 0) {
            prereqs.push(`NODE_${l - 1}_${i}`);
            prereqs.push(`NODE_${l - 1}_${(i + 3) % nodesPerLayer}`);
          }
          nodes100.push(makeMockNode(id, prereqs));
        }
      }

      expect(nodes100).toHaveLength(100);

      const startTime = performance.now();
      const sorted = KnowledgeHierarchyPolicy.computeTopologicalSort(nodes100);
      const elapsedMs = performance.now() - startTime;

      expect(elapsedMs).toBeLessThan(50);
      expect(sorted).toHaveLength(100);

      // Verify all edges are topologically forward
      const rankMap = new Map(sorted.map((s) => [s.id, s.topologicalRank]));
      for (const node of nodes100) {
        const nodeRank = rankMap.get(node.id)!;
        for (const prereqId of node.prerequisiteIds) {
          expect(rankMap.get(prereqId)!).toBeLessThan(nodeRank);
        }
      }
    });

    it('performs cycle detection on a 100-node DAG in under 25ms', () => {
      const nodes100: NamedKnowledgeNode[] = [];
      for (let i = 0; i < 100; i++) {
        const prereqs = i > 0 ? [`N_${i - 1}`] : [];
        nodes100.push(makeMockNode(`N_${i}`, prereqs));
      }

      // Valid check on end of chain
      const startValid = performance.now();
      expect(() => {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('N_99', ['N_98'], nodes100);
      }).not.toThrow();
      const elapsedValid = performance.now() - startValid;
      expect(elapsedValid).toBeLessThan(25);

      // Cycle check (N_0 -> N_99 completes full loop)
      const startCycle = performance.now();
      expect(() => {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('N_0', ['N_99'], nodes100);
      }).toThrow(InvariantViolationException);
      const elapsedCycle = performance.now() - startCycle;
      expect(elapsedCycle).toBeLessThan(25);
    });
  });

  // =========================================================================
  // SCENARIO 8: UnitOfWork Rollback Attacks & State Restoration (Guardrail 2)
  // =========================================================================
  describe('8. Knowledge Tree UnitOfWork Rollback Attacks & Aggregate Restoration (Guardrail 2)', () => {
    const setupKnowledgeUoW = () => {
      const eventBus = new InProcessEventBus();
      const disciplineRepo = new InMemoryDisciplineRepository();
      const subjectRepo = new InMemorySubjectRepository();
      const subtopicRepo = new InMemorySubtopicRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [
        disciplineRepo,
        subjectRepo,
        subtopicRepo,
      ]);

      const publishedEvents: DomainEvent[] = [];
      const eventNames = [
        'DisciplineCreated',
        'DisciplineUpdated',
        'DisciplineTrashed',
        'DisciplineRestored',
        'SubjectCreated',
        'SubjectUpdated',
        'SubjectTrashed',
        'SubjectRestored',
        'SubtopicCreated',
        'SubtopicUpdated',
        'SubtopicTrashed',
        'SubtopicRestored',
      ];
      for (const name of eventNames) {
        eventBus.subscribe(name, async (ev) => {
          publishedEvents.push(ev);
        });
      }

      return {
        eventBus,
        disciplineRepo,
        subjectRepo,
        subtopicRepo,
        uow,
        publishedEvents,
      };
    };

    it('ADV-KT-UOW-01: Discipline update rollback: in-place mutations (rename, updateCode, reorder, updateDescription, setPrerequisites) are strictly restored on transaction error', async () => {
      const { disciplineRepo, uow, publishedEvents } = setupKnowledgeUoW();

      const initialDisc = Discipline.create({
        id: 'disc-mutate-1',
        name: 'Direito Constitucional',
        code: 'DIR-CONST',
        orderIndex: 1,
        description: 'Descrição Original da Disciplina',
        prerequisiteIds: [],
        syncMetadata: makeSync('hash-disc-init'),
      });
      await disciplineRepo.save(initialDisc);
      publishedEvents.length = 0;

      const before = await disciplineRepo.findById('disc-mutate-1');
      expect(before?.name).toBe('Direito Constitucional');
      expect(before?.code).toBe('DIR-CONST');
      expect(before?.orderIndex).toBe(1);
      expect(before?.description).toBe('Descrição Original da Disciplina');
      expect(before?.prerequisiteIds).toEqual([]);
      expect(before?.syncMetadata.syncContentHash).toBe('hash-disc-init');

      // Mutate discipline in-place inside transaction and crash
      await expect(
        uow.execute(async (txId) => {
          const disc = await disciplineRepo.findById('disc-mutate-1');
          expect(disc).not.toBeNull();
          disc!.rename('Direito Constitucional Adulterado', makeSync('hash-v2'));
          disc!.updateCode('DIR-CONST-MOD', makeSync('hash-v3'));
          disc!.reorder(99, makeSync('hash-v4'));
          disc!.updateDescription('Descrição Adulterada Ilegalmente', makeSync('hash-v5'));
          disc!.setPrerequisites(['disc-other'], makeSync('hash-v6'));
          await disciplineRepo.save(disc!, txId);
          uow.collectEventsFrom(disc!);

          throw new Error('Explosion before commit in Discipline TX!');
        })
      ).rejects.toThrow('Explosion before commit in Discipline TX!');

      // Post-rollback verification: state restored to pre-transaction snapshot
      const after = await disciplineRepo.findById('disc-mutate-1');
      expect(after).not.toBeNull();
      expect(after?.name).toBe('Direito Constitucional');
      expect(after?.code).toBe('DIR-CONST');
      expect(after?.orderIndex).toBe(1);
      expect(after?.description).toBe('Descrição Original da Disciplina');
      expect(after?.prerequisiteIds).toEqual([]);
      expect(after?.syncMetadata.syncContentHash).toBe('hash-disc-init');

      // Guardrail 2: zero events published on rollback
      expect(publishedEvents.length).toBe(0);
    });

    it('ADV-KT-UOW-02: Subject update rollback: in-place mutations (rename, updateCode, reorder, updateDescription, setPrerequisites) are strictly restored on transaction error', async () => {
      const { subjectRepo, uow, publishedEvents } = setupKnowledgeUoW();

      const initialSubj = Subject.create({
        id: 'subj-mutate-1',
        disciplineId: 'disc-1',
        name: 'Controle de Constitucionalidade',
        code: 'SUBJ-CC',
        orderIndex: 2,
        description: 'Controle concentrado e difuso',
        prerequisiteIds: [],
        syncMetadata: makeSync('hash-subj-init'),
      });
      await subjectRepo.save(initialSubj);
      publishedEvents.length = 0;

      const before = await subjectRepo.findById('subj-mutate-1');
      expect(before?.name).toBe('Controle de Constitucionalidade');
      expect(before?.code).toBe('SUBJ-CC');
      expect(before?.orderIndex).toBe(2);

      await expect(
        uow.execute(async (txId) => {
          const subj = await subjectRepo.findById('subj-mutate-1');
          expect(subj).not.toBeNull();
          subj!.rename('Controle Adulterado Ilegal', makeSync('hash-subj-v2'));
          subj!.updateCode('SUBJ-CC-ILLEGAL', makeSync('hash-subj-v3'));
          subj!.reorder(42, makeSync('hash-subj-v4'));
          subj!.updateDescription('Descrição Subj Corrompida', makeSync('hash-subj-v5'));
          subj!.setPrerequisites(['subj-other'], makeSync('hash-subj-v6'));
          await subjectRepo.save(subj!, txId);
          uow.collectEventsFrom(subj!);

          throw new Error('Explosion before commit in Subject TX!');
        })
      ).rejects.toThrow('Explosion before commit in Subject TX!');

      const after = await subjectRepo.findById('subj-mutate-1');
      expect(after).not.toBeNull();
      expect(after?.name).toBe('Controle de Constitucionalidade');
      expect(after?.code).toBe('SUBJ-CC');
      expect(after?.orderIndex).toBe(2);
      expect(after?.description).toBe('Controle concentrado e difuso');
      expect(after?.prerequisiteIds).toEqual([]);
      expect(after?.syncMetadata.syncContentHash).toBe('hash-subj-init');

      expect(publishedEvents.length).toBe(0);
    });

    it('ADV-KT-UOW-03: Subtopic update rollback: in-place mutations (rename, updateCode, reorder, updateDescription, setPrerequisites) are strictly restored on transaction error', async () => {
      const { subtopicRepo, uow, publishedEvents } = setupKnowledgeUoW();

      const initialSub = Subtopic.create({
        id: 'sub-mutate-1',
        subjectId: 'subj-1',
        parentSubtopicId: null,
        name: 'Ação Direta de Inconstitucionalidade',
        code: 'SUB-ADI',
        orderIndex: 3,
        description: 'ADI perante o STF',
        prerequisiteIds: [],
        syncMetadata: makeSync('hash-sub-init'),
      });
      await subtopicRepo.save(initialSub);
      publishedEvents.length = 0;

      const before = await subtopicRepo.findById('sub-mutate-1');
      expect(before?.name).toBe('Ação Direta de Inconstitucionalidade');
      expect(before?.code).toBe('SUB-ADI');
      expect(before?.orderIndex).toBe(3);

      await expect(
        uow.execute(async (txId) => {
          const sub = await subtopicRepo.findById('sub-mutate-1');
          expect(sub).not.toBeNull();
          sub!.rename('ADI Adulterada', makeSync('hash-sub-v2'));
          sub!.updateCode('SUB-ADI-MUTATED', makeSync('hash-sub-v3'));
          sub!.reorder(77, makeSync('hash-sub-v4'));
          sub!.updateDescription('Descrição Subtopic Adulterada', makeSync('hash-sub-v5'));
          sub!.setPrerequisites(['sub-other'], makeSync('hash-sub-v6'));
          await subtopicRepo.save(sub!, txId);
          uow.collectEventsFrom(sub!);

          throw new Error('Explosion before commit in Subtopic TX!');
        })
      ).rejects.toThrow('Explosion before commit in Subtopic TX!');

      const after = await subtopicRepo.findById('sub-mutate-1');
      expect(after).not.toBeNull();
      expect(after?.name).toBe('Ação Direta de Inconstitucionalidade');
      expect(after?.code).toBe('SUB-ADI');
      expect(after?.orderIndex).toBe(3);
      expect(after?.description).toBe('ADI perante o STF');
      expect(after?.prerequisiteIds).toEqual([]);
      expect(after?.syncMetadata.syncContentHash).toBe('hash-sub-init');

      expect(publishedEvents.length).toBe(0);
    });

    it('ADV-KT-UOW-04: Knowledge Tree soft-deletion rollback: moveToTrash on Discipline/Subject/Subtopic restores active lifecycle on rollback', async () => {
      const { disciplineRepo, subjectRepo, subtopicRepo, uow, publishedEvents } = setupKnowledgeUoW();

      const disc = Discipline.create({ id: 'd-del', name: 'Disc Del', syncMetadata: makeSync() });
      const subj = Subject.create({ id: 's-del', disciplineId: 'd-del', name: 'Subj Del', syncMetadata: makeSync() });
      const sub = Subtopic.create({ id: 'st-del', subjectId: 's-del', name: 'Subtopic Del', syncMetadata: makeSync() });

      await disciplineRepo.save(disc);
      await subjectRepo.save(subj);
      await subtopicRepo.save(sub);
      publishedEvents.length = 0;

      await expect(
        uow.execute(async (txId) => {
          const d = await disciplineRepo.findById('d-del');
          const s = await subjectRepo.findById('s-del');
          const st = await subtopicRepo.findById('st-del');

          const now = new Date().toISOString();
          d!.moveToTrash(now, 'batch-trash', makeSync());
          s!.moveToTrash(now, 'batch-trash', makeSync());
          st!.moveToTrash(now, 'batch-trash', makeSync());

          await disciplineRepo.save(d!, txId);
          await subjectRepo.save(s!, txId);
          await subtopicRepo.save(st!, txId);

          expect((await disciplineRepo.findById('d-del'))?.isActive).toBe(false);
          expect((await subjectRepo.findById('s-del'))?.isActive).toBe(false);
          expect((await subtopicRepo.findById('st-del'))?.isActive).toBe(false);

          throw new Error('Crash during cascade trash!');
        })
      ).rejects.toThrow('Crash during cascade trash!');

      // Post-rollback: all must be restored to ACTIVE
      const dAfter = await disciplineRepo.findById('d-del');
      const sAfter = await subjectRepo.findById('s-del');
      const stAfter = await subtopicRepo.findById('st-del');

      expect(dAfter?.isActive).toBe(true);
      expect(dAfter?.lifecycle.status).toBe('active');
      expect(dAfter?.lifecycle.deletedAt).toBeNull();
      expect(dAfter?.lifecycle.trashBatchId).toBeNull();

      expect(sAfter?.isActive).toBe(true);
      expect(sAfter?.lifecycle.status).toBe('active');

      expect(stAfter?.isActive).toBe(true);
      expect(stAfter?.lifecycle.status).toBe('active');

      expect(publishedEvents.length).toBe(0);
    });

    it('ADV-KT-UOW-05: Multi-repository atomic rollback: simultaneous mutations and creations across all Knowledge Tree repositories leave zero partial state', async () => {
      const { disciplineRepo, subjectRepo, subtopicRepo, uow, publishedEvents } = setupKnowledgeUoW();

      const disc1 = Discipline.create({ id: 'disc-atomic', name: 'Original Name', syncMetadata: makeSync() });
      const subj1 = Subject.create({ id: 'subj-atomic', disciplineId: 'disc-atomic', name: 'Original Subj', syncMetadata: makeSync() });
      await disciplineRepo.save(disc1);
      await subjectRepo.save(subj1);
      publishedEvents.length = 0;

      await expect(
        uow.execute(async (txId) => {
          // Mutate existing discipline
          const d = await disciplineRepo.findById('disc-atomic');
          d!.rename('Mutated Name', makeSync());
          await disciplineRepo.save(d!, txId);
          uow.collectEventsFrom(d!);

          // Delete existing subject
          await subjectRepo.delete('subj-atomic', txId);

          // Create new subtopic
          const newSubtopic = Subtopic.create({
            id: 'st-ghost',
            subjectId: 'subj-atomic',
            name: 'Ghost Subtopic',
            syncMetadata: makeSync(),
          });
          await subtopicRepo.save(newSubtopic, txId);
          uow.collectEventsFrom(newSubtopic);

          throw new Error('Atomic multi-repo crash!');
        })
      ).rejects.toThrow('Atomic multi-repo crash!');

      // 1. Discipline reverted to original name
      const dAfter = await disciplineRepo.findById('disc-atomic');
      expect(dAfter?.name).toBe('Original Name');

      // 2. Deleted subject restored
      const sAfter = await subjectRepo.findById('subj-atomic');
      expect(sAfter).not.toBeNull();
      expect(sAfter?.name).toBe('Original Subj');

      // 3. Ghost subtopic removed
      const stAfter = await subtopicRepo.findById('st-ghost');
      expect(stAfter).toBeNull();

      // 4. Zero events emitted
      expect(publishedEvents.length).toBe(0);
    });
  });
});
