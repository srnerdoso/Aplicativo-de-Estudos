import { describe, expect, it } from 'vitest';
import { InvariantViolationException } from '../../shared/DomainException';
import { HybridLogicalClock } from '../../shared/HybridLogicalClock';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Question } from '../Question';
import {
  AssertionReasoningContent,
  MultipleChoiceContent,
  OpenEndedContent,
  SingleChoiceContent,
  TrueFalseContent,
} from '../QuestionContent';
import { QuestionSnapshot } from '../QuestionSnapshot';
import { ThematicClassification } from '../ThematicClassification';
import { InMemoryQuestionRepository } from '../../../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemoryDisciplineRepository } from '../../../infrastructure/repositories/InMemoryDisciplineRepository';
import { InMemorySubjectRepository } from '../../../infrastructure/repositories/InMemorySubjectRepository';
import { InMemorySubtopicRepository } from '../../../infrastructure/repositories/InMemorySubtopicRepository';
import { InMemoryUnitOfWork } from '../../../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../../infrastructure/events/InProcessEventBus';
import { Discipline } from '../../knowledge/Discipline';
import { Subject } from '../../knowledge/Subject';
import { Subtopic } from '../../knowledge/Subtopic';
import { DomainEvent } from '../../shared/DomainEvent';

describe('CHALLENGER ITERATION 3: BC-01 Remediation Stress Harness', () => {
  const clock = new HybridLogicalClock('challenger-iter3');
  const makeSync = () => SyncMetadata.createInitial(clock.now().toString(), 'hash-chal');

  const makeClassification = (isPrimary = true) =>
    new ThematicClassification({
      disciplineId: 'disc-dir-adm',
      subjectId: 'subj-licitacoes',
      subtopicId: null,
      isPrimary,
    });

  const setupFullEnvironment = () => {
    const eventBus = new InProcessEventBus();
    const questionRepo = new InMemoryQuestionRepository();
    const disciplineRepo = new InMemoryDisciplineRepository();
    const subjectRepo = new InMemorySubjectRepository();
    const subtopicRepo = new InMemorySubtopicRepository();

    const uow = new InMemoryUnitOfWork(eventBus, [
      questionRepo,
      disciplineRepo,
      subjectRepo,
      subtopicRepo,
    ]);

    const publishedEvents: DomainEvent[] = [];
    eventBus.subscribe('QuestionCreated', async (ev) => { publishedEvents.push(ev); });
    eventBus.subscribe('QuestionContentEdited', async (ev) => { publishedEvents.push(ev); });
    eventBus.subscribe('QuestionStatusChanged', async (ev) => { publishedEvents.push(ev); });
    eventBus.subscribe('QuestionActivated', async (ev) => { publishedEvents.push(ev); });
    eventBus.subscribe('QuestionTrashed', async (ev) => { publishedEvents.push(ev); });
    eventBus.subscribe('QuestionRestored', async (ev) => { publishedEvents.push(ev); });
    eventBus.subscribe('DisciplineCreated', async (ev) => { publishedEvents.push(ev); });
    eventBus.subscribe('SubjectCreated', async (ev) => { publishedEvents.push(ev); });
    eventBus.subscribe('SubtopicCreated', async (ev) => { publishedEvents.push(ev); });

    return {
      eventBus,
      questionRepo,
      disciplineRepo,
      subjectRepo,
      subtopicRepo,
      uow,
      publishedEvents,
    };
  };

  // =========================================================================
  // 1. ADV-UOW-02 EMPIRICAL RE-VERIFICATION & UoW ROLLBACK ATOMICITY
  // =========================================================================
  describe('1. ADV-UOW-02 Deep Challenge & UnitOfWork Rollback Atomicity', () => {
    it('ADV-CHAL-01: Re-executing exact ADV-UOW-02 scenario verifies line 976 passes: after?.version === 1', async () => {
      const { questionRepo, uow, publishedEvents } = setupFullEnvironment();

      const initialQ = Question.createPublished({
        id: 'q-adv-uow-02',
        statement: 'Enunciado Original V1',
        difficulty: 'medium',
        content: new SingleChoiceContent(
          [
            { id: 'a', text: 'A' },
            { id: 'b', text: 'B' },
          ],
          'a'
        ),
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      await questionRepo.save(initialQ);
      publishedEvents.length = 0;

      const before = await questionRepo.findById('q-adv-uow-02');
      expect(before?.version).toBe(1);
      expect(before?.statement).toBe('Enunciado Original V1');

      // Aborting transaction
      await expect(
        uow.execute(async (txId) => {
          const q = await questionRepo.findById('q-adv-uow-02');
          expect(q).not.toBeNull();
          q!.updateStatement('Enunciado Ilegal V2', makeSync());
          await questionRepo.save(q!, txId);
          uow.collectEventsFrom(q!);

          throw new Error('Explosion before commit!');
        })
      ).rejects.toThrow('Explosion before commit!');

      // Post-rollback assertions: EXACT LINE 976 CHECK
      const after = await questionRepo.findById('q-adv-uow-02');
      expect(after).not.toBeNull();
      expect(after?.version).toBe(1);
      expect(after?.statement).toBe('Enunciado Original V1');
      expect(publishedEvents.length).toBe(0);
    });

    it('ADV-CHAL-02: Unsaved in-place aggregate mutation: rollback restores repository even if save() was never called', async () => {
      const { questionRepo, uow } = setupFullEnvironment();

      const q = Question.createPublished({
        id: 'q-unsaved-mutation',
        statement: 'Statement V1 Intact',
        difficulty: 'easy',
        content: new SingleChoiceContent(
          [
            { id: '1', text: 'X' },
            { id: '2', text: 'Y' },
          ],
          '1'
        ),
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      await questionRepo.save(q);

      await expect(
        uow.execute(async () => {
          const loaded = await questionRepo.findById('q-unsaved-mutation');
          expect(loaded).not.toBeNull();
          // Sneaky in-place mutation without calling questionRepo.save()!
          loaded!.updateStatement('Tainted in heap memory', makeSync());
          loaded!.updateExplanation('Tainted explanation', makeSync());
          expect(loaded!.version).toBe(2);

          throw new Error('Crash without save!');
        })
      ).rejects.toThrow('Crash without save!');

      // After rollback, repository must return a clean, restored clone with V1
      const restored = await questionRepo.findById('q-unsaved-mutation');
      expect(restored).not.toBeNull();
      expect(restored?.version).toBe(1);
      expect(restored?.statement).toBe('Statement V1 Intact');
      expect(restored?.explanation).not.toBe('Tainted explanation');
    });

    it('ADV-CHAL-03: Content mutation & QuestionType alteration rollback: original Value Object is restored', async () => {
      const { questionRepo, uow } = setupFullEnvironment();

      const q = Question.createPublished({
        id: 'q-type-change-rollback',
        statement: 'Single Choice Statement',
        difficulty: 'hard',
        content: new SingleChoiceContent(
          [
            { id: 'sc-1', text: 'Option 1' },
            { id: 'sc-2', text: 'Option 2' },
          ],
          'sc-1'
        ),
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      await questionRepo.save(q);

      await expect(
        uow.execute(async (txId) => {
          const loaded = await questionRepo.findById('q-type-change-rollback');
          // Mutate content to MultipleChoiceContent
          loaded!.updateContent(
            new MultipleChoiceContent(
              [
                { id: 'mc-1', text: 'MC 1' },
                { id: 'mc-2', text: 'MC 2' },
              ],
              ['mc-1', 'mc-2']
            ),
            makeSync()
          );
          await questionRepo.save(loaded!, txId);

          expect(loaded!.version).toBe(2);
          expect(loaded!.kind).toBe('multiple_choice');

          throw new Error('Crash after content update!');
        })
      ).rejects.toThrow('Crash after content update!');

      const after = await questionRepo.findById('q-type-change-rollback');
      expect(after?.version).toBe(1);
      expect(after?.kind).toBe('single_choice');
      expect(after?.content.questionType).toBe('single_choice');
      expect(after?.correctOptionId).toBe('sc-1');
      expect(after?.correctOptionIds).toBeUndefined();
    });

    it('ADV-CHAL-04: HistoricalSnapshots isolation: snapshots created during rolled-back transaction are purged', async () => {
      const { questionRepo, uow } = setupFullEnvironment();

      const q = Question.createPublished({
        id: 'q-historical-isolation',
        statement: 'V1 Statement',
        difficulty: 'medium',
        content: new SingleChoiceContent(
          [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          '1'
        ),
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      await questionRepo.save(q);

      // Verify V1 snapshot exists initially
      const snapV1Before = await questionRepo.findSnapshotByIdAndVersion('q-historical-isolation', 1);
      expect(snapV1Before).not.toBeNull();
      expect(snapV1Before?.version).toBe(1);

      await expect(
        uow.execute(async (txId) => {
          const loaded = await questionRepo.findById('q-historical-isolation');
          loaded!.updateStatement('V2 Statement In Flight', makeSync());
          await questionRepo.save(loaded!, txId);

          // During transaction, V2 snapshot is visible
          const snapV2InFlight = await questionRepo.findSnapshotByIdAndVersion('q-historical-isolation', 2);
          expect(snapV2InFlight).not.toBeNull();
          expect(snapV2InFlight?.statement).toBe('V2 Statement In Flight');

          throw new Error('Crash before committing historical snapshot!');
        })
      ).rejects.toThrow('Crash before committing historical snapshot!');

      // Post-rollback: V2 snapshot MUST BE PURGED from historicalSnapshots map!
      const snapV2After = await questionRepo.findSnapshotByIdAndVersion('q-historical-isolation', 2);
      expect(snapV2After).toBeNull();

      // V1 snapshot must still be intact
      const snapV1After = await questionRepo.findSnapshotByIdAndVersion('q-historical-isolation', 1);
      expect(snapV1After).not.toBeNull();
      expect(snapV1After?.statement).toBe('V1 Statement');
    });

    it('ADV-CHAL-05: Lifecycle mutation (moveToTrash) rollback: question remains ACTIVE and simulation-eligible', async () => {
      const { questionRepo, uow } = setupFullEnvironment();

      const q = Question.createPublished({
        id: 'q-trash-rollback',
        statement: 'Statement Never Trashed',
        difficulty: 'medium',
        content: new SingleChoiceContent(
          [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          '1'
        ),
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      await questionRepo.save(q);
      expect(q.isEligibleForSimulation()).toBe(true);

      await expect(
        uow.execute(async (txId) => {
          const loaded = await questionRepo.findById('q-trash-rollback');
          loaded!.moveToTrash(new Date().toISOString(), 'batch-999', makeSync());
          await questionRepo.save(loaded!, txId);

          expect(loaded!.lifecycle.isTrashed()).toBe(true);
          expect(loaded!.isEligibleForSimulation()).toBe(false);

          throw new Error('Crash during soft-delete!');
        })
      ).rejects.toThrow('Crash during soft-delete!');

      const after = await questionRepo.findById('q-trash-rollback');
      expect(after?.lifecycle.isActive()).toBe(true);
      expect(after?.lifecycle.isTrashed()).toBe(false);
      expect(after?.isEligibleForSimulation()).toBe(true);
    });

    it('ADV-CHAL-06: 4-Way Cross-Repository Atomic Rollback across Discipline, Subject, Subtopic, and Question', async () => {
      const {
        disciplineRepo,
        subjectRepo,
        subtopicRepo,
        questionRepo,
        uow,
        publishedEvents,
      } = setupFullEnvironment();

      // Setup 1: Discipline
      const disc = Discipline.create({
        id: 'disc-4way',
        name: 'Direito Administrativo Original',
        syncMetadata: makeSync(),
      });
      await disciplineRepo.save(disc);

      // Setup 2: Subject
      const subj = Subject.create({
        id: 'subj-4way',
        disciplineId: 'disc-4way',
        name: 'Licitações Original',
        syncMetadata: makeSync(),
      });
      await subjectRepo.save(subj);

      // Setup 3: Subtopic
      const subtop = Subtopic.create({
        id: 'subtop-4way',
        subjectId: 'subj-4way',
        name: 'Dispensa Original',
        syncMetadata: makeSync(),
      });
      await subtopicRepo.save(subtop);

      // Setup 4: Question
      const q = Question.createPublished({
        id: 'q-4way',
        statement: 'Questão 4-Way V1',
        difficulty: 'medium',
        content: new SingleChoiceContent(
          [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          '1'
        ),
        classifications: [
          new ThematicClassification({
            disciplineId: 'disc-4way',
            subjectId: 'subj-4way',
            subtopicId: 'subtop-4way',
            isPrimary: true,
          }),
        ],
        syncMetadata: makeSync(),
      });
      await questionRepo.save(q);
      publishedEvents.length = 0;

      // Atomic cross-boundary transaction with mutations across all 4 repos
      await expect(
        uow.execute(async (txId) => {
          // Mutate discipline
          const d = await disciplineRepo.findById('disc-4way');
          d!.rename('Direito Tainted', makeSync());
          await disciplineRepo.save(d!, txId);
          uow.collectEventsFrom(d!);

          // Mutate subject
          const s = await subjectRepo.findById('subj-4way');
          s!.rename('Licitações Tainted', makeSync());
          await subjectRepo.save(s!, txId);
          uow.collectEventsFrom(s!);

          // Delete subtopic
          await subtopicRepo.delete('subtop-4way', txId);

          // Mutate question
          const qLoaded = await questionRepo.findById('q-4way');
          qLoaded!.updateStatement('Questão 4-Way Tainted V2', makeSync());
          await questionRepo.save(qLoaded!, txId);
          uow.collectEventsFrom(qLoaded!);

          // Also create a new ghost subject
          const ghostSubj = Subject.create({
            id: 'subj-ghost',
            disciplineId: 'disc-4way',
            name: 'Ghost Subject',
            syncMetadata: makeSync(),
          });
          await subjectRepo.save(ghostSubj, txId);
          uow.collectEventsFrom(ghostSubj);

          throw new Error('Catastrophic failure across all 4 BC-01 layers!');
        })
      ).rejects.toThrow('Catastrophic failure across all 4 BC-01 layers!');

      // Assertions across all 4 repositories:
      // 1. Discipline restored
      const afterDisc = await disciplineRepo.findById('disc-4way');
      expect(afterDisc?.name).toBe('Direito Administrativo Original');

      // 2. Subject restored and ghost eliminated
      const afterSubj = await subjectRepo.findById('subj-4way');
      expect(afterSubj?.name).toBe('Licitações Original');
      expect(await subjectRepo.findById('subj-ghost')).toBeNull();

      // 3. Subtopic deletion rolled back
      const afterSubtop = await subtopicRepo.findById('subtop-4way');
      expect(afterSubtop).not.toBeNull();
      expect(afterSubtop?.name).toBe('Dispensa Original');

      // 4. Question version and statement restored
      const afterQ = await questionRepo.findById('q-4way');
      expect(afterQ?.version).toBe(1);
      expect(afterQ?.statement).toBe('Questão 4-Way V1');

      // 5. Zero events emitted
      expect(publishedEvents.length).toBe(0);
    });

    it('ADV-CHAL-07: Sequential interleaved transactions: commit, rollback, commit, rollback preserve exact causal history', async () => {
      const { questionRepo, uow } = setupFullEnvironment();

      const q = Question.createPublished({
        id: 'q-seq-tx',
        statement: 'Step 1 Statement',
        difficulty: 'easy',
        content: new SingleChoiceContent(
          [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          '1'
        ),
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });
      await questionRepo.save(q);

      // Tx 1: Commit V2
      await uow.execute(async (txId) => {
        const item = await questionRepo.findById('q-seq-tx');
        item!.updateStatement('Step 2 Committed Statement', makeSync());
        await questionRepo.save(item!, txId);
      });
      expect((await questionRepo.findById('q-seq-tx'))?.version).toBe(2);

      // Tx 2: Rollback V3 attempt
      await expect(
        uow.execute(async (txId) => {
          const item = await questionRepo.findById('q-seq-tx');
          item!.updateStatement('Step 3 Aborted Statement', makeSync());
          await questionRepo.save(item!, txId);
          throw new Error('Tx2 aborted');
        })
      ).rejects.toThrow('Tx2 aborted');
      expect((await questionRepo.findById('q-seq-tx'))?.version).toBe(2);
      expect((await questionRepo.findById('q-seq-tx'))?.statement).toBe('Step 2 Committed Statement');

      // Tx 3: Commit V3
      await uow.execute(async (txId) => {
        const item = await questionRepo.findById('q-seq-tx');
        item!.updateStatement('Step 3 Legitimate Statement', makeSync());
        await questionRepo.save(item!, txId);
      });
      expect((await questionRepo.findById('q-seq-tx'))?.version).toBe(3);
      expect((await questionRepo.findById('q-seq-tx'))?.statement).toBe('Step 3 Legitimate Statement');

      // Tx 4: Rollback deletion attempt
      await expect(
        uow.execute(async (txId) => {
          await questionRepo.delete('q-seq-tx', txId);
          expect(await questionRepo.findById('q-seq-tx')).toBeNull();
          throw new Error('Tx4 deletion aborted');
        })
      ).rejects.toThrow('Tx4 deletion aborted');

      // Must remain intact at V3
      const finalQ = await questionRepo.findById('q-seq-tx');
      expect(finalQ).not.toBeNull();
      expect(finalQ?.version).toBe(3);
      expect(finalQ?.statement).toBe('Step 3 Legitimate Statement');
    });
  });

  // =========================================================================
  // 2. QUESTIONSNAPSHOT DEEP IMMUTABILITY ATTACKS (Guardrail 4)
  // =========================================================================
  describe('2. QuestionSnapshot Deep Immutability Attacks (Guardrail 4)', () => {
    it('ADV-CHAL-SNAP-01: Deep freeze prevents tampering on options, classifications, assertionReasoning, openEndedRubric and contentData', () => {
      const snap = QuestionSnapshot.create({
        questionId: 'q-snap-tamper-proof',
        version: 1,
        questionType: 'multiple_choice',
        statement: 'Immutable Statement',
        statementFormat: 'PLAIN_TEXT',
        difficulty: 'HARD',
        explanation: 'Immutable explanation',
        options: [
          { id: 'opt-1', text: 'Text 1' },
          { id: 'opt-2', text: 'Text 2' },
        ],
        correctOptionIds: ['opt-1'],
        assertionReasoning: {
          assertion: 'Assert A',
          reason: 'Reason B',
          relationType: 'BOTH_TRUE_REASON_EXPLAINS',
        },
        openEndedRubric: {
          expectedKeywords: ['key1', 'key2'],
          maxScore: 10,
        },
        contentData: {
          nestedConfig: { strict: true, allowedRetries: 3 },
          rawOptions: [{ id: 'opt-1' }],
        },
        classifications: [
          {
            disciplineId: 'disc-1',
            subjectId: 'subj-1',
            subtopicId: null,
            isPrimary: true,
          },
        ],
        capturedAt: new Date().toISOString(),
      });

      // 1. Top-level object frozen
      expect(Object.isFrozen(snap)).toBe(true);
      expect(() => {
        (snap as unknown as { statement: string }).statement = 'Mutated!';
      }).toThrow(TypeError);

      // 2. Options array and elements frozen
      expect(Object.isFrozen(snap.options)).toBe(true);
      expect(Object.isFrozen(snap.options[0])).toBe(true);
      expect(() => {
        (snap.options as unknown as { text: string }[])[0].text = 'Hacked';
      }).toThrow(TypeError);
      expect(() => {
        (snap.options as unknown as unknown[]).push({ id: 'opt-3', text: 'Injected' });
      }).toThrow(TypeError);

      // 3. Classifications array and elements frozen
      expect(Object.isFrozen(snap.classifications)).toBe(true);
      expect(Object.isFrozen(snap.classifications[0])).toBe(true);
      expect(() => {
        (snap.classifications as unknown as { disciplineId: string }[])[0].disciplineId = 'Hacked';
      }).toThrow(TypeError);

      // 4. AssertionReasoning frozen
      expect(Object.isFrozen(snap.assertionReasoning)).toBe(true);
      expect(() => {
        (snap.assertionReasoning as unknown as { assertion: string }).assertion = 'Hacked';
      }).toThrow(TypeError);

      // 5. OpenEndedRubric and keywords frozen
      expect(Object.isFrozen(snap.openEndedRubric)).toBe(true);
      expect(Object.isFrozen(snap.openEndedRubric?.expectedKeywords)).toBe(true);
      expect(() => {
        (snap.openEndedRubric as unknown as { maxScore: number }).maxScore = 9999;
      }).toThrow(TypeError);
      expect(() => {
        (snap.openEndedRubric?.expectedKeywords as unknown as string[]).push('Injected');
      }).toThrow(TypeError);

      // 6. ContentData and nested dictionary frozen
      expect(Object.isFrozen(snap.contentData)).toBe(true);
      expect(Object.isFrozen((snap.contentData as Record<string, unknown>).nestedConfig)).toBe(true);
      expect(() => {
        (snap.contentData as Record<string, unknown>).newKey = 'Injected';
      }).toThrow(TypeError);
      expect(() => {
        ((snap.contentData as Record<string, unknown>).nestedConfig as Record<string, unknown>).strict = false;
      }).toThrow(TypeError);
    });

    it('ADV-CHAL-SNAP-02: Snapshot is completely decoupled from subsequent mutations on the aggregate', () => {
      const q = Question.createPublished({
        id: 'q-snap-decouple',
        statement: 'Statement At Capture',
        difficulty: 'medium',
        content: new SingleChoiceContent(
          [
            { id: '1', text: 'Option A' },
            { id: '2', text: 'Option B' },
          ],
          '1'
        ),
        explanation: 'Explanation At Capture',
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      const snapshot = q.toSnapshot();

      // Perform extensive mutations on original Question aggregate
      q.updateStatement('Statement Altered After Snapshot', makeSync());
      q.updateExplanation('Explanation Altered After Snapshot', makeSync());
      q.updateContent(
        new SingleChoiceContent(
          [
            { id: '1', text: 'Option A Prime' },
            { id: '2', text: 'Option B Prime' },
          ],
          '2'
        ),
        makeSync()
      );
      q.moveToTrash(new Date().toISOString(), 'trash-batch-1', makeSync());

      // Snapshot MUST retain pristine pre-mutation state
      expect(snapshot.version).toBe(1);
      expect(snapshot.statement).toBe('Statement At Capture');
      expect(snapshot.explanation).toBe('Explanation At Capture');
      expect(snapshot.options[0].text).toBe('Option A');
      expect(snapshot.correctOptionId).toBe('1');
    });

    it('ADV-CHAL-SNAP-03: External input prop mutations do not taint QuestionSnapshot', () => {
      const externalKeywords = ['keyword1', 'keyword2'];
      const externalOptions = [
        { id: '1', text: 'Option 1' },
        { id: '2', text: 'Option 2' },
      ];

      const snap = QuestionSnapshot.create({
        questionId: 'q-input-decouple',
        version: 1,
        questionType: 'open_ended',
        statement: 'Open statement',
        statementFormat: 'PLAIN_TEXT',
        difficulty: 'EASY',
        options: externalOptions,
        openEndedRubric: {
          expectedKeywords: externalKeywords,
          maxScore: 10,
        },
        contentData: {},
        classifications: [],
        capturedAt: new Date().toISOString(),
      });

      // Mutate external arrays in caller scope
      externalKeywords.push('injected_keyword');
      externalOptions[0].text = 'Tainted external text';

      // Snapshot must be completely immune
      expect(snap.openEndedRubric?.expectedKeywords.length).toBe(2);
      expect(snap.openEndedRubric?.expectedKeywords).not.toContain('injected_keyword');
      expect(snap.options[0].text).toBe('Option 1');
    });
  });

  // =========================================================================
  // 3. POLYMORPHIC SCORING ADVERSARIAL CORNER CASES
  // =========================================================================
  describe('3. Polymorphic Scoring Corner Cases & Malformed Inputs', () => {
    it('ADV-CHAL-SCORE-01: SingleChoiceContent strictly evaluates invalid, bogus and non-string inputs', () => {
      const content = new SingleChoiceContent(
        [
          { id: 'opt-a', text: 'Option A' },
          { id: 'opt-b', text: 'Option B' },
        ],
        'opt-a'
      );

      // Correct answer
      const correct = content.evaluate('opt-a');
      expect(correct.isCorrect).toBe(true);
      expect(correct.earnedScoreRatio).toBe(1.0);

      // Wrong valid option
      const wrong = content.evaluate('opt-b');
      expect(wrong.isCorrect).toBe(false);
      expect(wrong.earnedScoreRatio).toBe(0.0);

      // Bogus / nonexistent ID
      const bogus = content.evaluate('opt-bogus-999');
      expect(bogus.isCorrect).toBe(false);
      expect(bogus.earnedScoreRatio).toBe(0.0);

      // Empty string / whitespace string
      expect(content.evaluate('').isCorrect).toBe(false);
      expect(content.evaluate('   ').isCorrect).toBe(false);

      // Case mismatch ('OPT-A' vs 'opt-a')
      expect(content.evaluate('OPT-A').isCorrect).toBe(false);

      // Malformed input types: null, undefined, number, object, array
      expect(content.evaluate(null).isCorrect).toBe(false);
      expect(content.evaluate(undefined).isCorrect).toBe(false);
      expect(content.evaluate(123).isCorrect).toBe(false);
      expect(content.evaluate({ id: 'opt-a' }).isCorrect).toBe(false);
      expect(content.evaluate(['opt-a']).isCorrect).toBe(false);
    });

    it('ADV-CHAL-SCORE-02: MultipleChoiceContent penalizes bogus option IDs and never awards full credit with bogus inputs', () => {
      const content = new MultipleChoiceContent(
        [
          { id: 'a', text: 'Option A' },
          { id: 'b', text: 'Option B' },
          { id: 'c', text: 'Option C' },
          { id: 'd', text: 'Option D' },
        ],
        ['a', 'b']
      );

      // 1. Perfect match
      const perfect = content.evaluate(['a', 'b']);
      expect(perfect.isCorrect).toBe(true);
      expect(perfect.earnedScoreRatio).toBe(1.0);

      // 2. Correct options PLUS bogus injected IDs: must NOT award 1.0!
      const withBogus = content.evaluate(['a', 'b', 'bogus-x', 'bogus-y']);
      expect(withBogus.isCorrect).toBe(false);
      expect(withBogus.earnedScoreRatio).toBeLessThan(1.0);
      expect(withBogus.earnedScoreRatio).toBeGreaterThan(0.0);
      expect(withBogus.detailedResults?.['bogus-x']).toBe(false);
      expect(withBogus.detailedResults?.['bogus-y']).toBe(false);

      // 3. Duplicate IDs in submission: correctly deduplicated
      const withDuplicates = content.evaluate(['a', 'a', 'b', 'b', 'b']);
      expect(withDuplicates.isCorrect).toBe(true);
      expect(withDuplicates.earnedScoreRatio).toBe(1.0);

      // 4. Overwhelming bogus flood (100 bogus IDs): earnedScoreRatio stays in [0, 1] without NaN or negative
      const flood = ['a', 'b', ...Array.from({ length: 100 }, (_, i) => `bogus-${i}`)];
      const flooded = content.evaluate(flood);
      expect(flooded.isCorrect).toBe(false);
      expect(flooded.earnedScoreRatio).toBeGreaterThan(0);
      expect(flooded.earnedScoreRatio).toBeLessThan(0.1);
      expect(Number.isFinite(flooded.earnedScoreRatio)).toBe(true);

      // 5. Empty submission
      const empty = content.evaluate([]);
      expect(empty.isCorrect).toBe(false);
      expect(empty.earnedScoreRatio).toBe(0.5); // c and d are correctly unselected

      // 6. Non-array inputs: null, string, number, object
      expect(content.evaluate(null).isCorrect).toBe(false);
      expect(content.evaluate('a').isCorrect).toBe(false);
      expect(content.evaluate({ a: true, b: true }).isCorrect).toBe(false);
    });

    it('ADV-CHAL-SCORE-03: TrueFalseContent correctly validates single and multi-item formats against bogus and type confusion', () => {
      // Single-item True/False
      const singleTf = new TrueFalseContent([
        { id: 'tf-single', statement: 'Earth is round', isTrue: true },
      ]);

      expect(singleTf.evaluate(true).isCorrect).toBe(true);
      expect(singleTf.evaluate(true).earnedScoreRatio).toBe(1.0);
      expect(singleTf.evaluate(false).isCorrect).toBe(false);
      expect(singleTf.evaluate(false).earnedScoreRatio).toBe(0.0);
      // Type confusion on single item
      expect(singleTf.evaluate('true').isCorrect).toBe(false);
      expect(singleTf.evaluate(1).isCorrect).toBe(false);

      // Multi-item True/False
      const multiTf = new TrueFalseContent([
        { id: 'i1', statement: 'Statement 1', isTrue: true },
        { id: 'i2', statement: 'Statement 2', isTrue: false },
        { id: 'i3', statement: 'Statement 3', isTrue: true },
      ]);

      // Perfect evaluation
      const multiCorrect = multiTf.evaluate({ i1: true, i2: false, i3: true });
      expect(multiCorrect.isCorrect).toBe(true);
      expect(multiCorrect.earnedScoreRatio).toBe(1.0);

      // Partial evaluation
      const partial = multiTf.evaluate({ i1: true, i2: true, i3: true }); // i2 wrong
      expect(partial.isCorrect).toBe(false);
      expect(partial.earnedScoreRatio).toBeCloseTo(2 / 3);

      // Type confusion on multi-item: non-boolean string "true" must NOT match boolean true
      const typeConfusion = multiTf.evaluate({ i1: 'true' as unknown as boolean, i2: false, i3: true });
      expect(typeConfusion.isCorrect).toBe(false);
      expect(typeConfusion.earnedScoreRatio).toBeCloseTo(2 / 3);

      // Passing single boolean to multi-item does not crash and awards 0
      const wrongTypeMulti = multiTf.evaluate(true);
      expect(wrongTypeMulti.isCorrect).toBe(false);
      expect(wrongTypeMulti.earnedScoreRatio).toBe(0.0);

      // Injected bogus keys in dictionary do not crash or award points
      const bogusKeys = multiTf.evaluate({ i1: true, bogus1: false, bogus2: true });
      expect(bogusKeys.isCorrect).toBe(false);
      expect(bogusKeys.earnedScoreRatio).toBeCloseTo(1 / 3);
    });

    it('ADV-CHAL-SCORE-04: AssertionReasoningContent strictly validates the 5 formal relation types', () => {
      const content = new AssertionReasoningContent(
        'A proposição A é verdadeira.',
        'A razão B justifica A.',
        'BOTH_TRUE_REASON_EXPLAINS'
      );

      // Correct enum match
      expect(content.evaluate('BOTH_TRUE_REASON_EXPLAINS').isCorrect).toBe(true);
      expect(content.evaluate('BOTH_TRUE_REASON_EXPLAINS').earnedScoreRatio).toBe(1.0);

      // Incorrect enum values
      expect(content.evaluate('BOTH_TRUE_REASON_DOES_NOT_EXPLAIN').isCorrect).toBe(false);
      expect(content.evaluate('BOTH_FALSE').isCorrect).toBe(false);

      // Case mismatch / invalid strings / non-strings
      expect(content.evaluate('both_true_reason_explains').isCorrect).toBe(false);
      expect(content.evaluate('RANDOM_STRING').isCorrect).toBe(false);
      expect(content.evaluate(null).isCorrect).toBe(false);
      expect(content.evaluate(123).isCorrect).toBe(false);
      expect(content.evaluate({}).isCorrect).toBe(false);
    });

    it('ADV-CHAL-SCORE-05: OpenEndedContent handles keyword matching, case insensitivity, empty text, and sets requiresManualGrading', () => {
      const content = new OpenEndedContent('Gabarito analítico esperado', {
        expectedKeywords: ['legalidade', 'impessoalidade', 'moralidade'],
        maxScore: 10,
      });

      // Perfect match with all keywords
      const full = content.evaluate('Os princípios fundamentais são legalidade, impessoalidade e moralidade.');
      expect(full.isCorrect).toBe(true);
      expect(full.earnedScoreRatio).toBe(1.0);
      expect(full.requiresManualGrading).toBe(true);

      // Case insensitivity: UPPERCASE keywords match
      const uppercase = content.evaluate('LEGALIDADE, IMPESSOALIDADE e MORALIDADE constam na CF.');
      expect(uppercase.isCorrect).toBe(true);
      expect(uppercase.earnedScoreRatio).toBe(1.0);

      // Partial match: 2 of 3 keywords (2/3 = 0.6667 < 0.7 threshold for isCorrect)
      const partial = content.evaluate('Apenas legalidade e moralidade foram citadas.');
      expect(partial.isCorrect).toBe(false);
      expect(partial.earnedScoreRatio).toBeCloseTo(2 / 3);
      expect(partial.requiresManualGrading).toBe(true);

      // Empty / whitespace / non-string input
      const empty = content.evaluate('');
      expect(empty.isCorrect).toBe(false);
      expect(empty.earnedScoreRatio).toBe(0.0);
      expect(empty.requiresManualGrading).toBe(true);

      const nullAnswer = content.evaluate(null);
      expect(nullAnswer.isCorrect).toBe(false);
      expect(nullAnswer.earnedScoreRatio).toBe(0.0);
    });

    it('ADV-CHAL-SCORE-06: Invariant Q-10 strictly forbids any mutation or activation on trashed questions', () => {
      const q = Question.createPublished({
        id: 'q-trashed-guard',
        statement: 'Statement Active',
        difficulty: 'easy',
        content: new SingleChoiceContent(
          [
            { id: '1', text: 'A' },
            { id: '2', text: 'B' },
          ],
          '1'
        ),
        classifications: [makeClassification(true)],
        syncMetadata: makeSync(),
      });

      q.moveToTrash(new Date().toISOString(), 'trash-1', makeSync());
      expect(q.lifecycle.isTrashed()).toBe(true);

      // Every mutating method must throw InvariantViolationException ('Q-10')
      expect(() => q.updateStatement('New Statement', makeSync())).toThrow(InvariantViolationException);
      expect(() => q.updateExplanation('New Explanation', makeSync())).toThrow(InvariantViolationException);
      expect(() =>
        q.updateContent(
          new SingleChoiceContent(
            [
              { id: '1', text: 'A' },
              { id: '2', text: 'B' },
            ],
            '2'
          ),
          makeSync()
        )
      ).toThrow(InvariantViolationException);
      expect(() => q.markOutdated('Obsolete', makeSync())).toThrow(InvariantViolationException);
      expect(() => q.cancel('Cancelled', makeSync())).toThrow(InvariantViolationException);

      // Restoring allows mutations again
      q.restoreFromTrash(makeSync());
      expect(q.lifecycle.isActive()).toBe(true);
      expect(() => q.updateStatement('Restored Statement', makeSync())).not.toThrow();
      expect(q.statement).toBe('Restored Statement');
      expect(q.version).toBe(2);
    });
  });
});
