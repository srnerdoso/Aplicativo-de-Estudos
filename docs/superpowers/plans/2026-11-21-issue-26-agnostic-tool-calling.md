# Issue #26 — Contrato Agnóstico de Tool Calling e Geração de Simulados/Questões pelo Chat do Tutor IA

**Objetivo:** Definir o contrato canônico agnóstico de provedor para Function Calling na camada de domínio pura (`IAiProviderPort`), implementar a orquestração de tools no `AiApplicationService` respeitando `AI-03`, `AI-05` e `AI-06`, traduzir o contrato para o Function Calling nativo da Gemini API no backend Rust (preservando a API key no Keyring — `RN-07`/`SEC-01`), materializar questões (`BC-01`) e simulados (`BC-02`) via `UnitOfWork` após aprovação explícita, e renderizar cards acessíveis de aprovação/rejeição no Chat com Tutor.

---

## Arquitetura Hexagonal e Contrato Canônico (`BC-05`)

1. **Domínio Puro (`app/src/domain/ai/` — Guardrail 1):**
   - `AiDomainModels.ts`: incluir `'create_draft_question'` em `ToolExecutionGuard.ALLOWED_TOOLS` (`AI-06`).
   - `IAiRepositories.ts`: definir os tipos canônicos independentes de provedor (sem referência a Gemini, OpenAI ou Anthropic):
     - `AiToolDeclaration`: `{ name: string; description: string; parametersSchema: Record<string, unknown> }`
     - `AiToolCall`: `{ callId?: string; name: string; args: Record<string, unknown> }`
     - `AiToolResult`: `{ callId?: string; name: string; result: Record<string, unknown> }`
     - `AiToolTurn`: `{ calls: ReadonlyArray<AiToolCall>; results: ReadonlyArray<AiToolResult> }`
     - `AiProviderResponse`: `{ text: string; toolCalls: ReadonlyArray<AiToolCall> }`
     - Estender `AiProviderGenerateOptions` com `toolDeclarations?` e `toolTurns?`.
     - Adicionar método opcional `generateWithTools?(prompt: string, options?: AiProviderGenerateOptions): Promise<AiProviderResponse>` em `IAiProviderPort`, mantendo `generateResponse` 100% retrocompatível.

2. **Aplicação (`app/src/application/ai/AiUseCases.ts`):**
   - Adicionar skill built-in `gerador-questoes` (`targetAgent: 'question_generator'`, `allowedTools: ['search_documents', 'search_questions', 'create_draft_question']`) ao `BUILTIN_SKILLS_SEED`.
   - Exportar `CANONICAL_AI_TOOLS` (`search_questions`, `get_performance`, `search_documents`, `create_draft_question`, `create_draft_simulation`) e a porta `AiToolExecutorPort`.
   - Em `sendMessage`:
     - Quando `aiProvider.generateWithTools` existir, executar loop agnóstico de tool calling (máx. 4 iterações).
     - Sob `spoilerProtectionActive === true` (`AI-03`), remover ferramentas de leitura de questões (`search_questions`, `get_question`) e manter `AntiSpoilerPolicy.systemInstruction`.
     - Validar cada `toolCall.name` em `ToolExecutionGuard.assertAllowedTools` (`AI-06`) e no conjunto autorizado do turno.
     - Tratar `create_draft_question` e `create_draft_simulation` **exclusivamente** criando `StagedOperation` (`pending_review`, `AI-05`) via `generateQuestionDraft` / `generateSimulationDraft`.
     - Executar ferramentas de leitura via `toolExecutor` e devolver `toolTurns` ao provedor até obter resposta textual final.

3. **Adaptador Gemini no Rust (`app/src-tauri/src/ai/gemini_chat.rs`) + TS (`app/src/infrastructure/ai/TauriGeminiAiProvider.ts`):**
   - Estender `GenerateContentRequest` com `tool_declarations` e `tool_turns` (`#[serde(default)]`) e `GenerateContentResponse` com `tool_calls`.
   - Em `build_generate_payload`: mapear `tool_declarations` -> `tools: [{ functionDeclarations }]` e `tool_turns` -> turnos `model` (`functionCall`) + `user` (`functionResponse`).
   - Em `parse_generate_response_parts`: extrair `text` e `functionCall` de `candidates[0].content.parts`, permitindo `text` vazio quando `tool_calls` não for vazio (mantendo `parse_generate_response` retrocompatível).
   - Manter a API key estritamente no `SecretVault` (`x-goog-api-key`) e sanitizada em erros (`RN-07`/`SEC-01`).

4. **CompositionRoot (`app/src/infrastructure/composition/CompositionRoot.ts`):**
   - Atualizar `createStagedOperationApprover` para materializar tanto `create_draft_simulation` (`BC-02`) quanto `create_draft_question` (`BC-01`, `originKind: 'ai_staged'`, com disciplina de fallback caso omitida, ou rascunho se não houver disciplinas) dentro de `UnitOfWork`.
   - Criar `createAiToolExecutor` para as tools de leitura (`search_questions`, `get_performance`, `search_documents`) respeitando `spoilerProtectionActive`.
   - Conectar ambos em `createStudyAppCompositionRoot` e `createProductionCompositionRoot`.

5. **UI de Aprovação no Chat (`app/src/presentation/components/StagedOperationsPanel.tsx`, `createSupportingFlowsStore.ts`, `App.tsx`):**
   - Sincronizar `stagedOperations` após `sendAiMessage` na store.
   - Criar `StagedOperationsPanel.tsx` acessível com prévia estruturada de questões/simulados em rascunho e botões **Aprovar** e **Rejeitar**.
   - Integrar no Chat com Tutor em `App.tsx` e recarregar `coreStore.loadSimulations()` / questões após aprovação.

---

## Estratégia de Execução no Swarm (Worktrees Isolados + Workers em Esforço Low)

- **Onda 1 (Paralelo, `model: "gemini-4-neon-low"`, `workspace: "share"`):**
  - `issue-26-rust-gemini` (`feat/issue-26-rust-gemini-tools`): Adaptador Gemini Function Calling no Rust + testes Cargo.
  - `issue-26-domain-app` (`feat/issue-26-domain-app-tool-contract`): Contrato canônico de domínio, `AiUseCases`, `TauriGeminiAiProvider`, `CompositionRoot` + testes Vitest.
- **Onda 2 (Após merge da Onda 1 em `dev`, `model: "gemini-4-neon-low"`, `workspace: "share"`):**
  - `issue-26-staging-ui` (`feat/issue-26-chat-staging-cards`): `StagedOperationsPanel.tsx`, atualização de `createSupportingFlowsStore.ts` e `App.tsx` + testes Vitest.
- **Fim de Ciclo (Obrigatório, `model: "gemini-4-neon-low"`, `workspace: "inherit"`):**
  - `code-reviewer-26`: Auditoria completa dos 5 Guardrails (`AGENTS.md`), pureza do contrato agnóstico, testes Vitest/Cargo e verificação de dependências/CVEs.
