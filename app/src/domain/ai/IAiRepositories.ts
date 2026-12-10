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

export interface AiToolDeclaration {
  readonly name: string;
  readonly description: string;
  readonly parametersSchema: Record<string, unknown>;
}

export interface AiToolCall {
  readonly callId?: string;
  readonly name: string;
  readonly args: Record<string, unknown>;
  readonly opaqueMetadata?: Record<string, unknown>;
}

export interface AiToolResult {
  readonly callId?: string;
  readonly name: string;
  readonly result: Record<string, unknown>;
}

export interface AiToolTurn {
  readonly calls: ReadonlyArray<AiToolCall>;
  readonly results: ReadonlyArray<AiToolResult>;
}

export interface AiProviderResponse {
  readonly text: string;
  readonly toolCalls: ReadonlyArray<AiToolCall>;
}

export type AiProviderKind = 'gemini' | 'ollama';

export interface OllamaInferenceOptions {
  readonly numCtx?: number;
  readonly numPredict?: number;
  readonly numThread?: number;
  readonly numGpu?: number;
}

export interface AiProviderGenerateOptions {
  systemInstruction?: string;
  tools?: ReadonlyArray<string>;
  modelId?: string;
  provider?: AiProviderKind;
  ollamaBaseUrl?: string;
  fallbackToOllamaOnQuota?: boolean;
  ollamaFallbackModel?: string;
  ollamaOptions?: OllamaInferenceOptions;
  history?: ReadonlyArray<{ role: 'user' | 'assistant'; content: string }>;
  ragContext?: ReadonlyArray<{ materialTitle: string; headingPath: string; excerpt: string }>;
  toolDeclarations?: ReadonlyArray<AiToolDeclaration>;
  toolTurns?: ReadonlyArray<AiToolTurn>;
  signal?: AbortSignal;
  requestId?: string;
}

export interface IAiProviderPort {
  generateResponse(prompt: string, options?: AiProviderGenerateOptions): Promise<string>;
  generateWithTools?(prompt: string, options?: AiProviderGenerateOptions): Promise<AiProviderResponse>;
}
