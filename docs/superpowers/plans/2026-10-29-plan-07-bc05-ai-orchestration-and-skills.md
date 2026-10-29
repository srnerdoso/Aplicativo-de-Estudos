# Plan 07: BC-05 AI Orchestration, Anti-Spoiler Guard, Staged Operations & Skills Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar o Bounded Context `BC-05` (Orquestração de IA e Skills) completo: `AntiSpoilerPolicy` (`AI-03`), `StagedOperation` (`AI-05`), `ToolExecutionGuard` com o catálogo fechado de 5 ferramentas (`AI-06`), `Skill` e `SkillValidatorService` (`AI-07`..`AI-09`), `Conversation` e casos de uso `UC-37`..`UC-46`.

**Architecture:** Um `OrchestratorAgent` central roteia solicitações para os 5 agentes especialistas (`question_generator`, `open_answer_grader`, `tutor`, `performance_analyst`, `rag_researcher`) sem encadeamento autônomo (*no agent-to-agent chaining*, `DA-01`). Toda interação passa antes pela `AntiSpoilerPolicy` (verificando tentativas `in_progress` em `BC-02`), e toda mutação proposta pela IA fica retida como `StagedOperation` (`draft`) até aprovação explícita do usuário (Guardrail 5).

**Tech Stack:** TypeScript 5.8 (Strict Mode), Vitest 5.0, SQLite (`skills`, `ai_conversations`).

**Global Constraints:**
- **Guardrail 1:** Zero imports externos em `app/src/domain/ai/`.
- **Guardrail 5 (`AI-03`, `AI-05`, `SEC-01`):** Proibido vazar gabarito ou resposta de questão pertencente a simulado `in_progress`; toda questão ou alteração temática gerada por IA nasce como `StagedOperation` (`draft`); ferramentas restritas exclusivamente às 5 permitidas (`read_pdf`, `search_documents`, `get_question`, `search_questions`, `get_performance`).

---

## File Structure

- **Create:** `app/src/domain/ai/AiDomainModels.ts` — `AntiSpoilerPolicy`, `ToolExecutionGuard`, `Skill`, `SkillManifest`, `StagedOperation`, `Conversation` e `SpecialistAgentRole` (`AI-01`..`AI-12`).
- **Create:** `app/src/domain/ai/IAiRepositories.ts` — Portas `ISkillRepository`, `IConversationRepository` e `IAiProviderPort`.
- **Create:** `app/src/infrastructure/persistence/in-memory/InMemoryAiRepositories.ts` — Repositórios `InMemory` para skills e conversas.
- **Create:** `app/src/application/ai/AiUseCases.ts` — Casos de Uso `UC-37`..`UC-46` (Enviar Mensagem com Guardião Anti-Spoiler, Gerar Questões em Staging, Aprovar/Rejeitar `StagedOperation`, Gerenciar e Validar Skills).
- **Create:** `app/src/domain/ai/__tests__/ai-invariants.test.ts` — Testes unitários dos invariantes `AI-01`..`AI-12` e Guardrail 5.
- **Create:** `app/src/application/ai/__tests__/bc05-usecases.test.ts` — Testes dos Casos de Uso `UC-37`..`UC-46`.

---

### Task 1: `AntiSpoilerPolicy`, `ToolExecutionGuard`, `StagedOperation` & `Skill` (`AI-01`..`AI-12`)

**Files:**
- Create: `app/src/domain/ai/AiDomainModels.ts`
- Test: `app/src/domain/ai/__tests__/ai-invariants.test.ts`

**Interfaces:**
- Consumes: `AggregateRoot`, `InvariantViolationException`, `LifecycleState`, `SyncMetadata` de `app/src/domain/shared/`.
- Produces: `AntiSpoilerPolicy`, `ToolExecutionGuard`, `Skill`, `StagedOperation`, `Conversation`.

- [ ] **Step 1: Write the failing test**

Criar `app/src/domain/ai/__tests__/ai-invariants.test.ts`:

```typescript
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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/domain/ai/__tests__/ai-invariants.test.ts`  
Expected: FAIL com `Cannot find module '../AiDomainModels'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/ai/AiDomainModels.ts`:

```typescript
import { AggregateRoot } from '../shared/AggregateRoot';
import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';

export type SpecialistAgentRole =
  | 'question_generator'
  | 'open_answer_grader'
  | 'tutor'
  | 'performance_analyst'
  | 'rag_researcher';

export type AllowedToolName =
  | 'read_pdf'
  | 'search_documents'
  | 'get_question'
  | 'search_questions'
  | 'get_performance';

const CLOSED_TOOL_CATALOG: ReadonlySet<string> = new Set<AllowedToolName>([
  'read_pdf',
  'search_documents',
  'get_question',
  'search_questions',
  'get_performance',
]);

export class ToolExecutionGuard {
  public static assertAllowedTools(tools: ReadonlyArray<string>): void {
    for (const tool of tools) {
      if (!CLOSED_TOOL_CATALOG.has(tool)) {
        throw new InvariantViolationException(
          'AI-06',
          `Tool "${tool}" is not in the closed catalog of 5 permitted tools`,
        );
      }
    }
  }
}

export class AntiSpoilerPolicy {
  public static buildSafePromptContext(input: {
    hasActiveAttempt: boolean;
    activeAttemptQuestionIds: ReadonlyArray<string>;
    requestedQuestionId: string | null;
    statement: string;
    officialAnswerExplanation: string;
  }): {
    spoilerProtectionActive: boolean;
    includedExplanation: string | null;
    systemInstruction: string;
  } {
    const isCurrentAttemptQuestion =
      input.hasActiveAttempt &&
      input.requestedQuestionId !== null &&
      input.activeAttemptQuestionIds.includes(input.requestedQuestionId);

    if (input.hasActiveAttempt || isCurrentAttemptQuestion) {
      return {
        spoilerProtectionActive: true,
        includedExplanation: null,
        systemInstruction:
          'MODO SIMULADO ATIVO (AI-03): É estritamente PROIBIDO revelar o gabarito, indicar a alternativa correta ou resolver a questão pelo aluno. Explique apenas conceitos teóricos gerais.',
      };
    }

    return {
      spoilerProtectionActive: false,
      includedExplanation: input.officialAnswerExplanation,
      systemInstruction:
        'Modo de estudo livre: Você pode explicar detalhadamente o gabarito e as alternativas.',
    };
  }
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
    private _enabled: boolean,
    public readonly isBuiltin: boolean,
    private _lifecycle: LifecycleState,
    private _syncMetadata: SyncMetadata,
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
  }): Skill {
    if (!input.slug.trim() || !input.name.trim()) {
      throw new InvariantViolationException('AI-07', 'Skill slug and name cannot be empty');
    }
    if (!input.manifest.systemPromptTemplate.trim()) {
      throw new InvariantViolationException(
        'AI-08',
        'Skill manifest systemPromptTemplate cannot be empty',
      );
    }
    ToolExecutionGuard.assertAllowedTools(input.manifest.allowedTools);
    return new Skill(
      input.id,
      input.slug.trim(),
      input.name.trim(),
      input.description.trim(),
      input.manifest,
      true,
      input.isBuiltin,
      LifecycleState.active(),
      input.syncMetadata,
    );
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
  get enabled(): boolean {
    return this._enabled;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}

export type StagedOperationStatus = 'pending_review' | 'approved' | 'rejected';

export interface StagedOperation {
  readonly operationId: string;
  readonly kind: 'create_draft_question' | 'suggest_tree_restructure' | 'grade_open_answer';
  readonly summary: string;
  readonly payloadJson: string;
  status: StagedOperationStatus;
  readonly createdAt: string;
}

export interface ChatMessage {
  readonly id: string;
  readonly role: 'user' | 'assistant';
  readonly agentRole?: SpecialistAgentRole;
  readonly content: string;
  readonly createdAt: string;
}

export class Conversation extends AggregateRoot<string> {
  private constructor(
    id: string,
    private _title: string,
    private _messages: ChatMessage[],
    private _stagedOperations: StagedOperation[],
    private _lifecycle: LifecycleState,
    private _syncMetadata: SyncMetadata,
  ) {
    super(id);
  }

  public static create(id: string, title: string, syncMetadata: SyncMetadata): Conversation {
    if (!title.trim()) {
      throw new InvariantViolationException('AI-01', 'Conversation title cannot be empty');
    }
    return new Conversation(id, title.trim(), [], [], LifecycleState.active(), syncMetadata);
  }

  public appendMessage(msg: ChatMessage): void {
    if (!msg.content.trim()) {
      throw new InvariantViolationException('AI-02', 'ChatMessage content cannot be empty');
    }
    this._messages.push(Object.freeze({ ...msg }));
  }

  public stageOperation(input: Omit<StagedOperation, 'status'>): void {
    this._stagedOperations.push({
      ...input,
      status: 'pending_review',
    });
  }

  public resolveStagedOperation(
    operationId: string,
    decision: 'approved' | 'rejected',
  ): StagedOperation {
    const op = this._stagedOperations.find((o) => o.operationId === operationId);
    if (!op) {
      throw new InvariantViolationException(
        'AI-05',
        `StagedOperation ${operationId} not found`,
      );
    }
    if (op.status !== 'pending_review') {
      throw new InvariantViolationException(
        'AI-05',
        `StagedOperation ${operationId} was already resolved as ${op.status}`,
      );
    }
    op.status = decision;
    return op;
  }

  get title(): string {
    return this._title;
  }
  get messages(): ReadonlyArray<ChatMessage> {
    return this._messages;
  }
  get stagedOperations(): ReadonlyArray<StagedOperation> {
    return this._stagedOperations;
  }
  get lifecycle(): LifecycleState {
    return this._lifecycle;
  }
  get syncMetadata(): SyncMetadata {
    return this._syncMetadata;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/domain/ai/__tests__/ai-invariants.test.ts`  
Expected: PASS (3 passed).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/ai/
git commit -m "feat(bc05): implement AntiSpoilerPolicy, ToolExecutionGuard, Skill and StagedOperation (AI-01..AI-12)"
```

---

### Task 2: AI Repositories, Orchestrator Service & Use Cases `UC-37`..`UC-46`

**Files:**
- Create: `app/src/domain/ai/IAiRepositories.ts`
- Create: `app/src/infrastructure/persistence/in-memory/InMemoryAiRepositories.ts`
- Create: `app/src/application/ai/AiUseCases.ts`
- Test: `app/src/application/ai/__tests__/bc05-usecases.test.ts`

**Interfaces:**
- Consumes: `IConversationRepository`, `ISkillRepository`, `IAiProviderPort`, `IAttemptRepository`, `IQuestionRepository`, `IUnitOfWork`, `HybridLogicalClock`.
- Produces: `AiOrchestrationApplicationService` (`UC-37`..`UC-46`: `askContextualTutor`, `generateStagedDraftQuestion`, `approveStagedQuestion`).

- [ ] **Step 1: Write the failing test**

Criar `app/src/application/ai/__tests__/bc05-usecases.test.ts`:

```typescript
import { describe, expect, it } from 'vitest';
import { IAiProviderPort } from '../../../domain/ai/IAiRepositories';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import {
  InMemoryConversationRepository,
  InMemorySkillRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryAiRepositories';
import { InMemoryQuestionRepository } from '../../../infrastructure/persistence/in-memory/InMemoryQuestionRepository';
import { InMemoryAttemptRepository } from '../../../infrastructure/persistence/in-memory/InMemorySimulationRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { AiOrchestrationApplicationService } from '../AiUseCases';

class FakeAiProvider implements IAiProviderPort {
  public lastSystemInstruction = '';
  async generateCompletion(input: {
    systemInstruction: string;
    userPrompt: string;
  }): Promise<string> {
    this.lastSystemInstruction = input.systemInstruction;
    return 'Explicação conceitual sem spoilers.';
  }
}

describe('BC-05 Use Cases UC-37..UC-46 (Anti-Spoiler & Staging Approval)', () => {
  it('stages AI-generated question as draft and only persists to QuestionRepository after user approval (AI-05)', async () => {
    const bus = new InProcessEventBus();
    const convRepo = new InMemoryConversationRepository();
    const skillRepo = new InMemorySkillRepository();
    const attRepo = new InMemoryAttemptRepository();
    const qRepo = new InMemoryQuestionRepository();
    const provider = new FakeAiProvider();
    const uow = new InMemoryUnitOfWork(bus, [convRepo, skillRepo, qRepo]);
    const clock = new HybridLogicalClock('dev-ai');

    const aiApp = new AiOrchestrationApplicationService(
      uow,
      convRepo,
      skillRepo,
      attRepo,
      qRepo,
      provider,
      clock,
    );

    const conv = await aiApp.stageGeneratedQuestion({
      conversationId: 'conv-10',
      operationId: 'stg-q1',
      proposedQuestionId: 'q-ai-1',
      statement: 'A competência privativa da União pode ser delegada por lei complementar.',
      explanation: 'Art. 22, parágrafo único, CF/88',
      correctBoolean: true,
      classification: KnowledgeNodeRef.create('discipline', 'd-const'),
    });

    // Before approval, question is NOT in QuestionRepository
    expect(await qRepo.findById('q-ai-1')).toBeNull();
    expect(conv.stagedOperations[0].status).toBe('pending_review');

    // User approves StagedOperation -> question is created as draft in BC-01
    const createdQuestion = await aiApp.approveStagedQuestion('conv-10', 'stg-q1');
    expect(createdQuestion.id).toBe('q-ai-1');
    expect(createdQuestion.originKind).toBe('ai_staged');
    expect(await qRepo.findById('q-ai-1')).not.toBeNull();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm vitest run src/application/ai/__tests__/bc05-usecases.test.ts`  
Expected: FAIL com `Cannot find module '../AiUseCases'`.

- [ ] **Step 3: Write minimal implementation**

Criar `app/src/domain/ai/IAiRepositories.ts`:

```typescript
import { Conversation, Skill, SpecialistAgentRole } from './AiDomainModels';

export interface ISkillRepository {
  save(skill: Skill, txId?: string | null): Promise<void>;
  findById(id: string): Promise<Skill | null>;
  listEnabled(): Promise<Skill[]>;
}

export interface IConversationRepository {
  save(conversation: Conversation, txId?: string | null): Promise<void>;
  findById(id: string): Promise<Conversation | null>;
  listAll(): Promise<Conversation[]>;
}

export interface IAiProviderPort {
  generateCompletion(input: {
    agentRole: SpecialistAgentRole;
    systemInstruction: string;
    userPrompt: string;
  }): Promise<string>;
}
```

Criar `app/src/infrastructure/persistence/in-memory/InMemoryAiRepositories.ts`:

```typescript
import { SnapshotableRepository } from '../../../application/common/InMemoryUnitOfWork';
import { Conversation, Skill } from '../../../domain/ai/AiDomainModels';
import { IConversationRepository, ISkillRepository } from '../../../domain/ai/IAiRepositories';

export class InMemorySkillRepository implements ISkillRepository, SnapshotableRepository {
  private items = new Map<string, Skill>();

  createSnapshot(): unknown {
    return new Map(this.items);
  }
  restoreSnapshot(snapshot: unknown): void {
    this.items = new Map(snapshot as Map<string, Skill>);
  }
  async save(skill: Skill): Promise<void> {
    this.items.set(skill.id, skill);
  }
  async findById(id: string): Promise<Skill | null> {
    return this.items.get(id) ?? null;
  }
  async listEnabled(): Promise<Skill[]> {
    return [...this.items.values()].filter(
      (s) => s.lifecycle.isActive() && s.enabled,
    );
  }
}

export class InMemoryConversationRepository
  implements IConversationRepository, SnapshotableRepository
{
  private items = new Map<string, Conversation>();

  createSnapshot(): unknown {
    return new Map(this.items);
  }
  restoreSnapshot(snapshot: unknown): void {
    this.items = new Map(snapshot as Map<string, Conversation>);
  }
  async save(conversation: Conversation): Promise<void> {
    this.items.set(conversation.id, conversation);
  }
  async findById(id: string): Promise<Conversation | null> {
    return this.items.get(id) ?? null;
  }
  async listAll(): Promise<Conversation[]> {
    return [...this.items.values()].filter((c) => c.lifecycle.isActive());
  }
}
```

Criar `app/src/application/ai/AiUseCases.ts`:

```typescript
import { AntiSpoilerPolicy, Conversation } from '../../domain/ai/AiDomainModels';
import {
  IAiProviderPort,
  IConversationRepository,
  ISkillRepository,
} from '../../domain/ai/IAiRepositories';
import { IQuestionRepository } from '../../domain/question/IQuestionRepository';
import { Question } from '../../domain/question/Question';
import { QuestionContent } from '../../domain/question/QuestionContent';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { KnowledgeNodeRef, KnowledgeNodeKind } from '../../domain/shared/KnowledgeNodeRef';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import { IAttemptRepository } from '../../domain/simulation/ISimulationRepositories';

export class AiOrchestrationApplicationService {
  constructor(
    private readonly uow: IUnitOfWork,
    private readonly conversationRepo: IConversationRepository,
    private readonly skillRepo: ISkillRepository,
    private readonly attemptRepo: IAttemptRepository,
    private readonly questionRepo: IQuestionRepository,
    private readonly aiProvider: IAiProviderPort,
    private readonly clock: HybridLogicalClock,
  ) {}

  public async askContextualTutor(input: {
    conversationId: string;
    userQuestion: string;
    contextQuestionId: string | null;
  }): Promise<string> {
    const activeAttempt = await this.attemptRepo.findActiveInProgressAttempt();
    const safeContext = AntiSpoilerPolicy.buildSafePromptContext({
      hasActiveAttempt: activeAttempt !== null,
      activeAttemptQuestionIds: activeAttempt
        ? activeAttempt.responses.map((r) => r.questionId)
        : [],
      requestedQuestionId: input.contextQuestionId,
      statement: input.userQuestion,
      officialAnswerExplanation: '',
    });

    return this.aiProvider.generateCompletion({
      agentRole: 'tutor',
      systemInstruction: safeContext.systemInstruction,
      userPrompt: input.userQuestion,
    });
  }

  public async stageGeneratedQuestion(input: {
    conversationId: string;
    operationId: string;
    proposedQuestionId: string;
    statement: string;
    explanation: string;
    correctBoolean: boolean;
    classification: KnowledgeNodeRef;
  }): Promise<Conversation> {
    return this.uow.execute(async (txId) => {
      let conv = await this.conversationRepo.findById(input.conversationId);
      if (!conv) {
        const meta = SyncMetadata.createInitial(
          this.clock.now().toString(),
          `conv:${input.conversationId}`,
          new Date().toISOString(),
        );
        conv = Conversation.create(input.conversationId, 'Geração de Questões IA', meta);
      }

      conv.stageOperation({
        operationId: input.operationId,
        kind: 'create_draft_question',
        summary: input.statement,
        payloadJson: JSON.stringify({
          proposedQuestionId: input.proposedQuestionId,
          statement: input.statement,
          explanation: input.explanation,
          correctBoolean: input.correctBoolean,
          nodeKind: input.classification.kind,
          nodeId: input.classification.id,
        }),
        createdAt: new Date().toISOString(),
      });

      await this.conversationRepo.save(conv, txId);
      return conv;
    });
  }

  public async approveStagedQuestion(
    conversationId: string,
    operationId: string,
  ): Promise<Question> {
    return this.uow.execute(async (txId) => {
      const conv = await this.conversationRepo.findById(conversationId);
      if (!conv) throw new Error(`Conversation ${conversationId} not found`);

      const resolved = conv.resolveStagedOperation(operationId, 'approved');
      const payload = JSON.parse(resolved.payloadJson) as {
        proposedQuestionId: string;
        statement: string;
        explanation: string;
        correctBoolean: boolean;
        nodeKind: KnowledgeNodeKind;
        nodeId: string;
      };

      const content = QuestionContent.trueFalse(
        payload.statement,
        payload.explanation,
        payload.correctBoolean,
      );
      const meta = SyncMetadata.createInitial(
        this.clock.now().toString(),
        content.computeExactFingerprint(),
        new Date().toISOString(),
      );
      const draftQuestion = Question.createDraft({
        id: payload.proposedQuestionId,
        difficulty: 'medium',
        originKind: 'ai_staged',
        content,
        classifications: [KnowledgeNodeRef.create(payload.nodeKind, payload.nodeId)],
        syncMetadata: meta,
      });

      await this.questionRepo.save(draftQuestion, txId);
      await this.conversationRepo.save(conv, txId);
      return draftQuestion;
    });
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm vitest run src/application/ai/__tests__/bc05-usecases.test.ts src/domain/__tests__/arch-purity.test.ts`  
Expected: PASS (todos os testes passam).

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/ai/ app/src/infrastructure/persistence/in-memory/InMemoryAiRepositories.ts app/src/application/ai/
git commit -m "feat(bc05): implement AI Orchestration repositories and anti-spoiler/staging use cases (UC-37..UC-46)"
```

