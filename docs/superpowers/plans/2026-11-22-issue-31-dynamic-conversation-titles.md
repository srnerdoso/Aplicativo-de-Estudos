# Issue #31 — Título Dinâmico para Conversas no Tutor IA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Substituir os títulos genéricos fixos (`"Assistência Pedagógica"` e `"Contextual Tutor Session"`) por títulos dinâmicos baseados no assunto da conversa, suportando derivação instantânea offline, refinamento opcional por IA (sem bloquear nem quebrar offline/BYOK), proteção anti-spoiler (`AI-03`), renomeação manual e exibição acessível com data relativa no histórico.

**Architecture:** Hoje `Conversation` (`AiDomainModels.ts:230-346`) não possui `rename()` nem `titleSource`, e `ai_conversations` tem a coluna `context_bundle_json` gravada como `'{}'` (`SqliteAiRepositories.ts:83`). Armazenando `{ titleSource: 'default' | 'auto' | 'user' }` dentro de `context_bundle_json`, preservamos 100% de compatibilidade com os 13 parâmetros SQL atuais e `FakeSqliteConnection` sem precisar de runner de migração DDL. No `sendMessage`, a derivação provisória do título ocorre **de forma puramente determinística/local** (mantendo 0 chamadas LLM extras — compatível com `SqliteAiRepositories.test.ts:221` que afirma `generateResponse` chamado 1x, e `AiUseCases.test.ts:48,205` que preservam títulos explícitos), enquanto o refinamento opcional por Gemini roda via método dedicado `refineConversationTitleWithAi(...)` após a resposta.

**Tech Stack:** TypeScript (Strict Mode), React 19, Zustand, Vitest (`renderToStaticMarkup`), SQLite (`ai_conversations.context_bundle_json`).

**Spec:** GitHub Issue #31 (`[FEATURE]: Título dinâmico para conversas no histórico do Tutor Pedagógico IA`), `AGENTS.md` (Guardrails 1, 2, 5), `docs/StudyApp/architecture/arquitetura-ia-skills.md`.

## Global Constraints

- `app/src/domain/` permanece puro (`Guardrail 1`): `Conversation.rename` e `ConversationTitleGenerator.ts` têm zero imports externos.
- Persistência transacional (`Guardrail 2`): toda mutação de título e mensagens roda em `UnitOfWork.execute`, avança `syncMetadata` (atualizando `updated_at` para ordenação por mais recente) e despacha `ConversationRenamedEvent` somente após `commit()`.
- Títulos explícitos/definidos pelo usuário (`titleSource === 'user'`) **nunca** são sobrescritos por `'auto'`.
- `AntiSpoilerPolicy` (`AI-03`) e segurança (`RN-07`): título gerado com tentativa ativa nunca pode conter alternativa correta ou gabarito, nem ir para logs/telemetria ou vazar API key.
- Compatibilidade estrita com testes legados: `AiUseCases.test.ts:48` (`'Direito Constitucional'`) e `SqliteAiRepositories.test.ts:221` (`generateResponse` chamado 1x em `sendAiMessage`).

## Review Focus

1. **Saudações curtas, quebras de linha, Markdown e emojis na 1ª mensagem (ex.: `"Olá!\n\n**Pode explicar** controle difuso? 📚"`):** `deriveProvisionalTitle` deve remover saudações iniciais comuns, limpar formatação Markdown/newlines e truncar no limite de palavra (<= 60 chars) com `…`, resultando em `"Controle difuso"` ou `"Pode explicar controle difuso…"`, nunca string vazia nem título quebrado no meio de caractere surrogate/emoji. (Testado na Task 1.)
2. **Título definido manualmente pelo usuário (`titleSource === 'user'`) vs título automático (`'auto'`):** Tentar aplicar `conv.rename('Auto Title', 'auto')` ou executar `refineConversationTitleWithAi` em conversa já renomeada pelo usuário (ou criada com título customizado) NÃO pode alterar o título. (Testado nas Tasks 1 e 3.)
3. **Tentativa de simulado ativa (`spoilerProtectionActive === true`, `AI-03`):** Se o aluno perguntar algo com gabarito na pergunta/contexto ou o modelo sugerir título contendo indicação de alternativa correta (`"Gabarito B"` / `"Alternativa correta"`), `sanitizeAiGeneratedTitle` deve mascarar/fallback para tema conceitual seguro. (Testado nas Tasks 1 e 3.)
4. **Falha de rede/chave ausente no refinamento opcional por IA:** Se `refineConversationTitleWithAi` falhar ou não houver chave BYOK configurada, o título provisório determinístico permanece salvo e nenhum erro visível é exposto em `aiError`. (Testado na Task 3.)
5. **Conversas antigas no histórico com títulos genéricos (`"Assistência Pedagógica"` / `"Contextual Tutor Session"`) e mensagens:** Na carga (`loadConversations`), a migração idempotente deriva o título da primeira mensagem `'user'` localmente sem chamar a IA; conversas vazias sem mensagens mantêm `"Nova conversa"` sem erro. (Testado na Task 3.)

---

### Task 1: `Conversation.rename`, `titleSource` e `ConversationTitleGenerator` no Domínio (TDD)

**Files:**
- Create: `app/src/domain/ai/ConversationTitleGenerator.ts`
- Modify: `app/src/domain/ai/AiDomainModels.ts:230-346`
- Modify: `app/src/domain/ai/index.ts`
- Test: `app/src/domain/ai/__tests__/ConversationTitle.test.ts` (Create)

**Interfaces:**
- Consumes: `AggregateRoot`, `DomainEvent`, `InvariantViolationException` (`AI-01`), `SyncMetadata`.
- Produces:
  - Em `AiDomainModels.ts`:
    - `export type ConversationTitleSource = 'default' | 'auto' | 'user';`
    - `export const DEFAULT_CONVERSATION_TITLES: ReadonlySet<string>` (`new Set(['Assistência Pedagógica', 'Contextual Tutor Session', 'Nova conversa'])`)
    - `export class ConversationRenamedEvent implements DomainEvent`
    - Em `Conversation`: `create(id, title, syncMetadata, titleSource?: ConversationTitleSource)` (se `title` está em `DEFAULT_CONVERSATION_TITLES` e `titleSource` omitido -> `'default'`, senão `'user'`), `reconstitute` com `titleSource?`, getter `titleSource: ConversationTitleSource`, e `rename(newTitle: string, source: 'auto' | 'user', nextSyncMetadata?: SyncMetadata): boolean` (valida `AI-01` não vazio após trim, limita em 60 chars, ignora se `this._titleSource === 'user' && source === 'auto'` retornando `false`, atualiza `_title`, `_titleSource`, `_syncMetadata` e emite `ConversationRenamedEvent`).
  - Em `ConversationTitleGenerator.ts`:
    - `export function deriveProvisionalTitle(firstUserMessage: string, options?: { maxLength?: number; spoilerProtectionActive?: boolean }): string`
    - `export function sanitizeAiGeneratedTitle(rawTitle: string, options?: { maxLength?: number; spoilerProtectionActive?: boolean; fallbackTitle?: string }): string`

- [ ] **Step 1: Escrever testes falhando em `ConversationTitle.test.ts`**

Cobrir:
1. `Conversation.rename` valida `AI-01` (lança em `''` / `'   '`), trunca títulos > 60 chars preservando palavras + `…`, e atualiza `syncMetadata`.
2. Proteção de título do usuário: `Conversation.create('c1', 'Direito Penal', meta)` tem `titleSource === 'user'`; `rename('Novo Auto', 'auto')` retorna `false` e mantém `'Direito Penal'`; `rename('Meu Título', 'user')` atualiza para `'Meu Título'`.
3. `deriveProvisionalTitle`: remove saudações (`"Olá, tudo bem? Me ajude com..."`), colapsa quebras de linha e Markdown (`#`, `**`, backticks), trata string só com emojis ou vazia com fallback `"Nova conversa"`, e trunca corretamente sem cortar pares substitutos (emojis).
4. `sanitizeAiGeneratedTitle` com `spoilerProtectionActive: true`: neutraliza padrões como `"Gabarito C"`, `"Resposta correta"`, `"Alternativa A"` voltando para fallback seguro (`"Dúvida sobre questão"` / `fallbackTitle`).

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/domain/ai/__tests__/ConversationTitle.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `Conversation.rename` e `ConversationTitleGenerator.ts`**

Garantir zero imports proibidos em `app/src/domain/ai/` (`arch-purity.test.ts`).

- [ ] **Step 4: Rodar testes de domínio e pureza**

Run: `cd app && pnpm test src/domain/ai/__tests__/ConversationTitle.test.ts src/domain/ai/__tests__/ai-invariants.test.ts src/tests/arch-purity.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/ai/ConversationTitleGenerator.ts app/src/domain/ai/AiDomainModels.ts app/src/domain/ai/index.ts app/src/domain/ai/__tests__/ConversationTitle.test.ts
git commit -m "feat(ai/domain): add Conversation.rename, titleSource protection and deterministic title derivation (#31)"
```

---

### Task 2: Persistência de `titleSource` e Ordenação por `updatedAt DESC` nos Repositórios (TDD)

**Files:**
- Modify: `app/src/infrastructure/repositories/ai/SqliteAiRepositories.ts:50-145`
- Modify: `app/src/infrastructure/repositories/ai/InMemoryAiRepositories.ts:97-101`
- Test: `app/src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts` (Extend)

**Interfaces:**
- Consumes: `Conversation.titleSource`, `Conversation.reconstitute`.
- Produces:
  - `SqliteConversationRepository`: grava `JSON.stringify({ titleSource: conversation.titleSource })` em `context_bundle_json` (mantendo os exatos 13 parâmetros `?` do `INSERT`) e lê `titleSource` em `mapRowToEntity` (inferindo `'default'` para títulos legados em `DEFAULT_CONVERSATION_TITLES` quando `context_bundle_json === '{}'`).
  - `InMemoryConversationRepository.listAll()`: retorna conversas ativas ordenadas por `syncMetadata.updatedAt` decrescente.

- [ ] **Step 1: Escrever teste falhando em `SqliteAiRepositories.test.ts`**

Cobrir:
1. Round-trip de `Conversation` com `titleSource = 'auto'` e `titleSource = 'user'` preserva `titleSource` via `context_bundle_json` sem alterar as 13 colunas da tabela `ai_conversations`.
2. Registro legado com `title: 'Assistência Pedagógica'` e `context_bundle_json: '{}'` reconstitui com `titleSource === 'default'`.
3. `listAll()` retorna conversas ordenadas pela mais recentemente atualizada (`updatedAt DESC`).

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts`
Expected: FAIL.

- [ ] **Step 3: Atualizar `SqliteAiRepositories.ts` e `InMemoryAiRepositories.ts`**

Atualizar `save()` L83 para serializar `{ titleSource: conversation.titleSource }`, `mapRowToEntity()` L122-144 para parsear `context_bundle_json` com fallback seguro, e `InMemoryConversationRepository.listAll()` L97-101 para ordenar por `updatedAt DESC`.

- [ ] **Step 4: Rodar testes dos repositórios**

Run: `cd app && pnpm test src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/repositories/ai/SqliteAiRepositories.ts app/src/infrastructure/repositories/ai/InMemoryAiRepositories.ts app/src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts
git commit -m "feat(ai/repo): persist titleSource in context_bundle_json and sort conversations by updatedAt DESC (#31)"
```

---

### Task 3: Fluxo de Título Provisório, Refinamento Opcional por IA, Migração Legada e Store (TDD)

**Files:**
- Modify: `app/src/application/ai/AiUseCases.ts:262-284,448-482` (e adicionar `renameConversation`, `refineConversationTitleWithAi`, `migrateLegacyConversationTitles`)
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:414-417` (substituir `'Contextual Tutor Session'` por título derivado de `input.userQuestion` com `titleSource = 'auto'`)
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:470-621`
- Test: `app/src/application/ai/__tests__/DynamicConversationTitle.test.ts` (Create)

**Interfaces:**
- Consumes: `deriveProvisionalTitle`, `sanitizeAiGeneratedTitle`, `DEFAULT_CONVERSATION_TITLES`, `UnitOfWork.collectEventsFrom`.
- Produces em `AiApplicationService`:
  - `public async startConversation(id: string, title?: string): Promise<Conversation>` (se `title` omitido, cria com `'Nova conversa'` e `titleSource = 'default'`)
  - Em `sendMessage`: na transação de salvamento (`L448-475`), se `conv.titleSource === 'default'`, chama `conv.rename(deriveProvisionalTitle(input.userMessage, { spoilerProtectionActive }), 'auto', updatedMeta)`, avança `syncMetadata` para `now`, e chama `this.uow.collectEventsFrom(conv)` antes de `convRepo.save(conv, txId)`. (Zero chamadas extras à IA dentro de `sendMessage`!)
  - `public async renameConversation(conversationId: string, newTitle: string): Promise<Conversation>` (marca `titleSource = 'user'` dentro de `uow.execute` + eventos pós-commit)
  - `public async refineConversationTitleWithAi(input: { conversationId: string; firstUserMessage: string; assistantReply: string; modelId?: string; spoilerProtectionActive?: boolean }): Promise<string | null>` (pula se `titleSource === 'user'` ou `spoilerProtectionActive`; pede 3-6 palavras em PT-BR via `aiProvider.generateResponse`; aplica `sanitizeAiGeneratedTitle` e salva via `uow.execute` somente se `titleSource !== 'user'`; engole erros retornando `null`)
  - `public async migrateLegacyConversationTitles(): Promise<number>` (idempotente, sem chamar IA: atualiza apenas conversas com `titleSource === 'default'` que possuam ao menos 1 mensagem `'user'`)
- Produces on `SupportingFlowsState`:
  - `renameConversation: (conversationId: string, newTitle: string) => Promise<void>`
  - `loadConversations`: executa `migrateLegacyConversationTitles()` antes de `listConversations()`.
  - `sendAiMessage`: após salvar resposta, se `get().hasConfiguredAiKey` e título ainda `'auto'`, dispara `void root.aiApp.refineConversationTitleWithAi(...).then(...)` em background best-effort sem alterar `aiError` em caso de falha.

- [ ] **Step 1: Escrever testes falhando em `DynamicConversationTitle.test.ts`**

Cobrir:
1. Conversa iniciada sem título explícito (`'Nova conversa'` / `'default'`) recebe título provisório derivado da 1ª mensagem do usuário ao executar `sendMessage` (sem chamada extra a `aiProvider`).
2. `refineConversationTitleWithAi` atualiza título `'auto'` quando `aiProvider.generateResponse` retorna `"Controle Difuso no STF"`, e mantém título provisório sem lançar erro se `aiProvider.generateResponse` rejeitar.
3. Título definido via `renameConversation` (`'user'`) nunca é sobrescrito por `refineConversationTitleWithAi`.
4. Com `spoilerProtectionActive: true`, nem `sendMessage` nem `refineConversationTitleWithAi` incluem gabarito no título.
5. `migrateLegacyConversationTitles` converte apenas conversas antigas (`'Assistência Pedagógica'`, `'Contextual Tutor Session'`) que têm mensagens, de forma idempotente na 2ª execução (retorna `0`), sem tocar conversas com título customizado.
6. `SupportingFlowsStore.sendAiMessage`: não quebra testes onde `hasConfiguredAiKey === false` (`generateResponse` chamado apenas 1x em `SqliteAiRepositories.test.ts`).

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/application/ai/__tests__/DynamicConversationTitle.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar os métodos em `AiUseCases.ts`, `CompositionRoot.ts:416` e `createSupportingFlowsStore.ts`**

Manter estrito respeito a `UnitOfWork` (despachar eventos via `collectEventsFrom` só após commit) e garantir que `startAiConversation(id)` sem `title` passe `'Nova conversa'` (`titleSource: 'default'`).

- [ ] **Step 4: Rodar testes novos e regressão de AI**

Run: `cd app && pnpm test src/application/ai/__tests__/DynamicConversationTitle.test.ts src/application/ai/__tests__/AiUseCases.test.ts src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts src/presentation/stores/__tests__/SupportingFlowsStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/application/ai/AiUseCases.ts app/src/infrastructure/composition/CompositionRoot.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/application/ai/__tests__/DynamicConversationTitle.test.ts
git commit -m "feat(ai): derive dynamic conversation titles, migrate legacy titles and refine via optional AI (#31)"
```

---

### Task 4: Componente `ConversationHistoryBar` com Data Relativa e Renomeação Manual (TDD)

**Files:**
- Create: `app/src/presentation/components/ConversationHistoryBar.tsx`
- Modify: `app/src/App.tsx:954-1033`
- Test: `app/src/presentation/components/__tests__/ConversationHistoryBar.test.ts` (Create)

**Interfaces:**
- Consumes: `Conversation` (`id`, `title`, `messages`, `syncMetadata.updatedAt`).
- Produces:
  - `export function formatRelativeConversationDate(isoDate: string, now?: Date): string` (`"hoje"`, `"ontem"`, `"DD/MM"`)
  - `export function truncateConversationOptionTitle(title: string, maxLength?: number): string`
  - `export const ConversationHistoryBar: React.FC<ConversationHistoryBarProps>` com seletor `#tutor-conversation-select` (`aria-label="Selecionar conversa salva"`, opção vazia `"Nova conversa"`, opções `{titulo} · {dataRelativa}` ordenadas da mais recente para a mais antiga, `title` + `aria-label` completos no option/select, botão `"Renomear conversa"` quando `activeConversationId !== null` abrindo input inline acessível com Salvar/Cancelar e botão `"Nova conversa"`).

- [ ] **Step 1: Escrever testes falhando em `ConversationHistoryBar.test.ts`**

Usando `renderToStaticMarkup` + testes unitários:
1. `formatRelativeConversationDate`: retorna `"hoje"`, `"ontem"` e `"12/11"` (formato `DD/MM`) determinísticos com `now` injetado.
2. Opção vazia renderiza exatamente `"Nova conversa"` (não `"Assistência Pedagógica"` nem `"(4 msg)"`).
3. Opções exibem `{conv.title} · {dataRelativa}`, ordenadas da mais recente para a mais antiga, com `aria-label` contendo título completo + data, e sem `{conv.messages.length} msg`.
4. Quando `activeConversationId` está selecionado, botão de edição `"Renomear conversa"` (`aria-label`) está visível e acessível.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/components/__tests__/ConversationHistoryBar.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `ConversationHistoryBar.tsx` e substituir toolbar de histórico em `App.tsx:954-1033`**

Usar tokens de `tokens.css` compatíveis com os 3 temas (`light`, `dark`, `high_contrast`).

- [ ] **Step 4: Rodar testes de UI e suíte completa**

Run:
- `cd app && pnpm test src/presentation/components/__tests__/ConversationHistoryBar.test.ts src/presentation/components/__tests__/TutorChatPanel.test.tsx`
- `cd app && pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/components/ConversationHistoryBar.tsx app/src/App.tsx app/src/presentation/components/__tests__/ConversationHistoryBar.test.ts
git commit -m "feat(ui/ai): render dynamic conversation titles with relative date and inline rename (#31)"
```
