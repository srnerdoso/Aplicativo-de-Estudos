import { describe, expect, it, vi } from 'vitest';
import { Conversation, Skill } from '../../../../domain/ai/AiDomainModels';
import { SyncMetadata } from '../../../../domain/shared/SyncMetadata';
import type { ISqliteConnection } from '../../ISqliteConnection';
import { SqliteConversationRepository, SqliteSkillRepository } from '../SqliteAiRepositories';
import { InMemoryConversationRepository } from '../InMemoryAiRepositories';
import { createTestingCompositionRoot } from '../../../composition/CompositionRoot';
import { createSupportingFlowsStore } from '../../../../presentation/stores/createSupportingFlowsStore';

class FakeSqliteConnection implements ISqliteConnection {
  public readonly conversations = new Map<string, Record<string, unknown>>();
  public readonly skills = new Map<string, Record<string, unknown>>();

  async execute(sql: string, params: unknown[] = []): Promise<number> {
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
      this.conversations.set(String(id), {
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

    if (sql.includes('DELETE FROM ai_conversations')) {
      this.conversations.delete(String(params[0]));
      return 1;
    }

    if (sql.includes('INSERT INTO skills')) {
      const [
        id,
        slug,
        name,
        description,
        manifest_json,
        enabled,
        is_builtin,
        lifecycle_status,
        deleted_at,
        trash_batch_id,
        sync_revision,
        sync_base_revision,
        sync_content_hash,
        created_at,
        updated_at,
      ] = params;
      this.skills.set(String(id), {
        id,
        slug,
        name,
        description,
        manifest_json,
        enabled,
        is_builtin,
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

    if (sql.includes('DELETE FROM skills')) {
      this.skills.delete(String(params[0]));
      return 1;
    }
    return 0;
  }

  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    if (sql.includes('FROM ai_conversations WHERE id = ?')) {
      const row = this.conversations.get(String(params[0]));
      return row ? ([row] as T[]) : [];
    }
    if (sql.includes('FROM ai_conversations')) {
      return Array.from(this.conversations.values()) as T[];
    }
    if (sql.includes('FROM skills WHERE id = ?')) {
      const row = this.skills.get(String(params[0]));
      return row ? ([row] as T[]) : [];
    }
    if (sql.includes('FROM skills WHERE slug = ?')) {
      const row = Array.from(this.skills.values()).find((r) => r.slug === String(params[0]));
      return row ? ([row] as T[]) : [];
    }
    if (sql.includes('FROM skills')) {
      return Array.from(this.skills.values()) as T[];
    }
    return [];
  }
}

describe('SqliteAiRepositories', () => {
  it('persists and reconstitutes Conversation with messages and stagedOperations', async () => {
    const conn = new FakeSqliteConnection();
    const repo = new SqliteConversationRepository(conn);

    const meta = SyncMetadata.createInitial('hlc-1', 'hash-conv-1', '2026-11-21T10:00:00.000Z');
    const conv = Conversation.create('conv-1', 'Revisão Constitucional', meta);
    conv.addMessage({
      id: 'm1',
      role: 'user',
      content: 'O que é controle difuso?',
      timestamp: '2026-11-21T10:01:00.000Z',
    });
    conv.addMessage({
      id: 'm2',
      role: 'assistant',
      content: 'É o controle exercido por qualquer juiz ou tribunal.',
      timestamp: '2026-11-21T10:01:05.000Z',
    });
    conv.stageOperation({
      operationId: 'op-1',
      kind: 'create_draft_question',
      summary: 'Questão sobre controle difuso',
      payloadJson: '{"statement":"..."}',
      createdAt: '2026-11-21T10:02:00.000Z',
    });

    await repo.save(conv);

    const loaded = await repo.findById('conv-1');
    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe('conv-1');
    expect(loaded!.title).toBe('Revisão Constitucional');
    expect(loaded!.messages).toHaveLength(2);
    expect(loaded!.messages[1].content).toContain('qualquer juiz');
    expect(loaded!.stagedOperations).toHaveLength(1);
    expect(loaded!.stagedOperations[0].operationId).toBe('op-1');
    expect(loaded!.stagedOperations[0].status).toBe('pending_review');

    const all = await repo.listAll();
    expect(all).toHaveLength(1);

    await repo.delete('conv-1');
    expect(await repo.findById('conv-1')).toBeNull();
  });

  it('persists and reconstitutes Skill by id and slug', async () => {
    const conn = new FakeSqliteConnection();
    const repo = new SqliteSkillRepository(conn);

    const meta = SyncMetadata.createInitial('hlc-2', 'hash-skill-1', '2026-11-21T10:00:00.000Z');
    const skill = Skill.create({
      id: 'skill-1',
      slug: 'socratic-tutor',
      name: 'Tutor Socrático',
      description: 'Guia o aluno com perguntas',
      manifest: {
        version: '1.0.0',
        targetAgent: 'tutor',
        systemPromptTemplate: 'Responda com perguntas guiadas.',
        allowedTools: ['search_documents'],
      },
      isBuiltin: true,
      syncMetadata: meta,
    });

    await repo.save(skill);

    const bySlug = await repo.findBySlug('socratic-tutor');
    expect(bySlug).not.toBeNull();
    expect(bySlug!.id).toBe('skill-1');
    expect(bySlug!.isBuiltin).toBe(true);
    expect(bySlug!.manifest.allowedTools).toEqual(['search_documents']);

    await repo.delete('skill-1');
    expect(await repo.findById('skill-1')).toBeNull();
  });

  it('persists titleSource in context_bundle_json and reconstitutes legacy default rows', async () => {
    const conn = new FakeSqliteConnection();
    const repo = new SqliteConversationRepository(conn);
    const meta1 = SyncMetadata.createInitial('rev-1', 'hash-1', '2026-11-22T10:00:00.000Z');
    const meta2 = SyncMetadata.createInitial('rev-2', 'hash-2', '2026-11-22T11:00:00.000Z');

    const autoConv = Conversation.create('c-auto', 'Controle difuso', meta1, 'auto');
    const userConv = Conversation.create('c-user', 'Meu Estudo', meta2, 'user');

    await repo.save(autoConv);
    await repo.save(userConv);

    expect(conn.conversations.get('c-auto')?.context_bundle_json).toBe(
      JSON.stringify({ titleSource: 'auto' }),
    );
    expect(conn.conversations.get('c-user')?.context_bundle_json).toBe(
      JSON.stringify({ titleSource: 'user' }),
    );

    const loadedAuto = await repo.findById('c-auto');
    const loadedUser = await repo.findById('c-user');
    expect(loadedAuto?.titleSource).toBe('auto');
    expect(loadedUser?.titleSource).toBe('user');

    // Legacy row with '{}' context_bundle_json and generic title
    conn.conversations.set('c-legacy', {
      id: 'c-legacy',
      title: 'Assistência Pedagógica',
      context_bundle_json: '{}',
      messages_json: '[]',
      staged_operations_json: '[]',
      lifecycle_status: 'active',
      deleted_at: null,
      trash_batch_id: null,
      sync_revision: 'rev-0',
      sync_base_revision: null,
      sync_content_hash: 'hash-0',
      created_at: '2026-11-20T09:00:00.000Z',
      updated_at: '2026-11-20T09:00:00.000Z',
    });

    const loadedLegacy = await repo.findById('c-legacy');
    expect(loadedLegacy?.titleSource).toBe('default');
  });

  it('InMemoryConversationRepository.listAll() returns active conversations ordered by updatedAt DESC', async () => {
    const repo = new InMemoryConversationRepository();
    const older = Conversation.create(
      'c-old',
      'Antiga',
      SyncMetadata.createInitial('rev-1', 'h1', '2026-11-20T10:00:00.000Z'),
    );
    const newer = Conversation.create(
      'c-new',
      'Recente',
      SyncMetadata.createInitial('rev-2', 'h2', '2026-11-22T15:00:00.000Z'),
    );
    const middle = Conversation.create(
      'c-mid',
      'Intermediária',
      SyncMetadata.createInitial('rev-3', 'h3', '2026-11-21T12:00:00.000Z'),
    );

    await repo.save(older);
    await repo.save(newer);
    await repo.save(middle);

    const list = await repo.listAll();
    expect(list.map((c) => c.id)).toEqual(['c-new', 'c-mid', 'c-old']);
  });
});

describe('SupportingFlowsStore sendAiMessage with RAG and globalAiModel', () => {
  it('passes globalAiModel and RAG citations to root.aiApp.sendMessage', async () => {
    const generateResponse = vi.fn().mockResolvedValue('Resposta com RAG!');
    const root = createTestingCompositionRoot({
      aiProvider: { generateResponse },
    });

    await root.ragApp.registerAndIndexMaterial({
      id: 'mat-1',
      title: 'Manual de Direito Constitucional',
      format: 'md',
      filePath: 'materials/const.md',
      contentSha256: 'sha256-const',
      fileSizeBytes: 128,
      associations: [],
      extractedText: 'O controle difuso de constitucionalidade permite a qualquer juiz afastar lei inconstitucional.',
    });

    const store = createSupportingFlowsStore(root);
    store.getState().setGlobalAiModel('gemini-2.5-pro');

    await store.getState().sendAiMessage('Explique controle difuso');

    expect(generateResponse).toHaveBeenCalledTimes(1);
    const [prompt, options] = generateResponse.mock.calls[0];
    expect(prompt).toBe('Explique controle difuso');
    expect(options.modelId).toBe('gemini-2.5-pro');
    expect(Array.isArray(options.ragContext)).toBe(true);
    expect(options.ragContext.length).toBeGreaterThan(0);
    expect(store.getState().isAiProcessing).toBe(false);
    expect(store.getState().aiError).toBeNull();
  });

  it('degrades gracefully when RAG search fails and still sends message with empty ragContext', async () => {
    const generateResponse = vi.fn().mockResolvedValue('Resposta sem RAG.');
    const root = createTestingCompositionRoot({
      aiProvider: { generateResponse },
    });
    vi.spyOn(root.ragApp, 'searchHybridRag').mockRejectedValue(new Error('RAG offline'));

    const store = createSupportingFlowsStore(root);
    await store.getState().sendAiMessage('Olá tutor');

    expect(generateResponse).toHaveBeenCalledTimes(1);
    const [, options] = generateResponse.mock.calls[0];
    expect(options.ragContext).toEqual([]);
    expect(store.getState().isAiProcessing).toBe(false);
  });
});
