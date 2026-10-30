import { describe, expect, it } from 'vitest';
import { Discipline } from '../Discipline';
import { Subject } from '../Subject';
import { Subtopic } from '../Subtopic';
import { KnowledgeHierarchyPolicy } from '../KnowledgeHierarchyPolicy';
import { Question } from '../../question/Question';
import { TrueFalseContent } from '../../question/QuestionContent';
import { ThematicClassification } from '../../question/ThematicClassification';
import { InMemoryDisciplineRepository } from '../../../infrastructure/repositories/InMemoryDisciplineRepository';
import { InMemorySubjectRepository } from '../../../infrastructure/repositories/InMemorySubjectRepository';
import { InMemorySubtopicRepository } from '../../../infrastructure/repositories/InMemorySubtopicRepository';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { HybridLogicalClock } from '../../shared/HybridLogicalClock';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { InvariantViolationException } from '../../shared/DomainException';
import { DomainEvent } from '../../shared/DomainEvent';
import { KnowledgeApplicationService } from '../../../application/knowledge/KnowledgeApplicationService';

describe('EMPIRICAL CHALLENGER: Knowledge Tree DAG, Depth Limits & UoW Rollback Suite', () => {
  const clock = new HybridLogicalClock('emp-challenger-node');
  const makeSync = (hash = 'sync-hash-initial') =>
    SyncMetadata.createInitial(clock.now().toString(), hash);

  const setupFullEnvironment = () => {
    const eventBus = new InProcessEventBus();
    const disciplineRepo = new InMemoryDisciplineRepository();
    const subjectRepo = new InMemorySubjectRepository();
    const subtopicRepo = new InMemorySubtopicRepository();
    const questionRepo = new InMemoryQuestionRepository();

    const uow = new InMemoryUnitOfWork(eventBus, [
      disciplineRepo,
      subjectRepo,
      subtopicRepo,
      questionRepo,
    ]);

    const service = new KnowledgeApplicationService(
      disciplineRepo,
      subjectRepo,
      subtopicRepo,
      uow
    );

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
      'QuestionCreated',
      'QuestionUpdated',
      'QuestionActivated',
      'QuestionTrashed',
      'QuestionRestored',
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
      questionRepo,
      uow,
      service,
      publishedEvents,
    };
  };

  // =========================================================================
  // CHALLENGE 1: Rollback of Multiple Simultaneous Mutations Across Full Hierarchy
  // =========================================================================
  describe('CHALLENGE 1: Simultaneous Cross-Hierarchy Mutations with Rollback', () => {
    it('ADV-CHALLENGE-01: Full 4-tier tree + Question mutated simultaneously in a single transaction reverts 100% on abort', async () => {
      const env = setupFullEnvironment();

      // 1. Setup base state: D1 -> S1 -> ST1 -> ST2 -> ST3 -> ST4 + Q1
      const disc = Discipline.create({
        id: 'd-root',
        name: 'Direito Administrativo',
        code: 'DIR-ADM',
        orderIndex: 1,
        description: 'Descrição original D1',
        prerequisiteIds: [],
        syncMetadata: makeSync('hash-d1'),
      });

      const subj = Subject.create({
        id: 's-root',
        disciplineId: 'd-root',
        name: 'Atos Administrativos',
        code: 'SUBJ-ATOS',
        orderIndex: 1,
        description: 'Descrição original S1',
        prerequisiteIds: [],
        syncMetadata: makeSync('hash-s1'),
      });

      const st1 = Subtopic.create({
        id: 'st-1',
        subjectId: 's-root',
        parentSubtopicId: null,
        name: 'Requisitos do Ato',
        code: 'ST-REQ',
        orderIndex: 1,
        description: 'Desc ST1',
        syncMetadata: makeSync('hash-st1'),
      });

      const st2 = Subtopic.create({
        id: 'st-2',
        subjectId: 's-root',
        parentSubtopicId: 'st-1',
        name: 'Competência',
        code: 'ST-COMP',
        orderIndex: 1,
        description: 'Desc ST2',
        syncMetadata: makeSync('hash-st2'),
      });

      const st3 = Subtopic.create({
        id: 'st-3',
        subjectId: 's-root',
        parentSubtopicId: 'st-2',
        name: 'Delegação e Avocação',
        code: 'ST-DEL',
        orderIndex: 1,
        description: 'Desc ST3',
        syncMetadata: makeSync('hash-st3'),
      });

      const st4 = Subtopic.create({
        id: 'st-4',
        subjectId: 's-root',
        parentSubtopicId: 'st-3',
        name: 'Competência Exclusiva',
        code: 'ST-EXCL',
        orderIndex: 1,
        description: 'Desc ST4 (Depth 4)',
        syncMetadata: makeSync('hash-st4'),
      });

      const question = Question.createDraft({
        id: 'q-root',
        statement: 'O ato praticado por autoridade incompetente pode ser convalidado?',
        content: new TrueFalseContent([{ id: 'tf-1', statement: 'Item 1', isTrue: true }]),
        difficulty: 'medium',
        classifications: [
          new ThematicClassification({
            disciplineId: 'd-root',
            subjectId: 's-root',
            subtopicId: 'st-4',
            isPrimary: true,
          }),
        ],
        syncMetadata: makeSync('hash-q1'),
      });

      await env.disciplineRepo.save(disc);
      await env.subjectRepo.save(subj);
      await env.subtopicRepo.save(st1);
      await env.subtopicRepo.save(st2);
      await env.subtopicRepo.save(st3);
      await env.subtopicRepo.save(st4);
      await env.questionRepo.save(question);
      env.publishedEvents.length = 0;

      // 2. Execute hostile transaction mutating every single tier in place + creating ghosts + deleting nodes
      await expect(
        env.uow.execute(async (txId) => {
          // Mutate D1
          const d = await env.disciplineRepo.findById('d-root');
          d!.rename('Direito ADULTERADO', makeSync('hash-d1-mut'));
          d!.updateCode('DIR-HACK', makeSync('hash-d1-mut'));
          d!.reorder(999, makeSync('hash-d1-mut'));
          d!.updateDescription('Corrupted desc', makeSync('hash-d1-mut'));
          d!.setPrerequisites(['disc-other'], makeSync('hash-d1-mut'));
          await env.disciplineRepo.save(d!, txId);
          env.uow.collectEventsFrom(d!);

          // Mutate S1
          const s = await env.subjectRepo.findById('s-root');
          s!.rename('Atos ADULTERADOS', makeSync('hash-s1-mut'));
          s!.updateCode('SUBJ-HACK', makeSync('hash-s1-mut'));
          s!.reorder(888, makeSync('hash-s1-mut'));
          s!.setPrerequisites(['subj-other'], makeSync('hash-s1-mut'));
          await env.subjectRepo.save(s!, txId);
          env.uow.collectEventsFrom(s!);

          // Mutate Subtopics
          const sub1 = await env.subtopicRepo.findById('st-1');
          sub1!.rename('Requisitos MUTATED', makeSync('hash-st1-mut'));
          await env.subtopicRepo.save(sub1!, txId);
          env.uow.collectEventsFrom(sub1!);

          const sub4 = await env.subtopicRepo.findById('st-4');
          sub4!.moveToTrash(new Date().toISOString(), 'trash-batch-evil', makeSync('hash-st4-del'));
          await env.subtopicRepo.save(sub4!, txId);
          env.uow.collectEventsFrom(sub4!);

          // Mutate Question
          const q = await env.questionRepo.findById('q-root');
          q!.updateStatement('Statement totalmente corrompido!', makeSync('hash-q1-mut'));
          q!.activate(q!.classifications, makeSync('hash-q1-act'));
          await env.questionRepo.save(q!, txId);
          env.uow.collectEventsFrom(q!);

          // Create ghost entities
          const ghostDisc = Discipline.create({
            id: 'd-ghost',
            name: 'Ghost Discipline',
            syncMetadata: makeSync(),
          });
          await env.disciplineRepo.save(ghostDisc, txId);
          env.uow.collectEventsFrom(ghostDisc);

          const ghostSubj = Subject.create({
            id: 's-ghost',
            disciplineId: 'd-root',
            name: 'Ghost Subject',
            syncMetadata: makeSync(),
          });
          await env.subjectRepo.save(ghostSubj, txId);
          env.uow.collectEventsFrom(ghostSubj);

          // Force failure
          throw new Error('CATASTROPHIC ABORT INSIDE MULTI-TIER TX');
        })
      ).rejects.toThrow('CATASTROPHIC ABORT INSIDE MULTI-TIER TX');

      // 3. Verify ALL entities reverted to their exact initial states
      const dAfter = await env.disciplineRepo.findById('d-root');
      expect(dAfter?.name).toBe('Direito Administrativo');
      expect(dAfter?.code).toBe('DIR-ADM');
      expect(dAfter?.orderIndex).toBe(1);
      expect(dAfter?.description).toBe('Descrição original D1');
      expect(dAfter?.prerequisiteIds).toEqual([]);
      expect(dAfter?.syncMetadata.syncContentHash).toBe('hash-d1');

      const sAfter = await env.subjectRepo.findById('s-root');
      expect(sAfter?.name).toBe('Atos Administrativos');
      expect(sAfter?.code).toBe('SUBJ-ATOS');
      expect(sAfter?.orderIndex).toBe(1);
      expect(sAfter?.prerequisiteIds).toEqual([]);
      expect(sAfter?.syncMetadata.syncContentHash).toBe('hash-s1');

      const st1After = await env.subtopicRepo.findById('st-1');
      expect(st1After?.name).toBe('Requisitos do Ato');

      const st4After = await env.subtopicRepo.findById('st-4');
      expect(st4After?.isActive).toBe(true);
      expect(st4After?.lifecycle.status).toBe('active');
      expect(st4After?.lifecycle.deletedAt).toBeNull();

      const qAfter = await env.questionRepo.findById('q-root');
      expect(qAfter?.statement).toBe('O ato praticado por autoridade incompetente pode ser convalidado?');
      expect(qAfter?.publicationStatus).toBe('draft');
      expect(qAfter?.version).toBe(1);

      // 4. Ghost entities must be completely absent
      expect(await env.disciplineRepo.findById('d-ghost')).toBeNull();
      expect(await env.subjectRepo.findById('s-ghost')).toBeNull();

      // 5. Zero domain events published
      expect(env.publishedEvents.length).toBe(0);
    });

    it('ADV-CHALLENGE-02: Sequential committed transactions followed by an aborted transaction preserve committed state', async () => {
      const env = setupFullEnvironment();

      // Transaction 1: Commit creation
      await env.uow.execute(async (txId) => {
        const d = Discipline.create({
          id: 'd-seq',
          name: 'Direito Penal',
          syncMetadata: makeSync('tx1'),
        });
        await env.disciplineRepo.save(d, txId);
        env.uow.collectEventsFrom(d);
      });

      expect(env.publishedEvents.length).toBe(1);
      env.publishedEvents.length = 0;

      // Transaction 2: Commit modification
      await env.uow.execute(async (txId) => {
        const d = await env.disciplineRepo.findById('d-seq');
        d!.rename('Direito Penal Parte Geral', makeSync('tx2'));
        d!.updateCode('DP-PG', makeSync('tx2'));
        await env.disciplineRepo.save(d!, txId);
        env.uow.collectEventsFrom(d!);
      });

      expect(env.publishedEvents.length).toBe(1);
      env.publishedEvents.length = 0;

      // Transaction 3: Aborted modification
      await expect(
        env.uow.execute(async (txId) => {
          const d = await env.disciplineRepo.findById('d-seq');
          d!.rename('Direito Penal Adulterado', makeSync('tx3'));
          await env.disciplineRepo.save(d!, txId);
          env.uow.collectEventsFrom(d!);
          throw new Error('TX3 Abort');
        })
      ).rejects.toThrow('TX3 Abort');

      // State must be strictly from Transaction 2
      const dAfter = await env.disciplineRepo.findById('d-seq');
      expect(dAfter?.name).toBe('Direito Penal Parte Geral');
      expect(dAfter?.code).toBe('DP-PG');
      expect(dAfter?.syncMetadata.syncContentHash).toBe('tx2');
      expect(env.publishedEvents.length).toBe(0);

      // Transaction 4: Subsequent commit succeeds normally
      await env.uow.execute(async (txId) => {
        const d = await env.disciplineRepo.findById('d-seq');
        d!.rename('Direito Penal e Processual Penal', makeSync('tx4'));
        await env.disciplineRepo.save(d!, txId);
        env.uow.collectEventsFrom(d!);
      });

      const dFinal = await env.disciplineRepo.findById('d-seq');
      expect(dFinal?.name).toBe('Direito Penal e Processual Penal');
      expect(env.publishedEvents.length).toBe(1);
    });
  });

  // =========================================================================
  // CHALLENGE 2: Circular Prerequisite Updates Inside Rolled-Back Transactions
  // =========================================================================
  describe('CHALLENGE 2: Circular Prerequisite Updates Inside Rolled-Back Transactions', () => {
    it('ADV-CHALLENGE-03: Multi-node circular dependency formation inside UoW throws K-03, rolls back, and leaves DAG 100% acyclic', async () => {
      const env = setupFullEnvironment();

      // Create an acyclic chain: A -> B -> C -> D
      // D has no prereqs; C requires D; B requires C; A requires B
      const nodeD = Discipline.create({ id: 'D', name: 'Disc D', syncMetadata: makeSync() });
      const nodeC = Discipline.create({ id: 'C', name: 'Disc C', prerequisiteIds: ['D'], syncMetadata: makeSync() });
      const nodeB = Discipline.create({ id: 'B', name: 'Disc B', prerequisiteIds: ['C'], syncMetadata: makeSync() });
      const nodeA = Discipline.create({ id: 'A', name: 'Disc A', prerequisiteIds: ['B'], syncMetadata: makeSync() });

      await env.disciplineRepo.save(nodeD);
      await env.disciplineRepo.save(nodeC);
      await env.disciplineRepo.save(nodeB);
      await env.disciplineRepo.save(nodeA);
      env.publishedEvents.length = 0;

      // Inside a transaction: attempt to introduce back-edge D -> A (creating A -> B -> C -> D -> A)
      await expect(
        env.uow.execute(async (txId) => {
          const d = await env.disciplineRepo.findById('D');
          expect(d).not.toBeNull();

          // Mutate D in-place
          d!.rename('Disc D Mutated', makeSync('mut-d'));
          d!.setPrerequisites(['A'], makeSync('mut-d-prereq'));
          await env.disciplineRepo.save(d!, txId);
          env.uow.collectEventsFrom(d!);

          // Also mutate A in-place
          const a = await env.disciplineRepo.findById('A');
          a!.rename('Disc A Mutated', makeSync('mut-a'));
          await env.disciplineRepo.save(a!, txId);
          env.uow.collectEventsFrom(a!);

          // Enforce cycle check on the proposed state
          const allDisciplines = await env.disciplineRepo.listAll(false);
          KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('D', ['A'], allDisciplines);

          return 'ok';
        })
      ).rejects.toThrow(InvariantViolationException);

      // Post-rollback verification:
      const dAfter = await env.disciplineRepo.findById('D');
      expect(dAfter?.name).toBe('Disc D');
      expect(dAfter?.prerequisiteIds).toEqual([]); // Must NOT have 'A'

      const aAfter = await env.disciplineRepo.findById('A');
      expect(aAfter?.name).toBe('Disc A');
      expect(aAfter?.prerequisiteIds).toEqual(['B']);

      // Ensure topological sort succeeds cleanly on current repo state
      const allActive = await env.disciplineRepo.listAll(false);
      const sorted = KnowledgeHierarchyPolicy.computeTopologicalSort(allActive);
      expect(sorted).toHaveLength(4);

      const rankMap = new Map(sorted.map((s) => [s.id, s.topologicalRank]));
      expect(rankMap.get('D')!).toBeLessThan(rankMap.get('C')!);
      expect(rankMap.get('C')!).toBeLessThan(rankMap.get('B')!);
      expect(rankMap.get('B')!).toBeLessThan(rankMap.get('A')!);

      expect(env.publishedEvents.length).toBe(0);
    });

    it('ADV-CHALLENGE-04: Service updateDiscipline strictly rejects circular prerequisite, rolls back UoW, and does not alter store', async () => {
      const env = setupFullEnvironment();

      const d1 = await env.service.createDiscipline({ id: 'disc-1', name: 'Direito Tributário' });
      const d2 = await env.service.createDiscipline({
        id: 'disc-2',
        name: 'Processo Tributário',
        prerequisiteIds: ['disc-1'],
      });

      expect(d1.prerequisiteIds).toEqual([]);
      expect(d2.prerequisiteIds).toEqual(['disc-1']);

      // Attempt circular update: make disc-1 depend on disc-2
      await expect(
        env.service.updateDiscipline({
          id: 'disc-1',
          prerequisiteIds: ['disc-2'],
        })
      ).rejects.toThrow(InvariantViolationException);

      // Verify disc-1 was NOT updated
      const d1After = await env.disciplineRepo.findById('disc-1');
      expect(d1After?.prerequisiteIds).toEqual([]);

      const d2After = await env.disciplineRepo.findById('disc-2');
      expect(d2After?.prerequisiteIds).toEqual(['disc-1']);
    });
  });

  // =========================================================================
  // CHALLENGE 3: Depth Limit Boundary Conditions (K-06)
  // =========================================================================
  describe('CHALLENGE 3: Subtopic Depth Limit Boundary Conditions (K-06)', () => {
    it('ADV-CHALLENGE-05: Exact depth boundary traversal: Depth 1 through 4 pass, Depth 5 rejected, rollback preserves tree', async () => {
      const env = setupFullEnvironment();

      const disc = await env.service.createDiscipline({ id: 'd-bio', name: 'Biologia' });
      const subj = await env.service.createSubject({ id: 's-gen', disciplineId: disc.id, name: 'Genética' });

      // Depth 1: direct child of subject
      const st1 = await env.service.createSubtopic({
        id: 'st-d1',
        subjectId: subj.id,
        parentSubtopicId: null,
        name: 'Genética Molecular',
      });
      expect(st1.depth).toBe(1);

      // Depth 2: child of st1
      const st2 = await env.service.createSubtopic({
        id: 'st-d2',
        subjectId: subj.id,
        parentSubtopicId: 'st-d1',
        name: 'Ácidos Nucleicos',
      });
      expect(st2.depth).toBe(2);

      // Depth 3: child of st2
      const st3 = await env.service.createSubtopic({
        id: 'st-d3',
        subjectId: subj.id,
        parentSubtopicId: 'st-d2',
        name: 'Estrutura do DNA',
      });
      expect(st3.depth).toBe(3);

      // Depth 4: child of st3 (MAXIMUM PERMISSIBLE DEPTH)
      const st4 = await env.service.createSubtopic({
        id: 'st-d4',
        subjectId: subj.id,
        parentSubtopicId: 'st-d3',
        name: 'Pontes de Hidrogênio',
      });
      expect(st4.depth).toBe(4);

      // Depth 5: Attempting child of st4 MUST THROW InvariantViolationException ('K-06')
      await expect(
        env.service.createSubtopic({
          id: 'st-d5-illegal',
          subjectId: subj.id,
          parentSubtopicId: 'st-d4',
          name: 'Emparelhamento A-T e C-G Ilegal',
        })
      ).rejects.toThrow(InvariantViolationException);

      // Verify st-d5-illegal was rolled back and is NOT in repo
      const st5Ghost = await env.subtopicRepo.findById('st-d5-illegal');
      expect(st5Ghost).toBeNull();

      // Tree must still have exactly 4 subtopics
      const allSubtopics = await env.subtopicRepo.findBySubjectId(subj.id, false);
      expect(allSubtopics).toHaveLength(4);
    });

    it('ADV-CHALLENGE-06: Asymmetric branched tree depth limit enforcement', async () => {
      const env = setupFullEnvironment();

      const disc = await env.service.createDiscipline({ id: 'd-mat', name: 'Matemática' });
      const subj = await env.service.createSubject({ id: 's-calc', disciplineId: disc.id, name: 'Cálculo' });

      // Branch A: reaches Depth 4
      await env.service.createSubtopic({ id: 'a1', subjectId: subj.id, parentSubtopicId: null, name: 'Branch A1' });
      await env.service.createSubtopic({ id: 'a2', subjectId: subj.id, parentSubtopicId: 'a1', name: 'Branch A2' });
      await env.service.createSubtopic({ id: 'a3', subjectId: subj.id, parentSubtopicId: 'a2', name: 'Branch A3' });
      await env.service.createSubtopic({ id: 'a4', subjectId: subj.id, parentSubtopicId: 'a3', name: 'Branch A4' });

      // Branch B: only reaches Depth 2
      await env.service.createSubtopic({ id: 'b1', subjectId: subj.id, parentSubtopicId: null, name: 'Branch B1' });
      const b2 = await env.service.createSubtopic({ id: 'b2', subjectId: subj.id, parentSubtopicId: 'b1', name: 'Branch B2' });
      expect(b2.depth).toBe(2);

      // Adding under B2 (will be Depth 3) MUST SUCCEED even though Branch A is at Depth 4
      const b3 = await env.service.createSubtopic({ id: 'b3', subjectId: subj.id, parentSubtopicId: 'b2', name: 'Branch B3' });
      expect(b3.depth).toBe(3);

      // Adding under B3 (will be Depth 4) MUST SUCCEED
      const b4 = await env.service.createSubtopic({ id: 'b4', subjectId: subj.id, parentSubtopicId: 'b3', name: 'Branch B4' });
      expect(b4.depth).toBe(4);

      // Adding under A4 (Depth 5) MUST FAIL
      await expect(
        env.service.createSubtopic({ id: 'a5-bad', subjectId: subj.id, parentSubtopicId: 'a4', name: 'Branch A5' })
      ).rejects.toThrow(InvariantViolationException);

      // Adding under B4 (Depth 5) MUST FAIL
      await expect(
        env.service.createSubtopic({ id: 'b5-bad', subjectId: subj.id, parentSubtopicId: 'b4', name: 'Branch B5' })
      ).rejects.toThrow(InvariantViolationException);
    });

    it('ADV-CHALLENGE-07: Inactive parent subtopic prevents child addition (K-02)', async () => {
      const env = setupFullEnvironment();

      const disc = await env.service.createDiscipline({ id: 'd-fis', name: 'Física' });
      const subj = await env.service.createSubject({ id: 's-mec', disciplineId: disc.id, name: 'Mecânica' });

      const st1 = await env.service.createSubtopic({
        id: 'st-cinematica',
        subjectId: subj.id,
        name: 'Cinemática',
      });

      // Move st1 to trash
      await env.uow.execute(async (txId) => {
        const item = await env.subtopicRepo.findById(st1.id);
        item!.moveToTrash(new Date().toISOString(), 'trash-1', makeSync());
        await env.subtopicRepo.save(item!, txId);
      });

      // Attempting to create child under trashed parent must fail with K-02
      await expect(
        env.service.createSubtopic({
          id: 'st-mru',
          subjectId: subj.id,
          parentSubtopicId: st1.id,
          name: 'Movimento Retilíneo Uniforme',
        })
      ).rejects.toThrow(InvariantViolationException);
    });
  });

  // =========================================================================
  // CHALLENGE 4: Stress Harness for Complex DAG Topological Ranking & Rollback
  // =========================================================================
  describe('CHALLENGE 4: Complex DAG Stress Harness with High-Order Confluence', () => {
    it('ADV-CHALLENGE-08: Highly confluent 20-node DAG verifies exact topological ordering and rollback resilience', async () => {
      const env = setupFullEnvironment();

      // Create a 20-node DAG in 4 layers:
      // Layer 0: 5 root nodes (R0..R4)
      // Layer 1: 5 nodes (M0..M4) each depending on 2 roots
      // Layer 2: 5 nodes (S0..S4) each depending on 2 Layer 1 nodes
      // Layer 3: 5 sink nodes (K0..K4) each depending on 2 Layer 2 nodes
      const allNodes: Discipline[] = [];

      for (let i = 0; i < 5; i++) {
        allNodes.push(Discipline.create({ id: `R${i}`, name: `Root ${i}`, syncMetadata: makeSync() }));
      }
      for (let i = 0; i < 5; i++) {
        allNodes.push(
          Discipline.create({
            id: `M${i}`,
            name: `Mid ${i}`,
            prerequisiteIds: [`R${i}`, `R${(i + 1) % 5}`],
            syncMetadata: makeSync(),
          })
        );
      }
      for (let i = 0; i < 5; i++) {
        allNodes.push(
          Discipline.create({
            id: `S${i}`,
            name: `SubMid ${i}`,
            prerequisiteIds: [`M${i}`, `M${(i + 1) % 5}`],
            syncMetadata: makeSync(),
          })
        );
      }
      for (let i = 0; i < 5; i++) {
        allNodes.push(
          Discipline.create({
            id: `K${i}`,
            name: `Sink ${i}`,
            prerequisiteIds: [`S${i}`, `S${(i + 1) % 5}`],
            syncMetadata: makeSync(),
          })
        );
      }

      for (const n of allNodes) {
        await env.disciplineRepo.save(n);
      }

      // 1. Verify acyclic DAG and topological order
      const initialSort = KnowledgeHierarchyPolicy.computeTopologicalSort(allNodes);
      expect(initialSort).toHaveLength(20);

      const rankMap = new Map(initialSort.map((s) => [s.id, s.topologicalRank]));
      for (const n of allNodes) {
        const nodeRank = rankMap.get(n.id)!;
        for (const prereq of n.prerequisiteIds) {
          expect(rankMap.get(prereq)!).toBeLessThan(nodeRank);
        }
      }

      // 2. Transaction that mutates 10 nodes across all layers and adds a cycle (K0 -> R0), then rolls back
      await expect(
        env.uow.execute(async (txId) => {
          for (let i = 0; i < 5; i++) {
            const r = await env.disciplineRepo.findById(`R${i}`);
            r!.rename(`Mutated Root ${i}`, makeSync());
            await env.disciplineRepo.save(r!, txId);
            env.uow.collectEventsFrom(r!);
          }

          // Introduce a back edge from R0 to K0
          const r0 = await env.disciplineRepo.findById('R0');
          r0!.setPrerequisites(['K0'], makeSync());
          await env.disciplineRepo.save(r0!, txId);
          env.uow.collectEventsFrom(r0!);

          const currentNodes = await env.disciplineRepo.listAll(false);
          KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('R0', ['K0'], currentNodes);
        })
      ).rejects.toThrow(InvariantViolationException);

      // 3. Verify ALL 20 nodes are completely restored
      const afterNodes = await env.disciplineRepo.listAll(false);
      expect(afterNodes).toHaveLength(20);

      for (let i = 0; i < 5; i++) {
        const r = await env.disciplineRepo.findById(`R${i}`);
        expect(r?.name).toBe(`Root ${i}`);
        expect(r?.prerequisiteIds).toEqual([]);
      }

      // 4. Verify topological order is identical to pre-transaction order
      const postSort = KnowledgeHierarchyPolicy.computeTopologicalSort(afterNodes);
      expect(postSort.map((s) => s.id)).toEqual(initialSort.map((s) => s.id));
    });
  });

  // =========================================================================
  // CHALLENGE 5: Deep Reference Isolation, Cross-Discipline & Cascade Rollback
  // =========================================================================
  describe('CHALLENGE 5: Deep Reference Isolation, Cross-Discipline & Cascade Rollback', () => {
    it('ADV-CHALLENGE-09: 6-hop circular prerequisite chain (D1->D2->D3->D4->D5->D6->D1) detects cycle, rolls back, and leaves chain intact', async () => {
      const env = setupFullEnvironment();

      const nodes: Discipline[] = [];
      for (let i = 1; i <= 6; i++) {
        const prereqs = i > 1 ? [`D${i - 1}`] : [];
        nodes.push(Discipline.create({ id: `D${i}`, name: `Discipline ${i}`, prerequisiteIds: prereqs, syncMetadata: makeSync() }));
      }
      for (const n of nodes) {
        await env.disciplineRepo.save(n);
      }

      // Propose D1 -> D6 inside transaction (completing 6-hop cycle)
      await expect(
        env.uow.execute(async (txId) => {
          const d1 = await env.disciplineRepo.findById('D1');
          d1!.setPrerequisites(['D6'], makeSync());
          await env.disciplineRepo.save(d1!, txId);

          const current = await env.disciplineRepo.listAll(false);
          KnowledgeHierarchyPolicy.assertAcyclicPrerequisites('D1', ['D6'], current);
        })
      ).rejects.toThrow(InvariantViolationException);

      const d1After = await env.disciplineRepo.findById('D1');
      expect(d1After?.prerequisiteIds).toEqual([]);
    });

    it('ADV-CHALLENGE-10: Cross-discipline prerequisite ban (K-07) rollback preserves subject prerequisites', async () => {
      const env = setupFullEnvironment();

      const dLaw = await env.service.createDiscipline({ id: 'd-law', name: 'Direito' });
      const dMed = await env.service.createDiscipline({ id: 'd-med', name: 'Medicina' });

      const sLaw = await env.service.createSubject({ id: 's-law-1', disciplineId: dLaw.id, name: 'Constitucional' });
      const sMed = await env.service.createSubject({ id: 's-med-1', disciplineId: dMed.id, name: 'Anatomia' });

      // Attempt to make sLaw depend on sMed (cross-discipline prerequisite violation K-07)
      await expect(
        env.service.updateSubject({
          id: sLaw.id,
          prerequisiteIds: [sMed.id],
        })
      ).rejects.toThrow(InvariantViolationException);

      const sLawAfter = await env.subjectRepo.findById(sLaw.id);
      expect(sLawAfter?.prerequisiteIds).toEqual([]);
    });

    it('ADV-CHALLENGE-11: Mutated aggregate instance reference held outside transaction cannot taint repository after rollback', async () => {
      const env = setupFullEnvironment();

      const dInit = Discipline.create({
        id: 'd-ref-leak',
        name: 'Initial Pristine Name',
        syncMetadata: makeSync('pristine'),
      });
      await env.disciplineRepo.save(dInit);

      // Caller holds reference outside transaction
      const externalRef = await env.disciplineRepo.findById('d-ref-leak');
      expect(externalRef).not.toBeNull();

      await expect(
        env.uow.execute(async (txId) => {
          // Mutate the external reference in-place
          externalRef!.rename('MUTATED EXTERNAL LEAK', makeSync('corrupt'));
          await env.disciplineRepo.save(externalRef!, txId);

          throw new Error('Abort transaction');
        })
      ).rejects.toThrow('Abort transaction');

      // The repository MUST return the restored aggregate with original pristine state!
      const freshFromRepo = await env.disciplineRepo.findById('d-ref-leak');
      expect(freshFromRepo?.name).toBe('Initial Pristine Name');
      expect(freshFromRepo?.syncMetadata.syncContentHash).toBe('pristine');

      // Even if caller further mutates externalRef on the heap, fresh query is isolated
      externalRef!.rename('FURTHER MUTATION POST ROLLBACK', makeSync('corrupt-2'));
      const freshAgain = await env.disciplineRepo.findById('d-ref-leak');
      expect(freshAgain?.name).toBe('Initial Pristine Name');
    });

    it('ADV-CHALLENGE-12: Cascade soft-deletion rollback: full hierarchy deactivation aborted mid-stream restores all active states', async () => {
      const env = setupFullEnvironment();

      const disc = Discipline.create({ id: 'd-casc', name: 'Direito Civil', syncMetadata: makeSync() });
      const subj1 = Subject.create({ id: 's-casc-1', disciplineId: 'd-casc', name: 'Contratos', syncMetadata: makeSync() });
      const subj2 = Subject.create({ id: 's-casc-2', disciplineId: 'd-casc', name: 'Família', syncMetadata: makeSync() });
      const st1 = Subtopic.create({ id: 'st-casc-1', subjectId: 's-casc-1', name: 'Compra e Venda', syncMetadata: makeSync() });
      const st2 = Subtopic.create({ id: 'st-casc-2', subjectId: 's-casc-2', name: 'Casamento', syncMetadata: makeSync() });

      await env.disciplineRepo.save(disc);
      await env.subjectRepo.save(subj1);
      await env.subjectRepo.save(subj2);
      await env.subtopicRepo.save(st1);
      await env.subtopicRepo.save(st2);
      env.publishedEvents.length = 0;

      await expect(
        env.uow.execute(async (txId) => {
          const now = new Date().toISOString();
          const batch = 'trash-batch-test';

          disc.moveToTrash(now, batch, makeSync());
          subj1.moveToTrash(now, batch, makeSync());
          subj2.moveToTrash(now, batch, makeSync());
          st1.moveToTrash(now, batch, makeSync());
          st2.moveToTrash(now, batch, makeSync());

          await env.disciplineRepo.save(disc, txId);
          await env.subjectRepo.save(subj1, txId);
          await env.subjectRepo.save(subj2, txId);
          await env.subtopicRepo.save(st1, txId);
          await env.subtopicRepo.save(st2, txId);

          env.uow.collectEventsFrom(disc);
          env.uow.collectEventsFrom(subj1);
          env.uow.collectEventsFrom(subj2);
          env.uow.collectEventsFrom(st1);
          env.uow.collectEventsFrom(st2);

          throw new Error('Mid-cascade crash!');
        })
      ).rejects.toThrow('Mid-cascade crash!');

      // All 5 must be active
      expect((await env.disciplineRepo.findById('d-casc'))?.isActive).toBe(true);
      expect((await env.subjectRepo.findById('s-casc-1'))?.isActive).toBe(true);
      expect((await env.subjectRepo.findById('s-casc-2'))?.isActive).toBe(true);
      expect((await env.subtopicRepo.findById('st-casc-1'))?.isActive).toBe(true);
      expect((await env.subtopicRepo.findById('st-casc-2'))?.isActive).toBe(true);

      // Event bus must be clean
      expect(env.publishedEvents.length).toBe(0);
    });

    it('ADV-CHALLENGE-13: EventBus strictly isolates aborted events across multiple failed transactions without leakage to subsequent successful transactions', async () => {
      const env = setupFullEnvironment();

      // Attempt 1: fails
      await expect(
        env.uow.execute(async (txId) => {
          const d = Discipline.create({ id: 'd-fail-1', name: 'Fail 1', syncMetadata: makeSync() });
          await env.disciplineRepo.save(d, txId);
          env.uow.collectEventsFrom(d);
          throw new Error('Failure 1');
        })
      ).rejects.toThrow('Failure 1');

      // Attempt 2: fails
      await expect(
        env.uow.execute(async (txId) => {
          const d = Discipline.create({ id: 'd-fail-2', name: 'Fail 2', syncMetadata: makeSync() });
          await env.disciplineRepo.save(d, txId);
          env.uow.collectEventsFrom(d);
          throw new Error('Failure 2');
        })
      ).rejects.toThrow('Failure 2');

      expect(env.publishedEvents.length).toBe(0);

      // Attempt 3: succeeds
      await env.uow.execute(async (txId) => {
        const d = Discipline.create({ id: 'd-success', name: 'Success Disc', syncMetadata: makeSync() });
        await env.disciplineRepo.save(d, txId);
        env.uow.collectEventsFrom(d);
      });

      // ONLY the event from Attempt 3 must be published!
      expect(env.publishedEvents.length).toBe(1);
      expect((env.publishedEvents[0] as any).aggregateId).toBe('d-success');
    });
  });
});

