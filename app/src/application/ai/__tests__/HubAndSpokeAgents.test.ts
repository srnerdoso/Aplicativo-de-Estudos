import { describe, it, expect, vi } from 'vitest';
import { CANONICAL_AI_TOOLS } from '../AiUseCases';
import { OrchestratorAgent } from '../agents/OrchestratorAgent';
import {
  createStagedOperationDispatcher,
  parseReorganizeKnowledgeTreePayload,
  parseStudyPlanRecommendationPayload,
} from '../StagedOperationHandlers';
import { IAiProviderPort } from '../../../domain/ai/IAiRepositories';
import { StagedOperation } from '../../../domain/ai/AiDomainModels';

describe('BC-05 Hub-and-Spoke Agents, Canonical Tools & Staged Handlers', () => {
  it('registers get_question in CANONICAL_AI_TOOLS (DA-03)', () => {
    const names = CANONICAL_AI_TOOLS.map((t) => t.name);
    expect(names).toContain('get_question');
    const getQuestion = CANONICAL_AI_TOOLS.find((t) => t.name === 'get_question');
    expect(getQuestion?.parametersSchema).toMatchObject({
      type: 'object',
      required: ['questionId'],
    });
  });

  it('registers all 5 SpecialistAgents in OrchestratorAgent (DA-01, AI-01)', () => {
    const mockProvider: IAiProviderPort = {
      generateResponse: vi.fn().mockResolvedValue('Resposta pedagógica'),
    };
    const orchestrator = new OrchestratorAgent(mockProvider);
    expect(orchestrator.getRegisteredRoles()).toEqual([
      'question_generator',
      'open_answer_grader',
      'tutor',
      'performance_analyst',
      'rag_researcher',
    ]);
  });

  it('enforces AI-03 on OpenAnswerGraderAgent (records aiModel and reviewStatus=pending_review)', async () => {
    const mockProvider: IAiProviderPort = {
      generateResponse: vi
        .fn()
        .mockResolvedValue('{"score": 85, "feedback": "Boa fundamentação jurídica."}'),
    };
    const orchestrator = new OrchestratorAgent(mockProvider);
    const result = await orchestrator.gradeOpenAnswer({
      questionStatement: 'Explique o princípio da legalidade.',
      referenceAnswer: 'Ninguém será obrigado a fazer ou deixar de fazer algo senão em virtude de lei.',
      userAnswer: 'Apenas a lei pode criar obrigações.',
      modelId: 'gemini-2.5-flash',
    });

    expect(result.score).toBe(85);
    expect(result.feedback).toBe('Boa fundamentação jurídica.');
    expect(result.aiModel).toBe('gemini-2.5-flash');
    expect(result.reviewStatus).toBe('pending_review');
  });

  it('enforces AntiSpoilerPolicy when dispatching TutorExplanationAgent during active attempt', async () => {
    const mockProvider: IAiProviderPort = {
      generateResponse: vi.fn().mockResolvedValue('Pense no conceito de controle difuso.'),
    };
    const orchestrator = new OrchestratorAgent(mockProvider);

    const res = await orchestrator.dispatch({
      targetRole: 'tutor',
      prompt: 'Qual a alternativa correta?',
      skills: [],
      slices: {
        question: 'Sobre controle difuso...',
        conversationWindow: [{ role: 'user', content: 'Oi' }],
      },
      attemptContext: {
        hasActiveAttempt: true,
        activeAttemptQuestionIds: ['q-10'],
        requestedQuestionId: 'q-10',
        statement: 'Sobre controle difuso...',
        officialAnswerExplanation: 'Alternativa B é a correta.',
      },
    });

    expect(res.spoilerProtectionActive).toBe(true);
    expect(res.effectiveAllowedTools).not.toContain('get_question');
    expect(res.effectiveAllowedTools).not.toContain('search_questions');
  });

  it('dispatches reorganize_knowledge_tree and study_plan_recommendation staged operations (AI-05)', async () => {
    const reorgExec = { execute: vi.fn().mockResolvedValue(undefined) };
    const planExec = { execute: vi.fn().mockResolvedValue(undefined) };

    const dispatch = createStagedOperationDispatcher({
      onReorganizeKnowledgeTree: reorgExec,
      onStudyPlanRecommendation: planExec,
    });

    const reorgOp: StagedOperation = {
      operationId: 'op-reorg-1',
      kind: 'reorganize_knowledge_tree',
      summary: 'Reorganizar Direito Constitucional',
      payloadJson: JSON.stringify({
        actions: [{ action: 'create_subject', parentNodeId: 'disc-1', name: 'Controle de Constitucionalidade' }],
      }),
      status: 'pending_review',
      createdAt: '2026-11-25T10:00:00.000Z',
    };

    const planOp: StagedOperation = {
      operationId: 'op-plan-1',
      kind: 'study_plan_recommendation',
      summary: 'Plano de revisão semanal',
      payloadJson: JSON.stringify({
        goalTitle: 'Revisão Constitucional',
        horizonDays: 7,
        items: [
          {
            topicTitle: 'Controle Difuso',
            priority: 'high',
            estimatedMinutes: 45,
            recommendedActivity: 'practice_questions',
          },
        ],
      }),
      status: 'pending_review',
      createdAt: '2026-11-25T10:00:00.000Z',
    };

    await dispatch(reorgOp);
    await dispatch(planOp);

    expect(reorgExec.execute).toHaveBeenCalledTimes(1);
    expect(planExec.execute).toHaveBeenCalledTimes(1);

    expect(() => parseReorganizeKnowledgeTreePayload('{"actions":[]}')).toThrow(/AI-05/);
    expect(() => parseStudyPlanRecommendationPayload('{"goalTitle":""}')).toThrow(/AI-05/);
  });
});
