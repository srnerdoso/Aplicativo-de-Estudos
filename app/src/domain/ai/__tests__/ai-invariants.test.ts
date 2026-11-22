import { describe, expect, it } from 'vitest';
import { SyncMetadata } from '../../shared/SyncMetadata';
import {
  AntiSpoilerPolicy,
  Conversation,
  Skill,
  ToolExecutionGuard,
} from '../AiDomainModels';

const meta = () =>
  SyncMetadata.createInitial('01700000000000-0000-dev1', 'hash-ai', '2026-10-29T10:00:00.000Z');

describe('BC-05 AI Orchestration, AntiSpoilerPolicy, StagedOperation & Skills (AI-01..AI-12)', () => {
  it('enforces AI-03 (Guardrail 5): sanitizes answer keys and blocks direct answer requests during in_progress attempt', () => {
    const context = AntiSpoilerPolicy.buildSafePromptContext({
      hasActiveAttempt: true,
      activeAttemptQuestionIds: ['q-active-1'],
      requestedQuestionId: 'q-active-1',
      statement: 'Qual o prazo decadencial do mandado de segurança?',
      officialAnswerExplanation: '120 dias (Art. 23 da Lei 12.016/2009)',
    });

    expect(context.spoilerProtectionActive).toBe(true);
    expect(context.includedExplanation).toBeNull(); // Answer key stripped!
    expect(context.systemInstruction).toContain('PROIBIDO revelar o gabarito');
  });

  it('enforces AI-06: allows only the closed catalog of 5 tools and blocks unauthorized tools in SkillManifest', () => {
    expect(() =>
      ToolExecutionGuard.assertAllowedTools(['search_documents', 'get_question']),
    ).not.toThrow();

    expect(() =>
      ToolExecutionGuard.assertAllowedTools(['search_documents', 'execute_shell_command']),
    ).toThrow(/AI-06/);

    expect(() =>
      Skill.create({
        id: 'sk-1',
        slug: 'bad-skill',
        name: 'Bad Skill',
        description: 'Invalid tool',
        manifest: {
          version: '1.0.0',
          targetAgent: 'tutor',
          systemPromptTemplate: 'Ajude o aluno',
          allowedTools: ['drop_database'],
        },
        isBuiltin: false,
        syncMetadata: meta(),
      }),
    ).toThrow(/AI-06/);
  });

  it('enforces AI-05 (Guardrail 5): keeps AI-generated mutations in StagedOperation (draft) until explicit user approval', () => {
    const conv = Conversation.create('conv-1', 'Estudo de Constitucional', meta());
    conv.stageOperation({
      operationId: 'stg-1',
      kind: 'create_draft_question',
      summary: 'Questão gerada sobre Controle Difuso',
      payloadJson: '{"statement":"..."}',
      createdAt: '2026-10-29T12:00:00.000Z',
    });

    expect(conv.stagedOperations[0].status).toBe('pending_review');
    conv.resolveStagedOperation('stg-1', 'approved');
    expect(conv.stagedOperations[0].status).toBe('approved');
  });

  it('enforces AI-06: allows create_draft_simulation in the closed catalog and continues blocking unauthorized tools', () => {
    expect(() =>
      ToolExecutionGuard.assertAllowedTools([
        'search_questions',
        'get_performance',
        'create_draft_simulation',
      ]),
    ).not.toThrow();

    expect(() =>
      ToolExecutionGuard.assertAllowedTools(['create_draft_simulation', 'delete_all_simulations']),
    ).toThrow(/AI-06/);
  });

  it('enforces AI-05: supports create_draft_simulation as a StagedOperation kind pending explicit user approval', () => {
    const conv = Conversation.create('conv-sim-1', 'Simulado Personalizado', meta());
    conv.stageOperation({
      operationId: 'stg-sim-1',
      kind: 'create_draft_simulation',
      summary: 'Simulado de revisão de Direito Constitucional',
      payloadJson: JSON.stringify({
        title: 'Simulado IA - Constitucional',
        mode: 'manual',
        questionIds: ['q-1', 'q-2'],
      }),
      createdAt: '2026-11-21T12:00:00.000Z',
    });

    expect(conv.stagedOperations[0].kind).toBe('create_draft_simulation');
    expect(conv.stagedOperations[0].status).toBe('pending_review');
    conv.resolveStagedOperation('stg-sim-1', 'approved');
    expect(conv.stagedOperations[0].status).toBe('approved');
  });

  it('enforces AI-06: allows create_draft_question in the closed catalog', () => {
    expect(() =>
      ToolExecutionGuard.assertAllowedTools([
        'search_documents',
        'search_questions',
        'create_draft_question',
      ]),
    ).not.toThrow();
    expect(ToolExecutionGuard.ALLOWED_TOOLS).toContain('create_draft_question');
  });

  it('enforces AI-06: allows list_materials and read_pdf in the closed catalog and blocks unauthorized tools (#33)', () => {
    expect(() =>
      ToolExecutionGuard.assertAllowedTools(['list_materials', 'read_pdf', 'search_documents']),
    ).not.toThrow();
    expect(ToolExecutionGuard.ALLOWED_TOOLS).toContain('list_materials');
    expect(ToolExecutionGuard.ALLOWED_TOOLS).toContain('read_pdf');

    expect(() =>
      ToolExecutionGuard.assertAllowedTools(['list_materials', 'read_arbitrary_file']),
    ).toThrow(/AI-06/);
  });
});
