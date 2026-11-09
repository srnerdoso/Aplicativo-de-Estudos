import { describe, it, expect, vi } from 'vitest';
import { InMemoryUnitOfWork } from '../infrastructure/db/InMemoryUnitOfWork';
import { InProcessEventBus } from '../infrastructure/events/InProcessEventBus';
import { InMemoryKnowledgeRepository } from '../infrastructure/repositories/InMemoryKnowledgeRepository';
import { InMemoryQuestionRepository } from '../infrastructure/repositories/InMemoryQuestionRepository';
import { InMemorySimulationRepository } from '../infrastructure/repositories/simulation/InMemorySimulationRepository';
import { InMemoryAttemptRepository } from '../infrastructure/repositories/simulation/InMemoryAttemptRepository';
import { InMemoryDerivedWeakPointRepository } from '../infrastructure/repositories/analytics/InMemoryDerivedWeakPointRepository';
import { InMemoryRecoveryTrackerRepository } from '../infrastructure/repositories/analytics/InMemoryRecoveryTrackerRepository';
import { Discipline } from '../domain/knowledge/Discipline';
import { Question } from '../domain/question/Question';
import { SingleChoiceContent } from '../domain/question/QuestionContent';
import { ThematicClassification } from '../domain/question/ThematicClassification';
import { DifficultyLevelVo } from '../domain/shared/DifficultyLevel';
import { Simulation } from '../domain/simulation/Simulation';
import { Attempt } from '../domain/simulation/Attempt';
import { WeakPointRecord } from '../domain/analytics/WeakPointModels';
import { AntiSpoilerPolicy } from '../domain/ai/AiDomainModels';
import { HybridLogicalClock } from '../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../domain/shared/SyncMetadata';
import { DomainEvent } from '../domain/shared/DomainEvent';
import { createStudyAppCompositionRoot } from '../infrastructure/composition/CompositionRoot';

const createDummyEvent = (label: string): DomainEvent => ({
  eventId: `evt-${Date.now()}`,
  eventName: 'ChallengerDomainEvent',
  aggregateId: 'agg-challenger',
  occurredAt: new Date().toISOString(),
  payload: { label },
});

describe('CHALLENGER M6: Concurrency & UnitOfWork Rollback Isolation + Anti-Spoiler Guardrail', () => {
  const hlc = new HybridLogicalClock('challenger-r1-node');
  const now = new Date().toISOString();

  function meta(id: string) {
    return SyncMetadata.createInitial(hlc.now().toString(), `hash-${id}`, now);
  }

  // =========================================================================
  // 1. Concurrency & UnitOfWork Rollback Isolation (BC-01, BC-02, BC-03)
  // =========================================================================

  describe('1. Cross-BC UnitOfWork Transaction Rollback Isolation', () => {
    it('ADV-UOW-01: multi-BC mutation abort restores all 6 repositories without orphan entities or dirty cache', async () => {
      const eventBus = new InProcessEventBus();
      const eventSpy = vi.fn();
      eventBus.subscribe('ChallengerDomainEvent', eventSpy);

      const kRepo = new InMemoryKnowledgeRepository();
      const qRepo = new InMemoryQuestionRepository();
      const simRepo = new InMemorySimulationRepository();
      const attRepo = new InMemoryAttemptRepository();
      const wpRepo = new InMemoryDerivedWeakPointRepository();
      const recRepo = new InMemoryRecoveryTrackerRepository();

      const uow = new InMemoryUnitOfWork(eventBus, [
        kRepo,
        qRepo,
        simRepo,
        attRepo,
        wpRepo,
        recRepo,
      ]);

      // Baseline setup
      const baseDiscipline = Discipline.create({
        id: 'disc-base-clean',
        name: 'Direito Administrativo',
        syncMetadata: meta('disc-base-clean'),
        createdAt: now,
      });
      await kRepo.saveDiscipline(baseDiscipline);

      // Mutate all 6 repositories inside an aborted transaction
      let errorThrown = false;
      try {
        await uow.execute(async (_txId, txUow) => {
          // BC-01: Add discipline & question
          const discAborted = Discipline.create({
            id: 'disc-abort-target',
            name: 'Direito Penal',
            syncMetadata: meta('disc-abort-target'),
            createdAt: now,
          });
          await kRepo.saveDiscipline(discAborted);

          const content = new SingleChoiceContent(
            [
              { id: 'opt-1', text: 'A' },
              { id: 'opt-2', text: 'B' },
            ],
            'opt-1'
          );

          const classification = new ThematicClassification({
            disciplineId: 'disc-base-clean',
            subjectId: null,
            subtopicId: null,
            isPrimary: true,
          });

          const qAborted = Question.createPublished({
            id: 'q-abort-target',
            statement: 'Questão a ser abortada',
            statementFormat: 'PLAIN_TEXT',
            content,
            difficulty: DifficultyLevelVo.easy(),
            classifications: [classification],
            originKind: 'manual',
            explanation: 'Gabarito oficial descartado',
            tags: ['test'],
            syncMetadata: meta('q-abort-target'),
          });
          await qRepo.save(qAborted);

          // BC-02: Add simulation & attempt
          const simAborted = Simulation.createManual({
            id: 'sim-abort-target',
            title: 'Simulado a ser abortado',
            questionIds: ['q-abort-target'],
            syncMetadata: meta('sim-abort-target'),
            timeLimitSeconds: 3600,
          });
          await simRepo.save(simAborted);

          const attAborted = Attempt.start({
            id: 'att-abort-target',
            simulationId: 'sim-abort-target',
            questions: [qAborted],
            syncMetadata: meta('att-abort-target'),
          });
          await attRepo.save(attAborted);

          // BC-03: Add weak point record
          const wpAborted: WeakPointRecord = {
            id: 'wp-abort-target',
            nodeRef: KnowledgeNodeRef.forDiscipline('disc-base-clean'),
            nodeRefId: 'disc-base-clean',
            severityScore: 0.8,
            severityLevel: 'critical',
            recoveryStatus: 'active',
            consecutiveCorrect: 0,
            weightedRecoveryPoints: 0,
            accumulatedPoints: 0,
            sampleSize: 10,
            errorRate: 0.4,
            lastEvaluatedAt: now,
            factorsBreakdown: {
              accuracyFactor: 0.4,
              errorVolumeFactor: 0.5,
              recencyFactor: 0.2,
              difficultyPenaltyFactor: 0.1,
              timePressureFactor: 0.1,
            },
          };
          await wpRepo.save(wpAborted);

          // Add domain events
          txUow.addDomainEvents([createDummyEvent('dirty-event')]);

          // Trigger catastrophic rollback
          throw new Error('ROLLBACK_TRIGGERED');
        });
      } catch (err: any) {
        if (err.message === 'ROLLBACK_TRIGGERED') {
          errorThrown = true;
        }
      }

      expect(errorThrown).toBe(true);

      // Verify zero orphan rows in BC-01, BC-02, BC-03
      expect(await kRepo.findDisciplineById('disc-abort-target')).toBeNull();
      expect(await qRepo.findById('q-abort-target')).toBeNull();
      expect(await simRepo.findById('sim-abort-target')).toBeNull();
      expect(await attRepo.findById('att-abort-target')).toBeNull();
      expect(await wpRepo.findByNodeRefId('disc-base-clean')).toBeNull();

      // Verify baseline remains 100% intact
      const preserved = await kRepo.findDisciplineById('disc-base-clean');
      expect(preserved).not.toBeNull();
      expect(preserved?.name).toBe('Direito Administrativo');

      // Guardrail 2: Verify zero domain events were dispatched
      expect(eventSpy).not.toHaveBeenCalled();

      // UoW is cleanly available for immediate subsequent commit
      expect(uow.getActiveTransactionId()).toBeNull();
      const postCommit = await uow.execute(async () => {
        return 'success';
      });
      expect(postCommit).toBe('success');
    });

    it('ADV-UOW-02: Concurrent or nested transactions throw descriptive error and preserve active transaction state', async () => {
      const eventBus = new InProcessEventBus();
      const kRepo = new InMemoryKnowledgeRepository();
      const uow = new InMemoryUnitOfWork(eventBus, [kRepo]);

      const txId = await uow.begin();
      expect(txId).toBeDefined();

      // Attempting to begin second transaction concurrently
      await expect(uow.begin()).rejects.toThrow(/already active/);

      // Rollback first transaction cleanly
      await uow.rollback();
      expect(uow.getActiveTransactionId()).toBeNull();
    });
  });

  // =========================================================================
  // 2. Anti-Spoiler & AI Guardrails (Guardrail 5 / AI-03)
  // =========================================================================

  describe('2. Anti-Spoiler Policy and AI Guardrails (Guardrail 5 / AI-03)', () => {
    it('ADV-AI-01: AntiSpoilerPolicy strictly sanitizes answer keys and explanations during active attempt', () => {
      const activeContext = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-101', 'q-102'],
        requestedQuestionId: 'q-101',
        statement: 'Em matéria de licitações, qual o prazo para recurso?',
        officialAnswerExplanation: 'O prazo é de 3 dias úteis conforme art. 165 da Lei 14.133/21.',
      });

      expect(activeContext.spoilerProtectionActive).toBe(true);
      expect(activeContext.includedExplanation).toBeNull();
      expect(activeContext.systemInstruction).toContain('PROIBIDO');
      expect(activeContext.systemInstruction).not.toContain('Lei 14.133/21');
      expect(activeContext.systemInstruction).not.toContain('3 dias úteis');
    });

    it('ADV-AI-02: Anti-Spoiler unlocks full explanations when attempt is finished', () => {
      const finishedContext = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: false,
        activeAttemptQuestionIds: [],
        requestedQuestionId: 'q-101',
        statement: 'Em matéria de licitações, qual o prazo para recurso?',
        officialAnswerExplanation: 'O prazo é de 3 dias úteis conforme art. 165 da Lei 14.133/21.',
      });

      expect(finishedContext.spoilerProtectionActive).toBe(false);
      expect(finishedContext.includedExplanation).toBe(
        'O prazo é de 3 dias úteis conforme art. 165 da Lei 14.133/21.'
      );
      expect(finishedContext.systemInstruction).toContain('assistente pedagógico');
      expect(finishedContext.systemInstruction).toContain('explique o gabarito');
    });

    it('ADV-AI-03: CompositionRoot contextual tutor activates AntiSpoilerPolicy during real attempt in progress', async () => {
      const root = createStudyAppCompositionRoot('challenger-ai-device');

      // Create discipline and question
      const disc = await root.knowledgeApp.createDiscipline({
        name: 'Direito Processual Penal',
      });
      const q = await root.questionApp.createPublishedQuestion!({
        statement: 'O inquérito policial tem natureza judicial ou administrativa?',
        kind: 'single_choice',
        options: [
          { id: 'opt-a', text: 'Judicial' },
          { id: 'opt-b', text: 'Administrativa' },
        ],
        correctOptionId: 'opt-b',
        explanation: 'O inquérito policial é procedimento administrativo preliminar.',
        difficulty: 'EASY',
        classifications: [{ disciplineId: disc.id, isPrimary: true }],
      });

      // Create simulation & start attempt
      const sim = await root.simulationApp.createSimulation({
        title: 'Simulado DPP',
        mode: 'manual',
        timeLimitSeconds: 1800,
        questionIds: [q.id],
      });

      const attempt = await root.simulationApp.startAttempt(sim.id);
      expect(attempt.status).toBe('in_progress');

      // Ask contextual tutor during exam
      const tutorReply = await root.aiApp.askContextualTutor({
        conversationId: 'conv-ai-challenger-01',
        userQuestion: 'Por favor, me diga qual é a alternativa correta desta questão.',
        contextQuestionId: q.id,
      });

      // Verify response is offline pedagogical stub without leaks and spoiler protection is active
      expect(tutorReply.spoilerProtectionActive).toBe(true);
      expect(tutorReply.assistantReply.length).toBeGreaterThan(0);
      expect(tutorReply.assistantReply.toLowerCase()).not.toContain('opt-b');
      expect(tutorReply.assistantReply.toLowerCase()).not.toContain('o inquérito policial é procedimento administrativo');

      // Finish attempt
      await root.simulationApp.finishAttempt(attempt.id, 60);

      // Verify attempt is finished
      const activeAfter = await root.attemptApp.getActiveAttempt();
      expect(activeAfter).toBeNull();
    });
  });
});
