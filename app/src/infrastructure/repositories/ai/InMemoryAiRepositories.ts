import { SnapshotableRepository } from '../../db/InMemoryUnitOfWork';
import {
  IAiProviderPort,
  IConversationRepository,
  ISkillRepository,
} from '../../../domain/ai/IAiRepositories';
import { Conversation, Skill } from '../../../domain/ai/AiDomainModels';

export class InMemorySkillRepository implements ISkillRepository, SnapshotableRepository {
  private items = new Map<string, Skill>();

  private clone(skill: Skill): Skill {
    return skill.clone();
  }

  createSnapshot(): unknown {
    const copy = new Map<string, Skill>();
    for (const [id, s] of this.items.entries()) {
      copy.set(id, this.clone(s));
    }
    return copy;
  }

  restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, Skill>;
    const restored = new Map<string, Skill>();
    for (const [id, s] of data.entries()) {
      restored.set(id, this.clone(s));
    }
    this.items = restored;
  }

  async save(skill: Skill): Promise<void> {
    this.items.set(skill.id, this.clone(skill));
  }

  async findById(id: string): Promise<Skill | null> {
    const s = this.items.get(id);
    return s ? this.clone(s) : null;
  }

  async findBySlug(slug: string): Promise<Skill | null> {
    for (const s of this.items.values()) {
      if (s.slug === slug && s.lifecycle.isActive()) {
        return this.clone(s);
      }
    }
    return null;
  }

  async listAll(): Promise<Skill[]> {
    return [...this.items.values()]
      .filter((s) => s.lifecycle.isActive())
      .map((s) => this.clone(s));
  }

  async delete(id: string): Promise<void> {
    this.items.delete(id);
  }
}

export class InMemoryConversationRepository
  implements IConversationRepository, SnapshotableRepository
{
  private items = new Map<string, Conversation>();

  private clone(conv: Conversation): Conversation {
    return conv.clone();
  }

  createSnapshot(): unknown {
    const copy = new Map<string, Conversation>();
    for (const [id, c] of this.items.entries()) {
      copy.set(id, this.clone(c));
    }
    return copy;
  }

  restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, Conversation>;
    const restored = new Map<string, Conversation>();
    for (const [id, c] of data.entries()) {
      restored.set(id, this.clone(c));
    }
    this.items = restored;
  }

  async save(conversation: Conversation): Promise<void> {
    this.items.set(conversation.id, this.clone(conversation));
  }

  async findById(id: string): Promise<Conversation | null> {
    const c = this.items.get(id);
    return c ? this.clone(c) : null;
  }

  async listAll(): Promise<Conversation[]> {
    return [...this.items.values()]
      .filter((c) => c.lifecycle.isActive())
      .sort((a, b) => b.syncMetadata.updatedAt.localeCompare(a.syncMetadata.updatedAt))
      .map((c) => this.clone(c));
  }

  async delete(id: string): Promise<void> {
    this.items.delete(id);
  }
}

export class FakeAiProvider implements IAiProviderPort {
  private cannedResponses: Map<string, string> = new Map();
  public defaultResponse = 'Resposta simulada do assistente pedagógico de IA.';

  public setCannedResponse(promptSubstring: string, response: string): void {
    this.cannedResponses.set(promptSubstring, response);
  }

  async generateResponse(
    prompt: string,
    _options?: { systemInstruction?: string; tools?: ReadonlyArray<string> },
  ): Promise<string> {
    for (const [key, val] of this.cannedResponses.entries()) {
      if (prompt.includes(key)) {
        return val;
      }
    }
    return this.defaultResponse;
  }
}
