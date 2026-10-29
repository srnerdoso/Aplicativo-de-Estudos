/**
 * StudyApp E2E Test Infrastructure - Fake AI Provider
 * 100% offline, deterministic mock for Google Gemini API and AntiSpoilerPolicy validation.
 */

import type { IFakeAiProvider, StagedOperationPayload } from './types.ts';

export class FakeAiProvider implements IFakeAiProvider {
  public lastPrompt = '';
  public lastSystemInstruction = '';
  public lastContextQuestionId: string | null = null;
  public spoilerProtectionEnforced = false;
  public failNextCall = false;

  private callCount = 0;

  async generateCompletion(input: {
    systemInstruction: string;
    userPrompt: string;
    contextQuestionId?: string;
  }): Promise<string> {
    if (this.failNextCall) {
      this.failNextCall = false;
      throw new Error('FakeAiProvider: Simulated API error (HTTP 429 Rate Limit Exceeded)');
    }

    this.callCount++;
    this.lastSystemInstruction = input.systemInstruction;
    this.lastPrompt = input.userPrompt;
    this.lastContextQuestionId = input.contextQuestionId ?? null;

    // Check if Anti-Spoiler Guard is active in the prompt
    if (
      input.systemInstruction.includes('MODO SIMULADO ATIVO (AI-03)') ||
      input.systemInstruction.includes('PROIBIDO REVELAR GABARITO') ||
      input.systemInstruction.includes('AntiSpoilerPolicy')
    ) {
      this.spoilerProtectionEnforced = true;
      return (
        'Resposta Pedagógica com Proteção Anti-Spoiler Ativa:\n' +
        'Com base nos princípios aplicáveis ao tópico em questão, foque nos conceitos fundamentais e analise as alternativas com atenção. ' +
        'O gabarito comentado estará disponível integralmente após a conclusão da prova.'
      );
    }

    this.spoilerProtectionEnforced = false;
    return (
      `Resposta Pedagógica Completa:\n` +
      `Para a pergunta "${input.userPrompt}", a explicação detalhada aborda todos os fundamentos, ` +
      `justificando cada alternativa e elucidando os conceitos subjacentes.`
    );
  }

  async generateQuestionDraft(topic: string, difficulty: string): Promise<StagedOperationPayload> {
    const operationId = `stage-op-gen-${Date.now()}-${++this.callCount}`;
    const questionPayload = {
      id: `ai-q-${this.callCount}`,
      topic,
      difficulty,
      statement: `Questão gerada por IA sobre ${topic} (${difficulty})`,
      explanation: `Explicação detalhada dos conceitos sobre ${topic}`,
      kind: 'single_choice',
      options: [
        { id: 'opt-a', text: `Alternativa correta sobre ${topic}` },
        { id: 'opt-b', text: `Alternativa distratora 1` },
        { id: 'opt-c', text: `Alternativa distratora 2` },
        { id: 'opt-d', text: `Alternativa distratora 3` },
      ],
      correctOptionId: 'opt-a',
    };

    return {
      operationId,
      kind: 'generate_question',
      summary: `Proposta de questão inédita sobre ${topic} [${difficulty}]`,
      payloadJson: JSON.stringify(questionPayload),
      status: 'pending_review',
    };
  }

  reset(): void {
    this.lastPrompt = '';
    this.lastSystemInstruction = '';
    this.lastContextQuestionId = null;
    this.spoilerProtectionEnforced = false;
    this.failNextCall = false;
    this.callCount = 0;
  }
}
