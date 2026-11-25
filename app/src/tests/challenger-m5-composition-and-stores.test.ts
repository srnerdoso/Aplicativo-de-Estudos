import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  createTestingCompositionRoot,
} from '../infrastructure/composition/CompositionRoot';
import { createCoreStudyStore } from '../presentation/stores/createCoreStudyStore';
import { createSupportingFlowsStore } from '../presentation/stores/createSupportingFlowsStore';
import { SyncEngineService } from '../domain/sync/SyncDomainModels';
import { ToolExecutionGuard, AntiSpoilerPolicy } from '../domain/ai/AiDomainModels';
import { IAiModelCatalogPort } from '../domain/ai';
import { InvariantViolationException } from '../domain/shared/DomainException';
import {
  resolveSimulationKeyAction,
  isEditableElement,
  attachSimulationKeyboardListener,
} from '../presentation/features/simulations/SimulationKeyboardController';
import { AccessibleAnalyticsPresenter } from '../presentation/features/analytics/AccessibleAnalyticsPresenter';
import { ThemeEngine } from '../presentation/design-system/ThemeEngine';
import { DomainEvent } from '../domain/shared/DomainEvent';
import { LocalDeviceSettings } from '../domain/settings/LocalDeviceSettings';
import { Discipline } from '../domain/knowledge/Discipline';
import { SyncMetadata } from '../domain/shared/SyncMetadata';

class TestRollbackEvent implements DomainEvent {
  readonly eventId = 'ev-test-1';
  readonly eventName = 'TestRollbackEvent';
  readonly aggregateId = 'test-entity-1';
  readonly occurredAt = new Date().toISOString();
  constructor(public readonly payload: any) {}
}

describe('CHALLENGER M5: Empirical Adversarial Stress Suite for CompositionRoot, Stores & Guardrails', () => {

  // =========================================================================
  // 1. Composition Root Wiring & Cross-BC Stress
  // =========================================================================
  describe('1. Composition Root Wiring & Cross-BC Stress', () => {
    it('ADV-M5-01: Multiple sequential simulation attempts reactively update derived_weak_points via InProcessEventBus', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-seq' });
      root.analyticsApp.setMinSampleSize(3);

      // Setup BC-01 Knowledge & Questions
      await root.knowledgeApp.createDiscipline({
        id: 'disc-dir-adm',
        name: 'Direito Administrativo',
        description: 'Regime Jurídico Administrativo',
      });

      for (let i = 1; i <= 3; i++) {
        await root.questionApp.createQuestion({
          id: `q-adm-${i}`,
          difficulty: 'medium',
          kind: 'true_false',
          statement: `Questão ADM ${i}: A administração pública pode revogar seus próprios atos por conveniência e oportunidade.`,
          trueFalseValue: true,
          explanation: 'Súmula 473 do STF.',
          classifications: [{ disciplineId: 'disc-dir-adm' }],
          isDraft: false,
        });
      }

      await root.simulationApp.createManualSimulation({
        id: 'sim-adm-01',
        title: 'Simulado de Direito Administrativo',
        questionIds: ['q-adm-1', 'q-adm-2', 'q-adm-3'],
      });

      // Attempt 1: 1 correct, 2 incorrect
      await root.simulationApp.startAttempt('sim-adm-01', 'att-seq-01');
      await root.simulationApp.submitAnswer('att-seq-01', 'q-adm-1', { kind: 'true_false', value: true }, 20); // correct
      await root.simulationApp.submitAnswer('att-seq-01', 'q-adm-2', { kind: 'true_false', value: false }, 40); // incorrect
      await root.simulationApp.submitAnswer('att-seq-01', 'q-adm-3', { kind: 'true_false', value: false }, 35); // incorrect
      await root.simulationApp.finishAttempt('att-seq-01', 95);

      let weakPoints = await root.analyticsApp.listWeakPoints();
      expect(weakPoints.length).toBeGreaterThanOrEqual(1);
      const wp1 = weakPoints.find((w) => w.id.includes('disc-dir-adm') || (w as any).nodeRefId?.includes('disc-dir-adm'));
      expect(wp1).toBeDefined();
      expect(wp1!.sampleSize).toBe(3);

      // Attempt 2: 3 correct (recovery trend)
      await root.simulationApp.startAttempt('sim-adm-01', 'att-seq-02');
      await root.simulationApp.submitAnswer('att-seq-02', 'q-adm-1', { kind: 'true_false', value: true }, 15);
      await root.simulationApp.submitAnswer('att-seq-02', 'q-adm-2', { kind: 'true_false', value: true }, 20);
      await root.simulationApp.submitAnswer('att-seq-02', 'q-adm-3', { kind: 'true_false', value: true }, 25);
      await root.simulationApp.finishAttempt('att-seq-02', 60);

      weakPoints = await root.analyticsApp.listWeakPoints();
      const wp2 = weakPoints.find((w) => w.id.includes('disc-dir-adm') || (w as any).nodeRefId?.includes('disc-dir-adm'));
      expect(wp2).toBeDefined();
      expect(wp2!.sampleSize).toBe(6); // 3 from attempt 1 + 3 from attempt 2

      // Attempt 3: Another attempt with 0 correct (failure relapse)
      await root.simulationApp.startAttempt('sim-adm-01', 'att-seq-03');
      await root.simulationApp.submitAnswer('att-seq-03', 'q-adm-1', { kind: 'true_false', value: false }, 30);
      await root.simulationApp.submitAnswer('att-seq-03', 'q-adm-2', { kind: 'true_false', value: false }, 30);
      await root.simulationApp.submitAnswer('att-seq-03', 'q-adm-3', { kind: 'true_false', value: false }, 30);
      await root.simulationApp.finishAttempt('att-seq-03', 90);

      weakPoints = await root.analyticsApp.listWeakPoints();
      const wp3 = weakPoints.find((w) => w.id.includes('disc-dir-adm') || (w as any).nodeRefId?.includes('disc-dir-adm'));
      expect(wp3).toBeDefined();
      expect(wp3!.sampleSize).toBe(9);
    });

    it('ADV-M5-02: Simultaneous/interleaved operations across BC-01, BC-04, BC-05, BC-06, BC-07 maintain domain integrity', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-interleaved' });
      const store = createSupportingFlowsStore(root);

      // Interleave operations across 5 bounded contexts sequentially and verify no state cross-contamination
      // BC-01: Create knowledge node
      await root.knowledgeApp.createDiscipline({
        id: 'disc-interleaved',
        name: 'Direito Previdenciário',
      });

      // BC-04: Index RAG document
      await store.getState().indexStudyMaterial({
        id: 'mat-prev-01',
        title: 'Regime Geral de Previdência Social',
        extractedText: 'A previdência social será organizada sob a forma de regime geral, de caráter contributivo.',
      });

      // BC-05: Start AI Conversation and Stage operation
      const convId = await store.getState().startAiConversation('conv-inter-01', 'Dúvidas Previdenciário');
      const staged = await store.getState().generateQuestionDraft(
        'Rascunho RGPS',
        JSON.stringify({ statement: 'O RGPS tem caráter contributivo?', answer: true })
      );

      // BC-06: Check duplicate against question statement
      const dupCheck = await store.getState().checkImportDuplicates([
        'A previdência social será organizada sob a forma de regime geral',
      ]);

      // BC-07: Connect provider and pull/reconcile sync
      await store.getState().connectSyncProvider('local_folder', 'Test Sync Folder');
      const syncResult = await store.getState().pullAndReconcile('adv-device-remote');

      // Verify all contexts maintained their independent integrity
      const disc = await root.repositories.knowledge.findDisciplineById('disc-interleaved');
      expect(disc).not.toBeNull();
      expect(disc?.name).toBe('Direito Previdenciário');

      const mat = await root.repositories.studyMaterial.findById('mat-prev-01');
      expect(mat).not.toBeNull();

      expect(convId).toBe('conv-inter-01');
      expect(staged.status).toBe('pending_review');
      expect(dupCheck).toHaveLength(1);
      expect(syncResult).toBeDefined();
    });

    it('ADV-M5-03: InMemoryUnitOfWork detects and cleanly rejects concurrent/overlapping transaction attempts', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-concurrency' });

      // Simulate concurrent transactions trying to execute simultaneously on the same UnitOfWork
      let firstTxCompleted = false;
      const slowTx = root.uow.execute(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        firstTxCompleted = true;
        return 'slow-done';
      });

      // Attempt to begin a second transaction immediately before the first finishes
      await expect(
        root.uow.execute(async () => {
          return 'second-done';
        })
      ).rejects.toThrow(/already active/i);

      const firstResult = await slowTx;
      expect(firstResult).toBe('slow-done');
      expect(firstTxCompleted).toBe(true);

      // After first transaction finishes, uow should be available for subsequent transactions
      const thirdResult = await root.uow.execute(async () => 'third-done');
      expect(thirdResult).toBe('third-done');
    });

    it('ADV-M5-04: UnitOfWork Rollback strictly suppresses domain events and restores repository state', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-rollback' });

      let eventReceivedCount = 0;
      root.eventBus.subscribe('TestRollbackEvent', async () => {
        eventReceivedCount++;
      });

      // Record pre-transaction count
      const initialDisciplines = await root.repositories.knowledge.listDisciplines();
      const initialCount = initialDisciplines.length;

      const disc = Discipline.create({
        id: 'disc-should-rollback',
        name: 'Direito Tributário',
        code: 'DT',
        orderIndex: 1,
        description: 'Direito Tributário',
        prerequisiteIds: [],
        syncMetadata: SyncMetadata.createInitial('2026-11-09T00:00:00.000Z', 'hash-1'),
      });

      // Execute transaction that stages events, mutates repository, and then throws
      await expect(
        root.uow.execute(async (_txId, uow) => {
          // Mutate repository directly
          await root.repositories.knowledge.saveDiscipline(disc);

          // Stage an event directly
          (uow as any).addDomainEvents([new TestRollbackEvent('payload-doomed')]);

          throw new Error('Simulated atomic failure during business validation');
        })
      ).rejects.toThrow('Simulated atomic failure during business validation');

      // Assert: ZERO events were dispatched to subscribers
      expect(eventReceivedCount).toBe(0);

      // Assert: Repository state was completely rolled back
      const discAfterRollback = await root.repositories.knowledge.findDisciplineById('disc-should-rollback');
      expect(discAfterRollback).toBeNull();
      const finalDisciplines = await root.repositories.knowledge.listDisciplines();
      expect(finalDisciplines.length).toBe(initialCount);
    });
  });

  // =========================================================================
  // 2. Zustand Store Integrity & Boundary Stress
  // =========================================================================
  describe('2. Zustand Store Integrity & Boundary Stress', () => {
    it('ADV-M5-05: createCoreStudyStore handles rapid sequential navigation and boundary conditions safely', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-core-store' });
      const store = createCoreStudyStore(root);

      // Empty store navigation boundaries
      expect(store.getState().currentQuestionIndex).toBe(0);
      store.getState().nextQuestion();
      expect(store.getState().currentQuestionIndex).toBe(0);
      store.getState().previousQuestion();
      expect(store.getState().currentQuestionIndex).toBe(0);

      // Create test questions & simulation
      await root.questionApp.createQuestion({
        id: 'q-nav-1',
        difficulty: 'easy',
        kind: 'true_false',
        statement: 'Questão Nav 1',
        trueFalseValue: true,
        classifications: [{ disciplineId: 'disc-general' }],
        isDraft: false,
      });
      await root.questionApp.createQuestion({
        id: 'q-nav-2',
        difficulty: 'easy',
        kind: 'true_false',
        statement: 'Questão Nav 2',
        trueFalseValue: false,
        classifications: [{ disciplineId: 'disc-general' }],
        isDraft: false,
      });

      await root.simulationApp.createManualSimulation({
        id: 'sim-nav-01',
        title: 'Simulado de Navegação',
        questionIds: ['q-nav-1', 'q-nav-2'],
      });

      await store.getState().startAttempt('sim-nav-01', 'att-nav-01');
      expect(store.getState().activeAttempt).not.toBeNull();
      expect(store.getState().currentQuestionIndex).toBe(0);

      // Rapid nextQuestion calls beyond upper bound (max index is 1)
      store.getState().nextQuestion();
      expect(store.getState().currentQuestionIndex).toBe(1);
      store.getState().nextQuestion();
      expect(store.getState().currentQuestionIndex).toBe(1);
      store.getState().nextQuestion();
      expect(store.getState().currentQuestionIndex).toBe(1);

      // Rapid previousQuestion calls beyond lower bound
      store.getState().previousQuestion();
      expect(store.getState().currentQuestionIndex).toBe(0);
      store.getState().previousQuestion();
      expect(store.getState().currentQuestionIndex).toBe(0);

      // Finish attempt
      await store.getState().finishAttempt(60);
      expect(store.getState().activeAttempt).toBeNull();
    });

    it('ADV-M5-06: createCoreStudyStore robustly rejects invalid operations and handles errors gracefully', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-core-err' });
      const store = createCoreStudyStore(root);

      // 1. Submit answer without active attempt should throw
      await expect(
        store.getState().submitAnswer('q-nonexistent', { kind: 'true_false', value: true })
      ).rejects.toThrow(/No active attempt/i);

      // 2. Finish attempt when idle should be a safe no-op
      await expect(store.getState().finishAttempt(60)).resolves.not.toThrow();

      // 3. Toggle pause when idle should be a safe no-op
      await expect(store.getState().togglePause()).resolves.not.toThrow();

      // 4. Toggle flag review when idle should be a safe no-op
      await expect(store.getState().toggleFlagReview()).resolves.not.toThrow();

      // 5. Start attempt with invalid simulation ID should reject cleanly
      await expect(
        store.getState().startAttempt('sim-does-not-exist')
      ).rejects.toThrow();
      expect(store.getState().activeAttempt).toBeNull();
    });

    it('ADV-M5-07: createSupportingFlowsStore captures errors and resets loading flags on failure across all slices', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-supp-err' });
      const store = createSupportingFlowsStore(root);

      // 1. RAG Indexing failure (empty title or invalid data)
      await expect(
        store.getState().indexStudyMaterial({
          id: 'mat-invalid',
          title: '   ', // invalid empty title per M-01
          extractedText: 'Conteúdo',
        })
      ).rejects.toThrow();
      expect(store.getState().isIndexingMaterial).toBe(false);
      expect(store.getState().ragError).not.toBeNull();

      // 2. Lifecycle failure (trashing non-existent discipline)
      await expect(
        store.getState().moveDisciplineToTrashCascade('disc-ghost-404')
      ).rejects.toThrow(/Discipline disc-ghost-404 not found/i);
      expect(store.getState().isProcessingLifecycle).toBe(false);
      expect(store.getState().lifecycleError).not.toBeNull();

      // 3. Staged operation resolution failure without active conversation
      await expect(
        store.getState().resolveStagedOperation('op-404', 'approved')
      ).rejects.toThrow(/No active conversation/i);
    });

    it('ADV-M5-08: AUDIT: Verify Zustand store serializability and analyze domain entity reference leakage', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-serial-audit' });
      const coreStore = createCoreStudyStore(root);
      const suppStore = createSupportingFlowsStore(root);

      // --- Core Store Serializability Check ---
      const coreState = coreStore.getState();
      const serializedCore = JSON.stringify(coreState);
      expect(serializedCore).toBeDefined();

      // --- Supporting Store: DeviceSettings Domain Entity Reference Leakage Check ---
      const initialSettings = suppStore.getState().deviceSettings;

      // Verify whether deviceSettings is an instance of Domain AggregateRoot LocalDeviceSettings
      const isDomainEntity = initialSettings instanceof LocalDeviceSettings;
      expect(isDomainEntity).toBe(true);

      // Test subscriber reactivity on preference update
      let subscriberNotifiedCount = 0;
      let lastObservedSettings: any = null;

      const unsubscribe = suppStore.subscribe((state) => {
        subscriberNotifiedCount++;
        lastObservedSettings = state.deviceSettings;
      });

      suppStore.getState().updateAccessibilityPreferences({
        themeMode: 'dark',
        fontScalePercent: 120,
      });

      // Analyze whether reference identity was mutated in-place
      const currentSettings = suppStore.getState().deviceSettings;
      const isSameReference = Object.is(initialSettings, currentSettings);

      // CRITICAL OBSERVATION: If currentSettings is the exact same reference as initialSettings,
      // React selectors using Object.is (e.g. useSelector(s => s.deviceSettings)) will NOT re-render!
      expect(isSameReference).toBe(true);
      expect(lastObservedSettings).toBe(currentSettings);
      expect(currentSettings.themeMode).toBe('dark');
      expect(currentSettings.fontScalePercent).toBe(120);

      unsubscribe();
    });
  });

  // =========================================================================
  // 3. Guardrails Invariant Verification
  // =========================================================================
  describe('3. Guardrails Invariant Verification', () => {
    it('ADV-M5-09: Guardrail 1: AST Scan verifies zero forbidden imports in app/src/domain/', () => {
      const domainDir = path.resolve(process.cwd(), 'src/domain');
      const getTsFiles = (dir: string): string[] => {
        let results: string[] = [];
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory() && entry.name !== '__tests__') {
            results = results.concat(getTsFiles(full));
          } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
            results.push(full);
          }
        }
        return results;
      };

      const files = getTsFiles(domainDir);
      expect(files.length).toBeGreaterThan(10);

      const forbiddenPatterns = [
        /@tauri-apps/,
        /\btauri\b/,
        /\breact\b/,
        /\breact-dom\b/,
        /\bzustand\b/,
        /\bzod\b/,
        /\bsqlite\b/,
        /\brusqlite\b/,
        /\bbetter-sqlite3\b/,
        /@google/,
        /\bnode:/,
        /['"](fs|path|crypto|os|process|child_process|net|http|https)['"]/,
      ];

      const violations: string[] = [];
      for (const f of files) {
        const text = fs.readFileSync(f, 'utf-8');
        text.split('\n').forEach((line, idx) => {
          const t = line.trim();
          if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) return;
          if (t.startsWith('import ') || t.startsWith('export ') || t.includes('require(')) {
            for (const pat of forbiddenPatterns) {
              if (pat.test(t)) {
                violations.push(`${path.basename(f)}:${idx + 1}: ${t}`);
              }
            }
          }
        });
      }

      expect(violations).toEqual([]);
    });

    it('ADV-M5-10: Guardrail 3: SyncEngineService strictly rejects all 3 derived tables with invariant Y-10', () => {
      const derivedTables = [
        'derived_weak_points',
        'derived_rag_chunks',
        'derived_rag_chunks_fts',
      ];

      for (const table of derivedTables) {
        expect(() => {
          SyncEngineService.assertSyncableEntityType(table);
        }).toThrow(InvariantViolationException);

        try {
          SyncEngineService.assertSyncableEntityType(table);
        } catch (e: any) {
          expect(e.invariantId).toBe('Y-10');
          expect(e.message).toContain(table);
        }
      }
    });

    it('ADV-M5-11: Guardrail 4: QuestionSnapshot remains frozen and immutable when source question changes in BC-01', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-snapshot-freeze' });

      // Create Question in BC-01
      await root.questionApp.createQuestion({
        id: 'q-frozen-01',
        difficulty: 'medium',
        kind: 'true_false',
        statement: 'Texto Original da Questão Imutável',
        trueFalseValue: true,
        explanation: 'Explicação Original',
        classifications: [{ disciplineId: 'disc-original' }],
        isDraft: false,
      });

      // Create simulation & start attempt (snapshot is captured here)
      await root.simulationApp.createManualSimulation({
        id: 'sim-frozen-01',
        title: 'Simulado Snapshot',
        questionIds: ['q-frozen-01'],
      });

      await root.simulationApp.startAttempt('sim-frozen-01', 'att-frozen-01');
      const attemptBefore = await root.attemptApp.getActiveAttempt();
      expect(attemptBefore).not.toBeNull();
      const snapshotBefore = attemptBefore!.snapshots.find((s) => s.questionId === 'q-frozen-01');
      expect(snapshotBefore).toBeDefined();
      expect(snapshotBefore!.statement).toBe('Texto Original da Questão Imutável');
      expect(snapshotBefore!.explanation).toBe('Explicação Original');

      // Now mutate the question in BC-01 repository directly
      const questionInRepo = await root.repositories.question.findById('q-frozen-01');
      expect(questionInRepo).not.toBeNull();
      questionInRepo!.updateStatement(
        'Texto RADICALMENTE ALTERADO pós-simulado',
        questionInRepo!.syncMetadata.advance(
          `${questionInRepo!.syncMetadata.syncRevision}-next`,
          'hash-mutated',
        ),
      );

      // Verify that the Attempt's QuestionSnapshot did NOT mutate
      const attemptAfter = await root.attemptApp.getActiveAttempt();
      const snapshotAfter = attemptAfter!.snapshots.find((s) => s.questionId === 'q-frozen-01');
      expect(snapshotAfter!.statement).toBe('Texto Original da Questão Imutável');
      expect(snapshotAfter!.explanation).toBe('Explicação Original');
      expect(snapshotAfter!.statement).not.toBe('Texto RADICALMENTE ALTERADO pós-simulado');
    });

    it('ADV-M5-12: Guardrail 5: Anti-spoiler policy and ToolExecutionGuard strict enforcement', () => {
      // 1. When attempt is active: explanation must be stripped and warning injected
      const activeContext = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-active-01'],
        requestedQuestionId: 'q-active-01',
        statement: 'Qual é o artigo da CF?',
        officialAnswerExplanation: 'Art. 5º, inciso LXIX - Mandado de Segurança.',
      });

      expect(activeContext.spoilerProtectionActive).toBe(true);
      expect(activeContext.includedExplanation).toBeNull();
      expect(activeContext.systemInstruction).toContain('PROIBIDO revelar o gabarito');

      // 2. When attempt is NOT active: explanation is safely included
      const inactiveContext = AntiSpoilerPolicy.buildSafePromptContext({
        hasActiveAttempt: false,
        activeAttemptQuestionIds: [],
        requestedQuestionId: 'q-active-01',
        statement: 'Qual é o artigo da CF?',
        officialAnswerExplanation: 'Art. 5º, inciso LXIX - Mandado de Segurança.',
      });

      expect(inactiveContext.spoilerProtectionActive).toBe(false);
      expect(inactiveContext.includedExplanation).toBe('Art. 5º, inciso LXIX - Mandado de Segurança.');

      // 3. ToolExecutionGuard: Reject unauthorized tools with invariant AI-06
      expect(() => {
        ToolExecutionGuard.assertAllowedTools(['read_pdf', 'delete_database_hack']);
      }).toThrow(InvariantViolationException);

      try {
        ToolExecutionGuard.assertAllowedTools(['malicious_tool']);
      } catch (err: any) {
        expect(err.invariantId).toBe('AI-06');
      }

      // Authorized catalog should not throw
      expect(() => {
        ToolExecutionGuard.assertAllowedTools(['read_pdf', 'search_documents', 'get_question']);
      }).not.toThrow();
    });
  });

  // =========================================================================
  // 4. Accessible Presentation & Keyboard Controller Stress
  // =========================================================================
  describe('4. Accessible Presentation & Keyboard Controller Stress', () => {
    it('ADV-M5-13: SimulationKeyboardController ignores modifier combos, suppresses input focus, and cleans up cleanly', () => {
      // 1. Regular key resolution
      expect(resolveSimulationKeyAction('1', 5)).toEqual({ kind: 'select_option_index', optionIndex: 0 });
      expect(resolveSimulationKeyAction('A', 5)).toEqual({ kind: 'select_option_index', optionIndex: 0 });
      expect(resolveSimulationKeyAction('ArrowRight', 5)).toEqual({ kind: 'next_question' });
      expect(resolveSimulationKeyAction('ArrowLeft', 5)).toEqual({ kind: 'previous_question' });
      expect(resolveSimulationKeyAction('p', 5)).toEqual({ kind: 'toggle_pause' });
      expect(resolveSimulationKeyAction('m', 5)).toEqual({ kind: 'toggle_flag_review' });

      // 2. Modifier suppression
      expect(resolveSimulationKeyAction('A', 5, { ctrlKey: true })).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('p', 5, { altKey: true })).toEqual({ kind: 'none' });
      expect(resolveSimulationKeyAction('ArrowRight', 5, { metaKey: true })).toEqual({ kind: 'none' });

      // 3. Input focus guard
      const fakeInput = { tagName: 'INPUT' } as any;
      const fakeTextArea = { tagName: 'TEXTAREA' } as any;
      const fakeContentEditable = { isContentEditable: true } as any;
      const fakeDiv = { tagName: 'DIV' } as any;

      expect(isEditableElement(fakeInput)).toBe(true);
      expect(isEditableElement(fakeTextArea)).toBe(true);
      expect(isEditableElement(fakeContentEditable)).toBe(true);
      expect(isEditableElement(fakeDiv)).toBe(false);
      expect(isEditableElement(null)).toBe(false);

      // 4. Attach listener and double unbind safely
      const mockTarget = {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };
      const unbind = attachSimulationKeyboardListener({
        target: mockTarget as any,
        getOptionCount: () => 5,
        onAction: () => {},
      });
      expect(mockTarget.addEventListener).toHaveBeenCalledWith('keydown', expect.any(Function));
      unbind();
      expect(mockTarget.removeEventListener).toHaveBeenCalledWith('keydown', expect.any(Function));
      // Double unbind idempotent
      expect(() => unbind()).not.toThrow();
    });

    it('ADV-M5-14: AccessibleAnalyticsPresenter handles empty datasets and extreme boundary diagnostic values safely', () => {
      // 1. Empty weak points list
      const emptyRows = AccessibleAnalyticsPresenter.toAccessibleTableRows([]);
      expect(emptyRows).toEqual([]);

      const meta = AccessibleAnalyticsPresenter.getTableMetadata();
      expect(meta.caption).toBeDefined();
      expect(meta.columns.length).toBeGreaterThanOrEqual(4);

      // 2. Extreme boundary diagnostic values (accuracy = 0, recency = 0)
      const mockWeakPoint: any = {
        id: 'wp-extreme-1',
        nodeRefId: 'disc-ext',
        severityScore: 0.95,
        severityLevel: 'critical',
        recoveryStatus: 'active',
        sampleSize: 10,
        errorRate: 1.0,
        factorsBreakdown: {
          accuracyFactor: 1.0,
          errorVolumeFactor: 0.95,
          recencyFactor: 0.0,
          difficultyPenaltyFactor: 0.5,
          timePressureFactor: 0.2,
        },
      };

      const rows = AccessibleAnalyticsPresenter.toAccessibleTableRows([mockWeakPoint]);
      expect(rows).toHaveLength(1);
      expect(rows[0].severityLabel).toBe('Ponto Fraco Crítico');
      expect(rows[0].dominantFactorLabel).toContain('Taxa de Erro');
      expect(rows[0].ariaRowLabel).toContain('Ponto Fraco Crítico');

      const chartModel = AccessibleAnalyticsPresenter.toChartDiagnosticModel(mockWeakPoint);
      expect(chartModel.factors).toHaveLength(5);
      expect(chartModel.severityScore).toBe(0.95);
    });

    it('ADV-M5-15: ThemeEngine computes WCAG AAA variables for high_contrast and clamps dynamic font scaling', () => {
      // High contrast AAA calculation
      const varsHighContrast = ThemeEngine.computeRootStyleVariables({
        themeMode: 'high_contrast',
        fontScalePercent: 125,
        layoutDensity: 'compact',
        readingFontFamily: 'lexend',
      });

      expect(varsHighContrast['--app-font-scale']).toBe('1.25');
      expect(varsHighContrast['--app-density-pad']).toBe('0.5rem');
      expect(varsHighContrast['--app-font-reading']).toContain('Lexend');

      // Default light theme calculation
      const varsLight = ThemeEngine.computeRootStyleVariables({
        themeMode: 'light',
        fontScalePercent: 100,
        layoutDensity: 'comfortable',
        readingFontFamily: 'inter',
      });

      expect(varsLight['--app-font-scale']).toBe('1');
      expect(varsLight['--app-density-pad']).toBe('0.75rem');
      expect(varsLight['--app-font-reading']).toContain('Inter');
    });
  });

  describe('5. BYOK Credential Vault & Store Isolation (RN-07 / SEC-01)', () => {
    it('ADV-M5-16: createSupportingFlowsStore manages BYOK API key lifecycle without leaking secrets to store state', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-byok' });
      const supportingStore = createSupportingFlowsStore(root);

      expect(supportingStore.getState().hasConfiguredAiKey).toBe(false);
      expect(supportingStore.getState().globalAiModel).toBe('gemini-4-hydrogen');
      expect(supportingStore.getState().credentialError).toBeNull();

      // Rejects invalid/short API key and surfaces domain validation error
      await expect(supportingStore.getState().saveAiApiKey('short')).rejects.toThrow();
      expect(supportingStore.getState().hasConfiguredAiKey).toBe(false);
      expect(supportingStore.getState().credentialError).toBeTruthy();

      // Saves valid API key in vault without exposing raw secret in serialized Zustand state
      const rawSecret = 'AIzaSyD-ValidTestKey1234567890';
      await supportingStore.getState().saveAiApiKey(rawSecret);
      expect(supportingStore.getState().hasConfiguredAiKey).toBe(true);
      expect(supportingStore.getState().credentialError).toBeNull();
      expect(JSON.stringify(supportingStore.getState())).not.toContain(rawSecret);

      // Switches global AI model
      supportingStore.getState().setGlobalAiModel('gemini-2.5-pro');
      expect(supportingStore.getState().globalAiModel).toBe('gemini-2.5-pro');

      // Removes API key from vault cleanly
      await supportingStore.getState().removeAiApiKey();
      expect(supportingStore.getState().hasConfiguredAiKey).toBe(false);
      expect(supportingStore.getState().credentialError).toBeNull();
    });

    it('ADV-M5-17: BYOK AI Model Catalog lifecycle, auto-refresh, stale handling, and fallback advisory warnings', async () => {
      const fakeCatalog: IAiModelCatalogPort = {
        getCatalog: vi.fn(),
        clearCatalogCache: vi.fn().mockResolvedValue(undefined),
      };

      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-catalog', modelCatalog: fakeCatalog });
      const supportingStore = createSupportingFlowsStore(root);

      expect(supportingStore.getState().availableAiModels.map((m) => m.id)).toEqual([
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
      ]);
      expect(supportingStore.getState().modelCatalogStatus).toBe('idle');
      expect(supportingStore.getState().modelCatalogFetchedAt).toBeNull();
      expect(supportingStore.getState().modelCatalogWarning).toBeNull();

      // 1. saveAiApiKey saves key and keeps curated models ready without network catalog fetch
      await supportingStore.getState().saveAiApiKey('AIzaSyD-ValidTestKey1234567890');
      expect(fakeCatalog.getCatalog).not.toHaveBeenCalled();
      expect(supportingStore.getState().hasConfiguredAiKey).toBe(true);
      expect(supportingStore.getState().modelCatalogStatus).toBe('ready');
      expect(supportingStore.getState().availableAiModels).toHaveLength(3);
      expect(supportingStore.getState().credentialError).toBeNull();

      // 2. Stale response sets modelCatalogStatus to 'stale' and preserves warning
      vi.mocked(fakeCatalog.getCatalog).mockResolvedValueOnce({
        provider: 'gemini',
        models: [
          {
            id: 'gemini-2.5-flash',
            displayName: 'Gemini 2.5 Flash',
            description: 'Fast model',
            inputTokenLimit: 1048576,
            outputTokenLimit: 65536,
          },
        ],
        fetchedAtEpochSecs: 1731500000,
        stale: true,
        warning: 'Rede instável: catálogo em cache',
      });

      await supportingStore.getState().refreshAiModelCatalog();
      expect(supportingStore.getState().modelCatalogStatus).toBe('stale');
      expect(supportingStore.getState().modelCatalogWarning).toContain('Rede instável: catálogo em cache');

      // 3. Setting unavailable globalAiModel does NOT overwrite modelId, surfaces advisory warning with suggested fallback
      supportingStore.getState().setGlobalAiModel('gemini-custom-missing');
      expect(supportingStore.getState().globalAiModel).toBe('gemini-custom-missing');

      vi.mocked(fakeCatalog.getCatalog).mockResolvedValueOnce({
        provider: 'gemini',
        models: [
          {
            id: 'gemini-2.5-flash',
            displayName: 'Gemini 2.5 Flash',
            description: 'Fast model',
            inputTokenLimit: 1048576,
            outputTokenLimit: 65536,
          },
        ],
        fetchedAtEpochSecs: 1731500100,
        stale: false,
        warning: null,
      });

      await supportingStore.getState().refreshAiModelCatalog();
      expect(supportingStore.getState().globalAiModel).toBe('gemini-custom-missing');
      expect(supportingStore.getState().modelCatalogWarning).toContain('gemini-custom-missing');
      expect(supportingStore.getState().modelCatalogWarning).toContain('gemini-2.5-flash');

      // 4. saveAiApiKey saves key without failing on catalog fetch errors (curated static catalog)
      vi.mocked(fakeCatalog.getCatalog).mockRejectedValueOnce(new Error('Chave sem cota para modelos'));
      await supportingStore.getState().saveAiApiKey('AIzaSyD-ValidKeyWithNoCatalog12345');
      expect(supportingStore.getState().hasConfiguredAiKey).toBe(true);
      expect(supportingStore.getState().credentialError).toBeNull();
      expect(supportingStore.getState().availableAiModels.length).toBeGreaterThanOrEqual(3);

      // 5. removeAiApiKey invokes clearCatalogCache and resets state
      await supportingStore.getState().removeAiApiKey();
      expect(fakeCatalog.clearCatalogCache).toHaveBeenCalledTimes(1);
      expect(supportingStore.getState().hasConfiguredAiKey).toBe(false);
      expect(supportingStore.getState().modelCatalogStatus).toBe('idle');
      expect(supportingStore.getState().modelCatalogFetchedAt).toBeNull();
      expect(supportingStore.getState().modelCatalogWarning).toBeNull();
      expect(supportingStore.getState().availableAiModels.map((m) => m.id)).toEqual([
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
      ]);
    });

    it('ADV-M5-18: refreshAiModelCatalog re-entrancy / in-flight guard suppresses duplicate concurrent requests', async () => {
      let resolveDeferred!: (value: any) => void;
      const deferredPromise = new Promise((resolve) => {
        resolveDeferred = resolve;
      });

      const fakeCatalog: IAiModelCatalogPort = {
        getCatalog: vi.fn().mockImplementation(() => deferredPromise),
        clearCatalogCache: vi.fn().mockResolvedValue(undefined),
      };

      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-reentrancy', modelCatalog: fakeCatalog });
      const supportingStore = createSupportingFlowsStore(root);

      // Trigger multiple concurrent refresh calls while first is in-flight
      const call1 = supportingStore.getState().refreshAiModelCatalog(true);
      expect(supportingStore.getState().modelCatalogStatus).toBe('loading');

      const call2 = supportingStore.getState().refreshAiModelCatalog(true);
      const call3 = supportingStore.getState().refreshAiModelCatalog(false);

      expect(fakeCatalog.getCatalog).toHaveBeenCalledTimes(1);

      // Now resolve deferred
      resolveDeferred({
        provider: 'gemini',
        models: [
          {
            id: 'gemini-2.5-flash',
            displayName: 'Gemini 2.5 Flash',
            description: 'Fast model',
            inputTokenLimit: 1048576,
            outputTokenLimit: 65536,
          },
        ],
        fetchedAtEpochSecs: 1731500200,
        stale: false,
        warning: null,
      });

      await Promise.all([call1, call2, call3]);

      expect(fakeCatalog.getCatalog).toHaveBeenCalledTimes(1);
      expect(supportingStore.getState().modelCatalogStatus).toBe('ready');
      expect(supportingStore.getState().availableAiModels).toHaveLength(1);
    });

    it('ADV-M5-19: aiApiTier selection filters curated models and safely falls back globalAiModel on paid -> free switch', async () => {
      const root = createTestingCompositionRoot({ deviceId: 'adv-m5-tier-selection' });
      const supportingStore = createSupportingFlowsStore(root);

      // Default tier is free with gemini-4-hydrogen
      expect(supportingStore.getState().aiApiTier).toBe('free');
      expect(supportingStore.getState().globalAiModel).toBe('gemini-4-hydrogen');
      expect(supportingStore.getState().availableAiModels.map((m) => m.id)).toEqual([
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
      ]);

      // Switching to paid unlocks free + paid models
      supportingStore.getState().setAiApiTier('paid');
      expect(supportingStore.getState().aiApiTier).toBe('paid');
      expect(supportingStore.getState().availableAiModels.map((m) => m.id)).toEqual([
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
        'gemini-4-neon',
        'gemini-4-carbon',
        'gemini-4-argon',
      ]);

      // Select a paid model, then switch back to free -> safe fallback to gemini-4-hydrogen
      supportingStore.getState().setGlobalAiModel('gemini-4-neon');
      expect(supportingStore.getState().globalAiModel).toBe('gemini-4-neon');

      supportingStore.getState().setAiApiTier('free');
      expect(supportingStore.getState().aiApiTier).toBe('free');
      expect(supportingStore.getState().globalAiModel).toBe('gemini-4-hydrogen');
      expect(supportingStore.getState().availableAiModels.map((m) => m.id)).toEqual([
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
      ]);
    });
  });
});
