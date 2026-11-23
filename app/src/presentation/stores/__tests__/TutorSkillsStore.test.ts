import { describe, expect, it, vi } from 'vitest';
import { AiApplicationService } from '../../../application/ai/AiUseCases';
import { Conversation, Skill } from '../../../domain/ai/AiDomainModels';
import {
  IAiProviderPort,
  IConversationRepository,
  ISkillRepository,
} from '../../../domain/ai/IAiRepositories';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../../domain/shared/IUnitOfWork';
import { StudyAppCompositionRoot } from '../../../infrastructure/composition/CompositionRoot';
import { createSupportingFlowsStore } from '../createSupportingFlowsStore';

class InMemorySkillRepository implements ISkillRepository {
  private readonly store = new Map<string, Skill>();

  public async save(skill: Skill): Promise<void> {
    this.store.set(skill.id, skill.clone());
  }

  public async findById(id: string): Promise<Skill | null> {
    return this.store.get(id)?.clone() ?? null;
  }

  public async findBySlug(slug: string): Promise<Skill | null> {
    const normalized = slug.trim().toLowerCase();
    for (const skill of this.store.values()) {
      if (skill.slug.trim().toLowerCase() === normalized) {
        return skill.clone();
      }
    }
    return null;
  }

  public async listAll(): Promise<Skill[]> {
    return Array.from(this.store.values())
      .filter((s) => s.lifecycle.isActive())
      .map((s) => s.clone())
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  public async delete(id: string): Promise<void> {
    this.store.delete(id);
  }
}

function createTestStore() {
  const skillRepo = new InMemorySkillRepository();
  const convRepo: IConversationRepository = {
    save: vi.fn(async (_c: Conversation) => {}),
    findById: vi.fn(async () => null),
    listAll: vi.fn(async () => []),
    delete: vi.fn(async () => {}),
  };
  const aiProvider: IAiProviderPort = {
    generateResponse: vi.fn(async () => 'ok'),
  };
  const uow: IUnitOfWork = {
    begin: async () => 'tx-test',
    commit: async () => {},
    rollback: async () => {},
    getActiveTransactionId: () => 'tx-test',
    collectEventsFrom: () => {},
    addDomainEvents: () => {},
    execute: async <TResult>(work: (txId: string, unit: IUnitOfWork) => Promise<TResult>) =>
      work('tx-test', uow),
  };
  const clock = new HybridLogicalClock('device-test');
  const aiApp = new AiApplicationService(uow, skillRepo, convRepo, aiProvider, clock);

  const root = {
    aiApp,
    repositories: {
      skill: skillRepo,
      conversation: convRepo,
    },
  } as unknown as StudyAppCompositionRoot;

  return { store: createSupportingFlowsStore(root), skillRepo, aiApp };
}

describe('Tutor Skills Store & AiApplicationService (#17)', () => {
  it('seeds 5 built-in skills on first loadSkills() and is idempotent without resetting toggles', async () => {
    const { store } = createTestStore();

    await store.getState().loadSkills();
    expect(store.getState().skills).toHaveLength(5);
    expect(store.getState().skills.every((s) => s.isBuiltin && s.enabled)).toBe(true);

    const firstId = store.getState().skills[0].id;
    await store.getState().toggleSkillEnabled(firstId, false);
    expect(store.getState().skills.find((s) => s.id === firstId)?.enabled).toBe(false);

    // Second loadSkills() must NOT duplicate or reset enabled=false
    await store.getState().loadSkills();
    expect(store.getState().skills).toHaveLength(5);
    expect(store.getState().skills.find((s) => s.id === firstId)?.enabled).toBe(false);
  });

  it('persists toggleSkillEnabled(id, false) and updates store state', async () => {
    const { store, skillRepo } = createTestStore();
    await store.getState().loadSkills();

    const target = store.getState().skills[0];
    await store.getState().toggleSkillEnabled(target.id, false);

    expect(store.getState().skills.find((s) => s.id === target.id)?.enabled).toBe(false);
    const persisted = await skillRepo.findById(target.id);
    expect(persisted?.enabled).toBe(false);
  });

  it('registers a custom skill (isBuiltin: false) and appends it to skills', async () => {
    const { store } = createTestStore();
    await store.getState().loadSkills();

    await store.getState().registerSkill({
      name: 'Revisão de Jurisprudência',
      slug: 'revisao-jurisprudencia',
      description: 'Resume precedentes relevantes sem revelar gabaritos.',
      targetAgent: 'tutor',
      systemPromptTemplate: 'Explique a tese jurídica com clareza.',
      allowedTools: ['search_documents', 'get_question'],
    });

    const skills = store.getState().skills;
    expect(skills).toHaveLength(6);
    const custom = skills.find((s) => s.slug === 'revisao-jurisprudencia');
    expect(custom).toBeDefined();
    expect(custom?.isBuiltin).toBe(false);
    expect(custom?.enabled).toBe(true);
    expect(store.getState().skillsError).toBeNull();
  });

  it('rejects duplicate slug and unauthorized tool cleanly while setting skillsError', async () => {
    const { store } = createTestStore();
    await store.getState().loadSkills();

    // Duplicate slug (case-insensitive / trimmed)
    await expect(
      store.getState().registerSkill({
        name: 'Duplicada',
        slug: '  TUTOR-SOCRATICO  ',
        description: 'Tentativa de duplicar built-in.',
        targetAgent: 'tutor',
        systemPromptTemplate: 'Prompt',
        allowedTools: ['search_documents'],
      }),
    ).rejects.toThrow();
    expect(store.getState().skillsError).toBeTruthy();
    expect(store.getState().skills).toHaveLength(5);

    // Unauthorized tool (AI-06)
    await expect(
      store.getState().registerSkill({
        name: 'Skill Perigosa',
        slug: 'skill-perigosa',
        description: 'Tenta usar ferramenta fora do catálogo.',
        targetAgent: 'tutor',
        systemPromptTemplate: 'Prompt',
        allowedTools: ['exec_shell'],
      }),
    ).rejects.toThrow(/AI-06|not allowed|permitid/i);
    expect(store.getState().skillsError).toBeTruthy();
    expect(store.getState().skills).toHaveLength(5);
  });
});
