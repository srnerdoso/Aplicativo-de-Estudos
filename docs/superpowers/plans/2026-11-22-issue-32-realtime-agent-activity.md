# Issue #32 — Progresso, Raciocínio e Ferramentas em Tempo Real no Tutor IA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tornar visível em tempo real o que o Tutor Pedagógico IA está executando (desde a 1ª mensagem de uma conversa nova até a resposta final), exibindo mensagem otimista do usuário, feed vivo de etapas (`rag_search`, raciocínio do modelo e chamadas/resultados de ferramentas) e badges discretos/colapsáveis das ferramentas usadas nas mensagens finalizadas.

**Architecture:** Hoje `TutorChatPanel.tsx:171` oculta o indicador de processamento quando `messages.length === 0 && stagedOperations.length === 0`, o store `sendAiMessage` só popula `chatMessages` após o retorno completo do backend, `AiApplicationService.sendMessage` roda o loop de até 4 iterações sem callback de progresso, e `TutorChatPanel.tsx:206-229` ignora `msg.toolsUsed`. Adicionaremos um callback tipado `onStep?: (step: AgentActivityStep) => void` em `SendMessageInput`, gerenciaremos mensagem otimista + `aiActivitySteps` no store `createSupportingFlowsStore.ts` (incluindo a busca RAG pré-LLM), e renderizaremos o painel acessível `aria-live="polite"` + resumo colapsável de `toolsUsed` em `TutorChatPanel.tsx`.

**Tech Stack:** TypeScript (Strict Mode), React 19, Zustand, Tailwind CSS + `tokens.css`, Vitest (`renderToStaticMarkup`).

**Spec:** GitHub Issue #32 (`[FEATURE]: Exibir progresso, raciocínio e chamadas de ferramentas em tempo real no Tutor Pedagógico IA`), `AGENTS.md` (Guardrail 5), `docs/StudyApp/architecture/seguranca-observabilidade-ui.md` (WCAG + 3 temas).

## Global Constraints

- `AntiSpoilerPolicy` (`AI-03`) e segurança (`RN-07`): `AgentActivityStep.label` e `detail?` NUNCA podem conter gabarito, alternativa correta, explicação oficial durante simulado ativo, API keys ou payload sensível bruto.
- Retrocompatibilidade obrigatória com `TutorChatPanel.test.tsx:159-160`: quando `isProcessing={true}` e `activitySteps` não é passado (ou está vazio), o indicador continua exibindo `"Pensando..."` e o botão de envio mantém `aria-label="Pensando..."`.
- Acessibilidade WCAG: feed em andamento dentro de região `aria-live="polite"`; resumo de ferramentas usadas usando `<details>`/`<summary>` nativo (navegável por teclado) e tokens CSS de `tokens.css`.
- `app/src/domain/` não precisa ser alterado (tipos de atividade pertencem à camada de aplicação e apresentação).

## Review Focus

1. **Primeira mensagem em conversa nova (`messages.length === 0`):** Antes da correção, `TutorChatPanel.tsx:171` entrava no ramo de tela vazia e escondia qualquer progresso; com mensagem otimista e condição corrigida (`&& !isProcessing && (!activitySteps || activitySteps.length === 0)`), a mensagem do aluno e o painel de atividade devem aparecer imediatamente. (Testado nas Tasks 2 e 3.)
2. **Falha no meio do loop de ferramentas ou no provedor Gemini:** Se `ragApp.searchHybridRag`, `aiProvider.generateWithTools` ou uma tool falhar, a etapa afetada deve passar para `'error'`, `aiActivitySteps` deve ser limpo no `finally` (ou removido ao iniciar/trocar conversa), `isAiProcessing` deve voltar para `false`, e a mensagem otimista não persistida deve ser revertida sem duplicação quando a resposta real chegar. (Testado nas Tasks 1 e 2.)
3. **Exceção lançada pelo callback `onStep` do chamador:** Um erro interno no listener de UI não pode abortar o salvamento da conversa no `AiApplicationService.sendMessage`; a emissão deve ser protegida com helper seguro. (Testado na Task 1.)
4. **Proteção anti-spoiler (`AI-03`) e sanitização (`RN-07`) nos labels das etapas:** Mesmo quando `search_questions` ou `create_draft_question` é chamado com argumentos detalhados (ex.: `correctOptionId`, `apiKey`), o `label` emitido contém apenas o nome legível da ação em PT-BR e nome da ferramenta — nunca valores de resposta ou segredos. (Testado na Task 1.)
5. **Troca ou abertura de nova conversa enquanto havia estado anterior:** `selectConversation` e `startNewConversation` devem limpar `aiActivitySteps` para evitar vazamento visual de etapas de uma conversa para outra. (Testado na Task 2.)

---

### Task 1: Contrato e Emissão de `AgentActivityStep` em `AiApplicationService.sendMessage` (TDD)

**Files:**
- Modify: `app/src/application/ai/AiUseCases.ts:23-35,284-482`
- Test: `app/src/application/ai/__tests__/AgentActivityProgress.test.ts` (Create)

**Interfaces:**
- Consumes: `SendMessageInput`, `CANONICAL_AI_TOOLS`, `AiToolCall`.
- Produces in `app/src/application/ai/AiUseCases.ts`:
  ```ts
  export type AgentActivityKind = 'rag_search' | 'thinking' | 'tool_call' | 'tool_result' | 'staging';
  export type AgentActivityStatus = 'running' | 'done' | 'error';

  export interface AgentActivityStep {
    readonly id: string;
    readonly kind: AgentActivityKind;
    readonly label: string;
    readonly toolName?: string;
    readonly status: AgentActivityStatus;
    readonly timestamp: string;
  }

  export function formatToolActivityLabel(toolName: string, phase: 'running' | 'done' | 'error'): string;
  ```
  - Estende `SendMessageInput` com `onStep?: (step: AgentActivityStep) => void`.
  - Em `sendMessage`: emite etapas `running -> done | error` para:
    - cada chamada ao modelo (`thinking`: iteração `0` -> `"Analisando sua solicitação..."`, iteração `> 0` -> `"Sintetizando resposta..."`),
    - cada chamada de ferramenta (`staging` para `create_draft_question`/`create_draft_simulation`, `tool_call` para leitura, com `toolName` e rótulos em PT-BR sem expor gabaritos ou args sensíveis).

- [ ] **Step 1: Escrever testes falhando em `AgentActivityProgress.test.ts`**

Cobrir:
1. Emissão ordenada no loop multi-turno (`get_performance` -> `create_draft_simulation` -> resposta final): registra sequência de transições `running` -> `done` com IDs estáveis por etapa, `kind: 'thinking'` / `'tool_call'` / `'staging'` e `toolName` correto.
2. Quando uma tool lança erro (ex.: `AI-06` ou falha em `toolExecutor`), a etapa correspondente recebe atualização `status: 'error'` antes de propagar a exceção.
3. Segurança e Anti-Spoiler: `label` nunca contém `correctOptionId`, `explanation` nem argumentos brutos passados na chamada da tool.
4. Callback `onStep` que lança exceção não interrompe o retorno nem o salvamento de `sendMessage`.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/application/ai/__tests__/AgentActivityProgress.test.ts`
Expected: FAIL (`formatToolActivityLabel` e `onStep` inexistentes).

- [ ] **Step 3: Implementar tipos, `formatToolActivityLabel` e emissão em `AiUseCases.ts`**

Usar helper interno `emitStep(input.onStep, step)` com `try { onStep?.(step); } catch { /* ignore observer error */ }`.

- [ ] **Step 4: Rodar testes**

Run: `cd app && pnpm test src/application/ai/__tests__/AgentActivityProgress.test.ts src/application/ai/__tests__/AiUseCases.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/application/ai/AiUseCases.ts app/src/application/ai/__tests__/AgentActivityProgress.test.ts
git commit -m "feat(ai): emit structured AgentActivityStep progress events during sendMessage (#32)"
```

---

### Task 2: Mensagem Otimista e Estado `aiActivitySteps` em `createSupportingFlowsStore` (TDD)

**Files:**
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:127-158,460-622`
- Test: `app/src/presentation/stores/__tests__/AgentActivityStore.test.ts` (Create)

**Interfaces:**
- Consumes: `AgentActivityStep`, `SendMessageInput.onStep` (Task 1).
- Produces on `SupportingFlowsState`:
  - `aiActivitySteps: ReadonlyArray<AgentActivityStep>`
  - Helper exportado `upsertAgentActivityStep(steps: ReadonlyArray<AgentActivityStep>, nextStep: AgentActivityStep): AgentActivityStep[]` (atualiza pelo mesmo `id` ou adiciona ao final).

- [ ] **Step 1: Escrever testes falhando em `AgentActivityStore.test.ts`**

Cobrir:
1. Imediatamente ao chamar `sendAiMessage('Explique RAG')` (antes da promise do provider resolver): `chatMessages` já contém a mensagem otimista `{ role: 'user', content: 'Explique RAG' }`, `isAiProcessing === true`, e `aiActivitySteps` registra a etapa `'rag_search'` (`"Buscando nos materiais RAG..."`) seguida das etapas emitidas pelo `onStep`.
2. Ao resolver `sendAiMessage`: `chatMessages` contém as mensagens reais persistidas (sem duplicar a mensagem do usuário), `aiActivitySteps` fica `[]` e `isAiProcessing === false`.
3. Se `sendMessage` rejeitar: a mensagem otimista é removida de `chatMessages` (ou revertida para o estado pré-envio), `aiActivitySteps` é limpo para `[]`, `aiError` é preenchido e `isAiProcessing` volta para `false`.
4. `selectConversation` e `startNewConversation` limpam `aiActivitySteps` para `[]`.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/stores/__tests__/AgentActivityStore.test.ts`
Expected: FAIL (`aiActivitySteps` e mensagem otimista inexistentes).

- [ ] **Step 3: Implementar `aiActivitySteps`, mensagem otimista e `onStep` em `createSupportingFlowsStore.ts`**

Em `sendAiMessage`:
- Se `!convId`, criar conversa antes (`startAiConversation`); guardar `previousMessages = [...get().chatMessages]`.
- Inserir imediatamente mensagem otimista `{ id: 'optimistic-' + Date.now(), role: 'user', content: message, timestamp: new Date().toISOString() }`, `aiActivitySteps: [ragRunningStep]` e `isAiProcessing: true`.
- Atualizar etapa RAG para `'done'` (com contagem segura sem vazar conteúdo) ou `'error'` no catch do RAG; passar `onStep` para `root.aiApp.sendMessage`.
- No `catch`: restaurar `chatMessages: previousMessages`, limpar `aiActivitySteps: []`, setar `aiError`.
- No `finally`: limpar `aiActivitySteps: []`, `isAiProcessing: false`.

- [ ] **Step 4: Rodar testes do store**

Run: `cd app && pnpm test src/presentation/stores/__tests__/AgentActivityStore.test.ts src/presentation/stores/__tests__/SupportingFlowsStore.test.ts src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/stores/createSupportingFlowsStore.ts app/src/presentation/stores/__tests__/AgentActivityStore.test.ts
git commit -m "feat(store/ai): add optimistic user message and real-time aiActivitySteps state (#32)"
```

---

### Task 3: Feed de Atividade em Tempo Real e Resumo de `toolsUsed` em `TutorChatPanel` e `App.tsx` (TDD)

**Files:**
- Modify: `app/src/presentation/components/TutorChatPanel.tsx:6-19,127-273`
- Modify: `app/src/App.tsx:180-190,1107-1134` (passar `activitySteps={aiActivitySteps}`)
- Test: `app/src/presentation/components/__tests__/TutorChatPanelActivity.test.tsx` (Create)

**Interfaces:**
- Consumes: `AgentActivityStep` (`AiUseCases.ts`), `ChatMessage.toolsUsed`.
- Produces on `TutorChatPanelProps`:
  - `readonly activitySteps?: ReadonlyArray<AgentActivityStep>;`

- [ ] **Step 1: Escrever testes falhando em `TutorChatPanelActivity.test.tsx`**

Usando `renderToStaticMarkup`:
1. Primeira mensagem em conversa nova (`messages={[]}`, `isProcessing={true}`, `activitySteps={[...]}`): NÃO mostra o estado vazio `"Inicie uma conversa pedagógica"` e renderiza região `aria-live="polite"` listando as etapas concluídas (`done`) e em andamento (`running`).
2. Com `isProcessing={true}` e sem `activitySteps`: preserva exatamente `"Pensando..."` e `aria-label="Pensando..."` (`TutorChatPanel.test.tsx:159-160`).
3. Mensagem do assistente com `toolsUsed: ['search_documents', 'create_draft_question']`: renderiza `<details>` colapsável discreto com resumo das ferramentas utilizadas (ex.: `"2 ferramentas utilizadas"` e os nomes/rótulos das ferramentas), omitindo completamente quando `toolsUsed` for ausente ou vazio.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/presentation/components/__tests__/TutorChatPanelActivity.test.tsx`
Expected: FAIL (tela vazia aparece mesmo com `isProcessing={true}`, `activitySteps` e `toolsUsed` ignorados).

- [ ] **Step 3: Atualizar `TutorChatPanel.tsx` e `App.tsx`**

- Alterar guarda da tela vazia (`L171`) para `messages.length === 0 && stagedOperations.length === 0 && !isProcessing && activitySteps.length === 0`.
- Incluir `activitySteps.length` e a última etapa no `useEffect` de auto-scroll (`L143-148`).
- No bloco `{isProcessing && ...}` (`L254-268`), renderizar lista compacta dentro de `aria-live="polite"` mostrando cada `AgentActivityStep` com indicador de status (`running` spinner / `done` check / `error` alerta via tokens `--accent-primary`, `--status-success`, `--status-danger`) e fallback `"Pensando..."` quando `activitySteps.length === 0`.
- Nas mensagens do assistente (`L206-229`), renderizar `<details>` discreto com `<summary>` listando `msg.toolsUsed` quando `msg.toolsUsed && msg.toolsUsed.length > 0`.
- Em `App.tsx`: inscrever `aiActivitySteps` de `supportingStore` e passar `activitySteps={aiActivitySteps}` para `<TutorChatPanel />`.

- [ ] **Step 4: Rodar testes de UI e suíte completa**

Run:
- `cd app && pnpm test src/presentation/components/__tests__/TutorChatPanelActivity.test.tsx src/presentation/components/__tests__/TutorChatPanel.test.tsx`
- `cd app && pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/components/TutorChatPanel.tsx app/src/App.tsx app/src/presentation/components/__tests__/TutorChatPanelActivity.test.tsx
git commit -m "feat(ui/ai): render real-time agent activity feed and collapsible toolsUsed badges (#32)"
```
