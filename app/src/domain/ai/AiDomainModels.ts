import { AggregateRoot } from '../shared/AggregateRoot';
import { DomainEvent } from '../shared/DomainEvent';
import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';
import { truncateConversationTitle } from './ConversationTitleGenerator';

export type SpecialistAgentRole =
  | 'question_generator'
  | 'open_answer_grader'
  | 'tutor'
  | 'performance_analyst'
  | 'rag_researcher';

export class ToolExecutionGuard {
  public static readonly ALLOWED_TOOLS = [
    'list_materials',
    'read_pdf',
    'search_documents',
    'get_question',
    'search_questions',
    'get_performance',
    'create_draft_question',
    'create_draft_simulation',
  ] as const;

  public static assertAllowedTools(tools: ReadonlyArray<string>): void {
    for (const tool of tools) {
      if (!(ToolExecutionGuard.ALLOWED_TOOLS as readonly string[]).includes(tool)) {
        throw new InvariantViolationException(
          'AI-06',
          `Unauthorized tool '${tool}'. Tools must be restricted to the closed catalog: ${ToolExecutionGuard.ALLOWED_TOOLS.join(', ')}`,
        );
      }
    }
  }
}

export interface SafePromptContext {
  readonly spoilerProtectionActive: boolean;
  readonly includedExplanation: string | null;
  readonly systemInstruction: string;
  readonly promptStatement: string;
}

export class AntiSpoilerPolicy {
  public static buildSafePromptContext(input: {
    hasActiveAttempt: boolean;
    activeAttemptQuestionIds: ReadonlyArray<string>;
    requestedQuestionId?: string | null;
    statement: string;
    officialAnswerExplanation?: string | null;
    displayedOptions?: ReadonlyArray<{ readonly label: string; readonly text: string }>;
  }): SafePromptContext {
    const isQuestionInActiveAttempt =
      input.hasActiveAttempt &&
      Boolean(input.requestedQuestionId) &&
      input.activeAttemptQuestionIds.includes(input.requestedQuestionId!);

    const formattedOptions =
      input.displayedOptions && input.displayedOptions.length > 0
        ? `\nAlternativas exibidas:\n${input.displayedOptions
            .map((opt) => `${opt.label}) ${opt.text}`)
            .join('\n')}`
        : '';
    const promptStatement = `${input.statement}${formattedOptions}`;

    if (isQuestionInActiveAttempt) {
      return {
        spoilerProtectionActive: true,
        includedExplanation: null,
        systemInstruction:
          'PROIBIDO revelar o gabarito ou alternativa correta. O aluno está respondendo a esta questão em uma tentativa ativa de simulado. Forneça apenas esclarecimentos conceituais e guie o raciocínio sem resolver a questão.',
        promptStatement,
      };
    }

    return {
      spoilerProtectionActive: false,
      includedExplanation: input.officialAnswerExplanation ?? null,
      systemInstruction:
        'Você é um assistente pedagógico. Esclareça dúvidas conceituais, explique o gabarito detalhadamente e cite a doutrina/jurisprudência aplicável.',
      promptStatement,
    };
  }
}

export type StagedOperationKind =
  | 'create_draft_question'
  | 'create_draft_simulation'
  | 'reorganize_knowledge_tree'
  | 'study_plan_recommendation';

export type StagedOperationStatus = 'pending_review' | 'approved' | 'rejected';

export interface StagedOperation {
  readonly operationId: string;
  readonly kind: StagedOperationKind;
  readonly summary: string;
  readonly payloadJson: string;
  readonly status: StagedOperationStatus;
  readonly createdAt: string;
  readonly resolvedAt?: string | null;
  readonly messageId?: string | null;
}

export interface SkillManifest {
  readonly version: string;
  readonly targetAgent: SpecialistAgentRole;
  readonly systemPromptTemplate: string;
  readonly allowedTools: ReadonlyArray<string>;
}

export class Skill extends AggregateRoot<string> {
  private constructor(
    id: string,
    public readonly slug: string,
    private _name: string,
    private _description: string,
    private _manifest: SkillManifest,
    public readonly isBuiltin: boolean,
    private _syncMetadata: SyncMetadata,
    private _lifecycle: LifecycleState,
    private _enabled: boolean,
  ) {
    super(id);
  }

  public static create(input: {
    id: string;
    slug: string;
    name: string;
    description: string;
    manifest: SkillManifest;
    isBuiltin: boolean;
    syncMetadata: SyncMetadata;
    enabled?: boolean;
  }): Skill {
    const trimmedSlug = input.slug.trim();
    if (!trimmedSlug) {
      throw new InvariantViolationException('AI-07', 'Skill slug cannot be empty');
    }
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new InvariantViolationException('AI-07', 'Skill name cannot be empty');
    }

    ToolExecutionGuard.assertAllowedTools(input.manifest.allowedTools);

    return new Skill(
      input.id,
      trimmedSlug,
      trimmedName,
      input.description.trim(),
      {
        ...input.manifest,
        allowedTools: [...input.manifest.allowedTools],
      },
      input.isBuiltin,
      input.syncMetadata,
      LifecycleState.active(),
      input.enabled ?? true,
    );
  }

  public static reconstitute(input: {
    id: string;
    slug: string;
    name: string;
    description: string;
    manifest: SkillManifest;
    isBuiltin: boolean;
    syncMetadata: SyncMetadata;
    lifecycle: LifecycleState;
    enabled?: boolean;
  }): Skill {
    return new Skill(
      input.id,
      input.slug,
      input.name,
      input.description,
      {
        ...input.manifest,
        allowedTools: [...input.manifest.allowedTools],
      },
      input.isBuiltin,
      input.syncMetadata,
      input.lifecycle,
      input.enabled ?? true,
    );
  }

  public clone(): Skill {
    return new Skill(
      this.id,
      this.slug,
      this._name,
      this._description,
      {
        ...this._manifest,
        allowedTools: [...this._manifest.allowedTools],
      },
      this.isBuiltin,
      this._syncMetadata,
      this._lifecycle,
      this._enabled,
    );
  }

  public setEnabled(enabled: boolean): void {
    this._enabled = enabled;
  }

  public updateManifest(
    manifest: SkillManifest,
    nextRevision: string,
    contentHash: string,
    nowIso: string = new Date().toISOString(),
  ): void {
    ToolExecutionGuard.assertAllowedTools(manifest.allowedTools);
    this._manifest = {
      ...manifest,
      allowedTools: [...manifest.allowedTools],
    };
    this._syncMetadata = this._syncMetadata.advance(nextRevision, contentHash, nowIso);
  }

  get enabled(): boolean {
    return this._enabled;
  }
  get name(): string {
    return this._name;
  }
  get description(): string {
    return this._description;
  }
  get manifest(): SkillManifest {
    return this._manifest;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
}

export interface ComposedSkillContext {
  readonly activeSkills: ReadonlyArray<{ id: string; slug: string; name: string }>;
  readonly composedSystemInstruction: string;
  readonly effectiveAllowedTools: ReadonlyArray<string>;
}

export class SkillCompositionPolicy {
  public static compose(input: {
    baseSystemInstruction: string;
    skills: ReadonlyArray<Skill>;
    requestedSkillIds?: ReadonlyArray<string>;
    spoilerProtectionActive: boolean;
    spoilerRestrictedTools: ReadonlySet<string>;
    antiSpoilerInstruction?: string;
  }): ComposedSkillContext {
    let selectedSkills: Skill[];

    if (input.requestedSkillIds && input.requestedSkillIds.length > 0) {
      const byIdOrSlug = new Map<string, Skill>();
      for (const s of input.skills) {
        byIdOrSlug.set(s.id, s);
        byIdOrSlug.set(s.slug, s);
      }
      selectedSkills = [];
      const seen = new Set<string>();
      for (const reqId of input.requestedSkillIds) {
        const skill = byIdOrSlug.get(reqId);
        if (!skill || !skill.enabled) {
          throw new InvariantViolationException(
            'AI-07',
            `Requested skill '${reqId}' is not found or is disabled.`,
          );
        }
        if (!seen.has(skill.id)) {
          seen.add(skill.id);
          selectedSkills.push(skill);
        }
      }
    } else {
      selectedSkills = input.skills.filter((s) => s.enabled);
    }

    const toolUnion: string[] = [];
    const seenTools = new Set<string>();
    for (const skill of selectedSkills) {
      ToolExecutionGuard.assertAllowedTools(skill.manifest.allowedTools);
      for (const tool of skill.manifest.allowedTools) {
        if (input.spoilerProtectionActive && input.spoilerRestrictedTools.has(tool)) {
          continue;
        }
        if (!seenTools.has(tool)) {
          seenTools.add(tool);
          toolUnion.push(tool);
        }
      }
    }

    const sections: string[] = [];
    if (input.spoilerProtectionActive && input.antiSpoilerInstruction?.trim()) {
      sections.push(input.antiSpoilerInstruction.trim());
    }
    if (input.baseSystemInstruction.trim()) {
      sections.push(input.baseSystemInstruction.trim());
    }
    if (selectedSkills.length > 0) {
      const skillBlocks = selectedSkills.map(
        (s) =>
          `### Skill Ativa: ${s.name} (${s.slug})\n${s.manifest.systemPromptTemplate.trim()}`,
      );
      sections.push(skillBlocks.join('\n\n'));
    }

    return {
      activeSkills: selectedSkills.map((s) => ({
        id: s.id,
        slug: s.slug,
        name: s.name,
      })),
      composedSystemInstruction: sections.join('\n\n'),
      effectiveAllowedTools: toolUnion,
    };
  }

  public static assertSimulationPayloadAllowed(
    args: Record<string, unknown>,
    effectiveAllowedTools: ReadonlySet<string>,
  ): void {
    const newQuestions = args.newQuestions;
    if (Array.isArray(newQuestions) && newQuestions.length > 0) {
      if (!effectiveAllowedTools.has('create_draft_question')) {
        throw new InvariantViolationException(
          'AI-06',
          "Cannot include 'newQuestions' in 'create_draft_simulation' because 'create_draft_question' is not enabled in the active skills.",
        );
      }
    }
  }
}

export interface ChatMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant' | 'system';
  readonly content: string;
  readonly timestamp: string;
  readonly toolsUsed?: ReadonlyArray<string>;
}

export type ConversationTitleSource = 'default' | 'auto' | 'user';

export const DEFAULT_CONVERSATION_TITLES: ReadonlySet<string> = new Set([
  'Assistência Pedagógica',
  'Contextual Tutor Session',
  'Nova conversa',
]);

export class ConversationRenamedEvent implements DomainEvent {
  public readonly eventId: string;
  public readonly eventName = 'ConversationRenamed';
  public readonly aggregateId: string;
  public readonly occurredAt: string;
  public readonly payload: Readonly<{
    previousTitle: string;
    newTitle: string;
    titleSource: ConversationTitleSource;
  }>;

  constructor(input: {
    conversationId: string;
    previousTitle: string;
    newTitle: string;
    titleSource: ConversationTitleSource;
    occurredAt?: string;
    eventId?: string;
  }) {
    this.aggregateId = input.conversationId;
    this.occurredAt = input.occurredAt ?? new Date().toISOString();
    this.eventId = input.eventId ?? `evt-conv-rename-${input.conversationId}-${this.occurredAt}`;
    this.payload = {
      previousTitle: input.previousTitle,
      newTitle: input.newTitle,
      titleSource: input.titleSource,
    };
  }
}

export class Conversation extends AggregateRoot<string> {
  private constructor(
    id: string,
    private _title: string,
    private _messages: ChatMessage[],
    private _stagedOperations: StagedOperation[],
    private _syncMetadata: SyncMetadata,
    private _lifecycle: LifecycleState,
    private _titleSource: ConversationTitleSource,
  ) {
    super(id);
  }

  public static create(
    id: string,
    title: string,
    syncMetadata: SyncMetadata,
    titleSource?: ConversationTitleSource,
  ): Conversation {
    const trimmed = title.trim();
    if (!trimmed) {
      throw new InvariantViolationException('AI-01', 'Conversation title cannot be empty');
    }
    const resolvedSource: ConversationTitleSource =
      titleSource ?? (DEFAULT_CONVERSATION_TITLES.has(trimmed) ? 'default' : 'user');
    return new Conversation(
      id,
      trimmed,
      [],
      [],
      syncMetadata,
      LifecycleState.active(),
      resolvedSource,
    );
  }

  public static reconstitute(input: {
    id: string;
    title: string;
    messages: ReadonlyArray<ChatMessage>;
    stagedOperations: ReadonlyArray<StagedOperation>;
    syncMetadata: SyncMetadata;
    lifecycle: LifecycleState;
    titleSource?: ConversationTitleSource;
  }): Conversation {
    const resolvedSource: ConversationTitleSource =
      input.titleSource ??
      (DEFAULT_CONVERSATION_TITLES.has(input.title.trim()) ? 'default' : 'user');
    return new Conversation(
      input.id,
      input.title,
      input.messages.map((m) => ({ ...m, toolsUsed: m.toolsUsed ? [...m.toolsUsed] : undefined })),
      input.stagedOperations.map((s) => ({ ...s })),
      input.syncMetadata,
      input.lifecycle,
      resolvedSource,
    );
  }

  public clone(): Conversation {
    return new Conversation(
      this.id,
      this._title,
      this._messages.map((m) => ({ ...m, toolsUsed: m.toolsUsed ? [...m.toolsUsed] : undefined })),
      this._stagedOperations.map((s) => ({ ...s })),
      this._syncMetadata,
      this._lifecycle,
      this._titleSource,
    );
  }

  public rename(
    newTitle: string,
    source: 'auto' | 'user',
    nextSyncMetadata?: SyncMetadata,
  ): boolean {
    const trimmed = newTitle.trim();
    if (!trimmed) {
      throw new InvariantViolationException('AI-01', 'Conversation title cannot be empty');
    }
    if (this._titleSource === 'user' && source === 'auto') {
      return false;
    }

    const normalized = truncateConversationTitle(trimmed, 60);
    const previousTitle = this._title;
    this._title = normalized;
    this._titleSource = source;
    if (nextSyncMetadata) {
      this._syncMetadata = nextSyncMetadata;
    }

    this.addDomainEvent(
      new ConversationRenamedEvent({
        conversationId: this.id,
        previousTitle,
        newTitle: normalized,
        titleSource: source,
        occurredAt: nextSyncMetadata?.updatedAt,
      }),
    );

    return true;
  }

  public touchSyncMetadata(nextSyncMetadata: SyncMetadata): void {
    this._syncMetadata = nextSyncMetadata;
  }

  public addMessage(message: ChatMessage): void {
    this._messages.push(message);
  }

  public stageOperation(input: {
    operationId: string;
    kind: StagedOperationKind;
    summary: string;
    payloadJson: string;
    createdAt?: string;
    messageId?: string | null;
  }): void {
    const op: StagedOperation = {
      operationId: input.operationId,
      kind: input.kind,
      summary: input.summary,
      payloadJson: input.payloadJson,
      status: 'pending_review',
      createdAt: input.createdAt || new Date().toISOString(),
      resolvedAt: null,
      ...(input.messageId ? { messageId: input.messageId } : {}),
    };
    this._stagedOperations.push(op);
  }

  public resolveStagedOperation(
    operationId: string,
    decision: 'approved' | 'rejected',
    resolvedAt?: string,
  ): void {
    const idx = this._stagedOperations.findIndex((op) => op.operationId === operationId);
    if (idx === -1) {
      throw new InvariantViolationException(
        'AI-05',
        `StagedOperation ${operationId} not found in conversation`,
      );
    }
    const current = this._stagedOperations[idx];
    this._stagedOperations[idx] = {
      ...current,
      status: decision,
      resolvedAt: resolvedAt || new Date().toISOString(),
    };
  }

  public updateStagedOperationPayload(operationId: string, nextPayloadJson: string): void {
    const idx = this._stagedOperations.findIndex((op) => op.operationId === operationId);
    if (idx === -1) {
      throw new InvariantViolationException(
        'AI-05',
        `StagedOperation ${operationId} not found in conversation`,
      );
    }
    const current = this._stagedOperations[idx];
    if (current.status !== 'pending_review') {
      throw new InvariantViolationException(
        'AI-05',
        `Cannot edit StagedOperation ${operationId} because status is ${current.status}`,
      );
    }
    this._stagedOperations[idx] = {
      ...current,
      payloadJson: nextPayloadJson,
    };
  }

  get title(): string {
    return this._title;
  }
  get titleSource(): ConversationTitleSource {
    return this._titleSource;
  }
  get messages(): ReadonlyArray<ChatMessage> {
    return this._messages;
  }
  get stagedOperations(): ReadonlyArray<StagedOperation> {
    return this._stagedOperations;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
}
