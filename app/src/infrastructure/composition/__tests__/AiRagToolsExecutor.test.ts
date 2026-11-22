import { describe, expect, it, vi } from 'vitest';
import {
  AiProviderGenerateOptions,
  AiProviderResponse,
  IAiProviderPort,
} from '../../../domain/ai/IAiRepositories';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import { createTestingCompositionRoot } from '../CompositionRoot';
import { createSupportingFlowsStore } from '../../../presentation/stores/createSupportingFlowsStore';

class ScriptedRagToolProvider implements IAiProviderPort {
  public readonly toolResults: Array<{ name: string; response: Record<string, unknown> }> = [];
  private step = 0;

  constructor(private readonly mode: 'discover_and_read' | 'read_trashed', private readonly trashedId?: string) {}

  async generateResponse(): Promise<string> {
    return 'Resposta direta';
  }

  async generateWithTools(
    _prompt: string,
    options?: AiProviderGenerateOptions,
  ): Promise<AiProviderResponse> {
    const turns = options?.toolTurns ?? [];
    this.toolResults.length = 0;
    for (const turn of turns) {
      for (const res of turn.results) {
        this.toolResults.push({ name: res.name, response: res.result });
      }
    }

    if (this.mode === 'read_trashed') {
      if (this.step === 0) {
        this.step += 1;
        return {
          text: '',
          toolCalls: [{ name: 'read_pdf', args: { materialId: this.trashedId } }],
        };
      }
      return {
        text: 'Esse material está na lixeira e não pode ser consultado.',
        toolCalls: [],
      };
    }

    // discover_and_read mode
    if (this.step === 0) {
      this.step += 1;
      return {
        text: '',
        toolCalls: [{ name: 'list_materials', args: { query: 'constitucional' } }],
      };
    }

    if (this.step === 1) {
      this.step += 1;
      const listResp = this.toolResults[0]?.response as { materials?: Array<{ materialId: string }> } | undefined;
      const discoveredId = listResp?.materials?.[0]?.materialId ?? 'missing';
      return {
        text: '',
        toolCalls: [
          {
            name: 'read_pdf',
            args: { materialId: discoveredId, chunkOffset: 0, limit: 2 },
          },
        ],
      };
    }

    return {
      text: 'Conforme a apostila de Direito Constitucional, o controle difuso é exercido por qualquer juiz.',
      toolCalls: [],
    };
  }
}

describe('CompositionRoot & Store — AI RAG Tools Executor & Observability (Issue #33)', () => {
  it('wires list_materials and read_pdf through AiApplicationService with explicador-rag skill without unsupported status', async () => {
    const provider = new ScriptedRagToolProvider('discover_and_read');
    const root = createTestingCompositionRoot({
      deviceId: 'dev-exec-33',
      aiProvider: provider,
    });

    await root.aiApp.ensureBuiltinSkills();
    await root.ragApp.registerAndIndexMaterial({
      id: 'mat-const-33',
      title: 'Apostila de Direito Constitucional',
      format: 'pdf',
      filePath: '/docs/const33.pdf',
      contentSha256: 'sha-const-33',
      fileSizeBytes: 8000,
      associations: [new KnowledgeNodeRef({ disciplineId: 'disc-const', subjectId: null, subtopicId: null })],
      extractedText: '# Controle Difuso\n\nQualquer juiz pode declarar inconstitucionalidade incidentalmente.',
    });

    await root.aiApp.startConversation('conv-rag-33', 'Dúvida sobre apostila');
    const result = await root.aiApp.sendMessage({
      conversationId: 'conv-rag-33',
      userMessage: 'Leia minha apostila de Direito Constitucional e explique controle difuso.',
      activeSkillId: 'skill-builtin-explicador-rag',
    });

    expect(result.assistantReply).toContain('controle difuso');
    expect(provider.toolResults).toHaveLength(2);
    expect(provider.toolResults[0].name).toBe('list_materials');
    expect(provider.toolResults[0].response.status).not.toBe('unsupported');
    expect((provider.toolResults[0].response.materials as Array<{ materialId: string }>)[0].materialId).toBe(
      'mat-const-33',
    );

    expect(provider.toolResults[1].name).toBe('read_pdf');
    expect(provider.toolResults[1].response.status).toBe('ok');
    expect(provider.toolResults[1].response.materialId).toBe('mat-const-33');
    expect((provider.toolResults[1].response.chunks as unknown[]).length).toBeGreaterThan(0);
  });

  it('returns status trashed without leaking chunks when read_pdf targets a trashed material', async () => {
    const provider = new ScriptedRagToolProvider('read_trashed', 'mat-trashed-33');
    const root = createTestingCompositionRoot({
      deviceId: 'dev-exec-trash-33',
      aiProvider: provider,
    });

    await root.aiApp.ensureBuiltinSkills();
    await root.ragApp.registerAndIndexMaterial({
      id: 'mat-trashed-33',
      title: 'Material na Lixeira',
      format: 'pdf',
      filePath: '/docs/trashed33.pdf',
      contentSha256: 'sha-trashed-33',
      fileSizeBytes: 2000,
      associations: [],
      extractedText: '# Segredo\n\nConteúdo que não pode vazar após exclusão.',
    });
    await root.ragApp.trashMaterial('mat-trashed-33', 'batch-33');

    await root.aiApp.startConversation('conv-trash-33', 'Leitura de material na lixeira');
    await root.aiApp.sendMessage({
      conversationId: 'conv-trash-33',
      userMessage: 'Leia o material mat-trashed-33',
      activeSkillId: 'skill-builtin-explicador-rag',
    });

    expect(provider.toolResults).toHaveLength(1);
    expect(provider.toolResults[0].name).toBe('read_pdf');
    expect(provider.toolResults[0].response.status).toBe('trashed');
    expect(provider.toolResults[0].response.chunks).toEqual([]);
  });

  it('logs sanitized warning (RN-07) and continues sendAiMessage when searchHybridRag fails', async () => {
    const root = createTestingCompositionRoot({ deviceId: 'dev-store-warn-33' });
    vi.spyOn(root.ragApp, 'searchHybridRag').mockRejectedValueOnce(
      new Error('RAG index offline AIzaSecret123 Bearer super-secret-token'),
    );
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      const store = createSupportingFlowsStore(root);
      await store.getState().startAiConversation('Teste RAG Offline');
      await store.getState().sendAiMessage('Me explique controle difuso');

      expect(warnSpy).toHaveBeenCalledTimes(1);
      const serialized = JSON.stringify(warnSpy.mock.calls[0]);
      expect(serialized).toContain('RAG');
      expect(serialized).not.toContain('AIzaSecret123');
      expect(serialized).not.toContain('super-secret-token');
      expect(store.getState().aiError).toBeNull();
      expect(store.getState().chatMessages.length).toBeGreaterThanOrEqual(2);
    } finally {
      warnSpy.mockRestore();
    }
  });
});
