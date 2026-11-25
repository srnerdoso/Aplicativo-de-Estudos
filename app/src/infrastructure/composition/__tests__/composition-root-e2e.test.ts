import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  createProductionCompositionRoot,
  createTestingCompositionRoot,
  DefaultStubAiProvider,
} from '../CompositionRoot';
import { ISqliteConnection } from '../../repositories/ISqliteConnection';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';
import { SyncEngineService } from '../../../domain/sync/SyncDomainModels';

function getDomainTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  let files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== '__tests__') {
        files = files.concat(getDomainTsFiles(fullPath));
      }
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.spec.ts')
    ) {
      files.push(fullPath);
    }
  }

  return files;
}

describe('Plan 12: Supporting UI Flows & Composition Root E2E Integration', () => {
  describe('1. Full End-to-End Workflow Across All 8 Bounded Contexts (BC-01..BC-08)', () => {
    it('exercises complete cross-BC lifecycle from knowledge creation to sync and settings', async () => {
      const aiProvider = new DefaultStubAiProvider();
      const root = createTestingCompositionRoot({ deviceId: 'test-device-01', aiProvider });
      const store = createSupportingFlowsStore(root);

      // --- BC-01: Knowledge & Questions ---
      await root.knowledgeApp.createDiscipline({
        id: 'disc-const',
        name: 'Direito Constitucional',
        description: 'Normas fundamentais e organização do Estado',
      });

      for (let i = 1; i <= 3; i++) {
        await root.questionApp.createQuestion({
          id: `q-cf-${i}`,
          difficulty: 'hard',
          kind: 'true_false',
          statement: `Questão CF ${i}: Todos são iguais perante a lei sem distinção de qualquer natureza.`,
          trueFalseValue: true,
          explanation: 'Gabarito Oficial: O caput do art. 5º consagra a isonomia material e formal.',
          classifications: [{ disciplineId: 'disc-const' }],
          isDraft: false,
        });
      }

      // --- BC-04: RAG Local & Citações ---
      await store.getState().indexStudyMaterial({
        id: 'mat-cf-01',
        title: 'Constituição Federal de 1988',
        extractedText: 'Art. 5º Todos são iguais perante a lei, sem distinção de qualquer natureza, garantindo-se aos brasileiros e aos estrangeiros residentes no País a inviolabilidade do direito à vida, à liberdade, à igualdade, à segurança e à propriedade.',
      });

      await store.getState().searchMaterials('iguais perante a lei', 3);
      expect(store.getState().ragCitations.length).toBeGreaterThan(0);
      expect(store.getState().ragCitations[0].materialTitle).toBe('Constituição Federal de 1988');

      // --- BC-02: Simulados & Tentativas ---
      await root.simulationApp.createManualSimulation({
        id: 'sim-cf-01',
        title: 'Simulado Artigo 5º CF',
        questionIds: ['q-cf-1', 'q-cf-2', 'q-cf-3'],
      });

      await root.simulationApp.startAttempt('sim-cf-01', 'att-cf-01');
      const activeAttempt = await root.attemptApp.getActiveAttempt();
      expect(activeAttempt).not.toBeNull();
      expect(activeAttempt?.id).toBe('att-cf-01');

      // --- BC-05: IA Tutor & Anti-Spoiler Protection ---
      await store.getState().startAiConversation('conv-tutor-01', 'Dúvidas Simulado CF');
      await store.getState().sendAiMessage('Qual o gabarito da questão 1?', 'q-cf-1');

      expect(store.getState().spoilerProtectionActive).toBe(true);
      expect(aiProvider.lastSystemInstruction).toContain('PROIBIDO revelar o gabarito');

      // --- BC-02: Submit Answers & Finish Attempt ---
      root.analyticsApp.setMinSampleSize(3);
      await root.simulationApp.submitAnswer('att-cf-01', 'q-cf-1', { kind: 'true_false', value: false }, 30);
      await root.simulationApp.submitAnswer('att-cf-01', 'q-cf-2', { kind: 'true_false', value: false }, 30);
      await root.simulationApp.submitAnswer('att-cf-01', 'q-cf-3', { kind: 'true_false', value: false }, 30);

      await root.simulationApp.finishAttempt('att-cf-01', 90);

      // --- BC-03: Reactive Event Projection (AttemptFinishedEvent -> derived_weak_points) ---
      const weakPoints = await root.analyticsApp.listWeakPoints();
      expect(weakPoints.length).toBeGreaterThan(0);
      const wp = weakPoints.find((w) => w.id.includes('disc-const') || (w as any).nodeRefId?.includes('disc-const'));
      expect(wp).toBeDefined();

      // --- BC-05: StagedOperation Quarantine & Human Approval ---
      const stagedOp = await store.getState().generateQuestionDraft(
        'Rascunho de questão sobre remédios constitucionais',
        JSON.stringify({ statement: 'Conceder-se-á mandado de segurança...', correctAnswer: true })
      );
      expect(stagedOp.status).toBe('pending_review');

      await store.getState().resolveStagedOperation(stagedOp.operationId, 'approved');
      expect(store.getState().stagedOperations).toHaveLength(1);
      expect(store.getState().stagedOperations[0].status).toBe('approved');

      // --- BC-06: Ciclo de Vida, Lixeira em Cascata & Deduplicação ---
      const batchId = await store.getState().moveDisciplineToTrashCascade('disc-const', 'trash-batch-cf');
      expect(batchId).toBe('trash-batch-cf');

      const discAfterTrash = await root.repositories.knowledge.findDisciplineById('disc-const');
      expect(discAfterTrash?.isActive).toBe(false);

      await store.getState().restoreBatchFromTrash('trash-batch-cf');
      const discRestored = await root.repositories.knowledge.findDisciplineById('disc-const');
      expect(discRestored?.isActive).toBe(true);

      const dupResults = await store.getState().checkImportDuplicates([
        'Questão CF 1: Todos são iguais perante a lei sem distinção de qualquer natureza.',
      ]);
      expect(dupResults).toHaveLength(1);
      expect(dupResults[0].status).toBe('exact_duplicate');
      expect(dupResults[0].similarity).toBe(1.0);

      // --- BC-07: Sincronização & Resolução de Conflitos ---
      await store.getState().connectSyncProvider('local_folder', 'E2E Sync Folder');
      const pullResult = await store.getState().pullAndReconcile('device-01');
      expect(pullResult).toBeDefined();
      expect(store.getState().syncStatus).toBe('idle');

      // --- BC-08: Preferências Locais de Acessibilidade & Tema ---
      store.getState().updateAccessibilityPreferences({
        themeMode: 'high_contrast',
        fontScalePercent: 125,
        layoutDensity: 'spacious',
        readingFontFamily: 'lexend',
      });

      const updatedSettings = store.getState().deviceSettings;
      expect(updatedSettings.themeMode).toBe('high_contrast');
      expect(updatedSettings.fontScalePercent).toBe(125);
      expect(updatedSettings.layoutDensity).toBe('spacious');
      expect(updatedSettings.readingFontFamily).toBe('lexend');
    });
  });

  describe('2. Guardrail 1: Absolute Domain Purity', () => {
    it('verifies that app/src/domain/ contains ZERO forbidden UI, database, or runtime imports', () => {
      const domainDir = path.resolve(process.cwd(), 'src/domain');
      const files = getDomainTsFiles(domainDir);
      expect(files.length).toBeGreaterThan(0);

      const forbidden = [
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

      for (const filePath of files) {
        const content = fs.readFileSync(filePath, 'utf-8');
        const lines = content.split('\n');

        lines.forEach((line, index) => {
          const trimmed = line.trim();
          if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
            return;
          }
          if (trimmed.startsWith('import ') || trimmed.startsWith('export ') || trimmed.includes('require(')) {
            for (const pattern of forbidden) {
              if (pattern.test(trimmed)) {
                violations.push(`${path.basename(filePath)}:${index + 1} -> ${trimmed}`);
              }
            }
          }
        });
      }

      expect(violations).toEqual([]);
    });
  });

  describe('3. Guardrail 2: Explicit UnitOfWork Transactional Boundaries', () => {
    it('aborts persistence, restores repository snapshots, and dispatches ZERO post-commit events on rollback', async () => {
      const root = createTestingCompositionRoot();
      const eventSpy = vi.fn();
      root.eventBus.subscribe('AttemptFinishedEvent', eventSpy);

      await root.knowledgeApp.createDiscipline({
        id: 'disc-uow-test',
        name: 'Transação Teste',
      });

      // Execute transaction that fails midway
      await expect(
        root.uow.execute(async (txId) => {
          const disc = await root.repositories.knowledge.findDisciplineById('disc-uow-test');
          if (disc) {
            disc.rename('Nome Provisório Mutado', disc.syncMetadata.advance(root.clock.now().toString(), 'h1'));
            await root.repositories.knowledge.saveDiscipline(disc, txId);
          }
          throw new Error('Forced transactional failure before commit');
        })
      ).rejects.toThrow('Forced transactional failure before commit');

      // Verification: repository state rolled back to original
      const discAfterRollback = await root.repositories.knowledge.findDisciplineById('disc-uow-test');
      expect(discAfterRollback?.name).toBe('Transação Teste');
      expect(eventSpy).not.toHaveBeenCalled();
    });
  });

  describe('4. Guardrail 3: Strict Segregation of Primary vs Local Derived State', () => {
    it('completely reconstructs derived_weak_points from primary attempt history and rejects sync participation', async () => {
      const root = createTestingCompositionRoot();
      root.analyticsApp.setMinSampleSize(3);

      // Seed knowledge and finished attempt with 3 errors
      await root.knowledgeApp.createDiscipline({ id: 'disc-math', name: 'Matemática' });
      for (let i = 1; i <= 3; i++) {
        await root.questionApp.createQuestion({
          id: `q-m-${i}`,
          difficulty: 'hard',
          kind: 'true_false',
          statement: `Questão M ${i}`,
          trueFalseValue: true,
          classifications: [{ disciplineId: 'disc-math' }],
          isDraft: false,
        });
      }

      await root.simulationApp.createManualSimulation({
        id: 'sim-math',
        title: 'Simulado Matemática',
        questionIds: ['q-m-1', 'q-m-2', 'q-m-3'],
      });

      await root.simulationApp.startAttempt('sim-math', 'att-math-01');
      await root.simulationApp.submitAnswer('att-math-01', 'q-m-1', { kind: 'true_false', value: false }, 30);
      await root.simulationApp.submitAnswer('att-math-01', 'q-m-2', { kind: 'true_false', value: false }, 30);
      await root.simulationApp.submitAnswer('att-math-01', 'q-m-3', { kind: 'true_false', value: false }, 30);
      await root.simulationApp.finishAttempt('att-math-01', 90);

      // Verify derived weak points created
      let weakPoints = await root.repositories.derivedWeakPoint.listAll();
      expect(weakPoints.length).toBeGreaterThan(0);

      // Clear derived repository completely (simulating data purge or cache rebuild)
      await root.repositories.derivedWeakPoint.clearAll();
      const emptyCheck = await root.repositories.derivedWeakPoint.listAll();
      expect(emptyCheck).toHaveLength(0);

      // Rebuild 100% locally from primary attempts (RN-21)
      await root.analyticsApp.rebuildDerivedWeakPoints();
      weakPoints = await root.repositories.derivedWeakPoint.listAll();
      expect(weakPoints.length).toBeGreaterThan(0);

      // Verify invariant Y-10: derived table must be rejected by SyncEngine
      expect(() => {
        SyncEngineService.assertSyncableEntityType('derived_weak_points');
      }).toThrow(/Derived table 'derived_weak_points' is strictly forbidden from participating in cloud synchronization/);
    });
  });

  describe('5. Guardrail 4: Immutability of Simulation History & QuestionSnapshots', () => {
    it('preserves immutable QuestionSnapshot in attempt even after original question is updated or mutated', async () => {
      const root = createTestingCompositionRoot();

      // Create discipline and question
      await root.knowledgeApp.createDiscipline({ id: 'disc-imm', name: 'Imutabilidade' });
      await root.questionApp.createQuestion({
        id: 'q-immutable-test',
        difficulty: 'medium',
        kind: 'true_false',
        statement: 'Texto Original Imutável da Questão',
        trueFalseValue: true,
        explanation: 'Explicação Original',
        classifications: [{ disciplineId: 'disc-imm' }],
        isDraft: false,
      });

      // Create simulation and start attempt
      await root.simulationApp.createManualSimulation({
        id: 'sim-immutable',
        title: 'Simulado Imutabilidade',
        questionIds: ['q-immutable-test'],
      });

      await root.simulationApp.startAttempt('sim-immutable', 'att-imm-01');
      await root.simulationApp.submitAnswer('att-imm-01', 'q-immutable-test', { kind: 'true_false', value: true }, 25);
      await root.simulationApp.finishAttempt('att-imm-01', 25);

      // Later: Original question in BC-01 is updated with new content and version bump
      await root.questionApp.updateQuestionContent({
        questionId: 'q-immutable-test',
        statement: 'TEXTO MODIFICADO SUBSEQUENTE',
        explanation: 'EXPLICAÇÃO MODIFICADA',
      });

      // Verification: Attempt's QuestionSnapshot remains untouched and identical to creation time
      const attempt = await root.attemptApp.getAttempt('att-imm-01');
      expect(attempt).not.toBeNull();
      const snapshot = attempt?.snapshots.find((s) => s.questionId === 'q-immutable-test');
      expect(snapshot?.statement).toBe('Texto Original Imutável da Questão');
      expect(snapshot?.explanation).toBe('Explicação Original');
    });
  });

  describe('6. Guardrail 5: Anti-Spoiler Policy & AI Staging Quarantine', () => {
    it('suppresses answer explanation during active attempt and keeps AI-generated drafts in quarantine until approved', async () => {
      const aiProvider = new DefaultStubAiProvider();
      const root = createTestingCompositionRoot({ aiProvider });

      // Create discipline and question with confidential explanation
      await root.knowledgeApp.createDiscipline({ id: 'disc-sec', name: 'Segurança Constitucional' });
      await root.questionApp.createQuestion({
        id: 'q-secret-answer',
        difficulty: 'hard',
        kind: 'true_false',
        statement: 'A Constituição é a lei suprema do ordenamento.',
        trueFalseValue: true,
        explanation: 'CONFIDENCIAL: A alternativa é verdadeira com base na pirâmide kelseniana.',
        classifications: [{ disciplineId: 'disc-sec' }],
        isDraft: false,
      });

      await root.simulationApp.createManualSimulation({
        id: 'sim-active-exam',
        title: 'Simulado Ativo Prova',
        questionIds: ['q-secret-answer'],
      });

      // Start attempt: exam is active
      await root.simulationApp.startAttempt('sim-active-exam', 'att-active-01');

      // AI Tutor is queried about the active question
      await root.aiApp.askContextualTutor({
        conversationId: 'conv-anti-spoiler',
        userQuestion: 'Qual é o gabarito dessa questão?',
        contextQuestionId: 'q-secret-answer',
      });

      // Verify Guardrail 5 enforcement: prompt MUST include anti-spoiler instruction and NOT include secret explanation
      expect(aiProvider.lastSystemInstruction).toContain('PROIBIDO revelar o gabarito ou alternativa correta');
      expect(aiProvider.lastSystemInstruction).not.toContain('CONFIDENCIAL: A alternativa é verdadeira');

      // AI creates a draft question: MUST be held in staging quarantine (pending_review)
      const staged = await root.aiApp.generateQuestionDraft({
        conversationId: 'conv-anti-spoiler',
        operationId: 'op-draft-001',
        summary: 'Proposta de nova questão pela IA',
        questionDataJson: JSON.stringify({ statement: 'Rascunho não publicado' }),
      });

      expect(staged.status).toBe('pending_review');

      // Question repository must NOT have saved this draft as active question yet
      const foundInCatalog = await root.repositories.question.findById('op-draft-001');
      expect(foundInCatalog).toBeNull();
    });
  });

  describe('7. Production Composition Root — askContextualTutor SQLite Wiring (#26)', () => {
    it('persists conversation in production SQLite repository and enforces AI-03 against production attempt repository', async () => {
      const conversations = new Map<string, Record<string, unknown>>();
      const activeAttemptRow = {
        id: 'att-prod-active-1',
        simulation_id: 'sim-prod-1',
        status: 'in_progress',
        started_at: '2026-11-22T12:00:00.000Z',
        paused_at: null,
        finished_at: null,
        elapsed_seconds: 15,
        total_score: 0,
        max_score: 1,
        lifecycle_status: 'active',
        deleted_at: null,
        trash_batch_id: null,
        sync_revision: '0001-0000-dev',
        sync_base_revision: null,
        sync_content_hash: 'hash-att-1',
        created_at: '2026-11-22T12:00:00.000Z',
        updated_at: '2026-11-22T12:00:00.000Z',
      };
      const attemptResponseRow = {
        attempt_id: 'att-prod-active-1',
        question_id: 'q-prod-secret-1',
        position_index: 0,
        question_snapshot_json: JSON.stringify({
          questionId: 'q-prod-secret-1',
          version: 1,
          kind: 'true_false',
          difficulty: 'hard',
          statement: 'Controle concentrado é exercido pelo STF.',
          explanation: 'SEGREDO_PRODUCAO: Gabarito verdadeiro.',
          trueFalseValue: true,
          classifications: [{ disciplineId: 'disc-const' }],
        }),
        submitted_answer_json: null,
        is_correct: null,
        score_awarded: 0,
        time_spent_seconds: 0,
        flagged_for_review: 0,
        answered_at: null,
      };

      const fakeSqliteConn: ISqliteConnection = {
        execute: async (sql: string, params: unknown[] = []) => {
          if (sql.includes('INSERT INTO ai_conversations')) {
            const [
              id,
              title,
              context_bundle_json,
              messages_json,
              staged_operations_json,
              lifecycle_status,
              deleted_at,
              trash_batch_id,
              sync_revision,
              sync_base_revision,
              sync_content_hash,
              created_at,
              updated_at,
            ] = params;
            conversations.set(String(id), {
              id,
              title,
              context_bundle_json,
              messages_json,
              staged_operations_json,
              lifecycle_status,
              deleted_at,
              trash_batch_id,
              sync_revision,
              sync_base_revision,
              sync_content_hash,
              created_at,
              updated_at,
            });
            return 1;
          }
          return 0;
        },
        query: async <T>(sql: string, params: unknown[] = []): Promise<T[]> => {
          if (sql.includes('FROM ai_conversations') && sql.includes('WHERE id = ?')) {
            const row = conversations.get(String(params[0]));
            return row ? ([row] as T[]) : [];
          }
          if (sql.includes('FROM attempts')) {
            return [activeAttemptRow] as T[];
          }
          if (sql.includes('FROM attempt_responses')) {
            return [attemptResponseRow] as T[];
          }
          return [];
        },
      };

      const aiProvider = new DefaultStubAiProvider();
      const fakeUow = {
        begin: async () => 'tx-prod-test',
        commit: async () => {},
        rollback: async () => {},
        getActiveTransactionId: () => 'tx-prod-test',
        collectEventsFrom: () => {},
        addDomainEvents: () => {},
        execute: async <TResult>(work: (txId: string, uow: any) => Promise<TResult>) =>
          work('tx-prod-test', fakeUow),
      };
      const prodRoot = createProductionCompositionRoot(fakeSqliteConn, {
        deviceId: 'dev-prod-wiring',
        aiProvider,
        uow: fakeUow,
      });

      await prodRoot.aiApp.askContextualTutor({
        conversationId: 'conv-prod-1',
        userQuestion: 'Explique controle concentrado',
        contextQuestionId: 'q-prod-secret-1',
      });

      const savedConv = await prodRoot.repositories.conversation.findById('conv-prod-1');
      expect(savedConv).not.toBeNull();
      expect(savedConv?.messages.length).toBeGreaterThanOrEqual(2);
      expect(aiProvider.lastSystemInstruction).toContain('PROIBIDO revelar o gabarito ou alternativa correta');
      expect(aiProvider.lastSystemInstruction).not.toContain('SEGREDO_PRODUCAO');
    });
  });
});
