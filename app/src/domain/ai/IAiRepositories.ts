import { Conversation, Skill } from './AiDomainModels';

export interface ISkillRepository {
  save(skill: Skill, txId?: string | null): Promise<void>;
  findById(id: string, txId?: string | null): Promise<Skill | null>;
  findBySlug(slug: string, txId?: string | null): Promise<Skill | null>;
  listAll(txId?: string | null): Promise<Skill[]>;
  delete(id: string, txId?: string | null): Promise<void>;
}

export interface IConversationRepository {
  save(conversation: Conversation, txId?: string | null): Promise<void>;
  findById(id: string, txId?: string | null): Promise<Conversation | null>;
  listAll(txId?: string | null): Promise<Conversation[]>;
  delete(id: string, txId?: string | null): Promise<void>;
}

export interface AiProviderGenerateOptions {
  systemInstruction?: string;
  tools?: ReadonlyArray<string>;
  modelId?: string;
  history?: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>;
  ragContext?: ReadonlyArray<{ materialTitle: string; headingPath: string; excerpt: string }>;
}

export interface IAiProviderPort {
  generateResponse(prompt: string, options?: AiProviderGenerateOptions): Promise<string>;
}
