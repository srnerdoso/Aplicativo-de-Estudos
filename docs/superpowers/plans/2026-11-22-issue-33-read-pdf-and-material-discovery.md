# Issue #33 — Leitura de Documentos (`read_pdf`) e Descoberta de Materiais no Tutor IA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implementar a ferramenta `read_pdf` (leitura ordenada/paginada de chunks indexados em `derived_rag_chunks` para PDF, Markdown, TXT, EPUB e demais formatos) e a ferramenta de descoberta `list_materials` no Tutor IA, fechando a lacuna do catálogo autorizado e substituindo o `catch` silencioso da busca RAG automática por telemetria sanitizada (`RN-07`).

**Architecture:** `ToolExecutionGuard.ALLOWED_TOOLS` (`AiDomainModels.ts:15`) e a skill `explicador-rag` (`AiUseCases.ts:195`) já incluem `read_pdf`, mas ela não consta em `CANONICAL_AI_TOOLS` nem em `createAiToolExecutor` (`CompositionRoot.ts:225-305`). Adicionaremos `list_materials` ao catálogo fechado `ALLOWED_TOOLS`, declararemos ambas em `CANONICAL_AI_TOOLS`, criaremos casos de uso puros de leitura/descoberta em `RagApplicationService` (respeitando `lifecycle_status` e limite seguro de janela de contexto), conectaremos em `createAiToolExecutor` e registraremos aviso sanitizado quando `searchHybridRag` falhar no store.

**Tech Stack:** TypeScript (Strict Mode), Vitest, SQLite (`study_materials`, `derived_rag_chunks`), PowerShell auditor (`verify-docs.ps1`).

**Spec:** GitHub Issue #33 (`[FEATURE]: Implementar leitura de documentos (read_pdf) e descoberta de materiais no Tutor Pedagógico IA`), `AGENTS.md` (Guardrails 1, 3, 5), `docs/StudyApp/architecture/arquitetura-ia-skills.md`, `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md`, `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md`.

## Global Constraints

- Pureza de domínio (`Guardrail 1`) e segregação de estado derivado (`Guardrail 3` — leitura em `derived_rag_chunks` apenas local, sem mutação/sync).
- Catálogo fechado de ferramentas (`AI-06`) e Anti-spoiler (`AI-03`): toda nova ferramenta passa por `ToolExecutionGuard.ALLOWED_TOOLS`. Note que `TutorSkillsPanel.tsx:384` lê `ToolExecutionGuard.ALLOWED_TOOLS` dinamicamente.
- Observabilidade segura (`RN-07`): logs de falha no RAG registram apenas código/tipo de erro sanitizado, nunca conteúdo privado completo, credenciais ou API keys.
- `verify-docs.ps1` exige exatamente 6 decisões `DA` (`DA-01..DA-06`) — ao documentar `list_materials` em `arquitetura-ia-skills.md` e `decisoes-ia-agentes-skills.md`, atualizar `DA-03` **no lugar**, sem criar `DA-07`.

## Review Focus

1. **Material na lixeira (`lifecycle_status === 'trashed'`) ou inexistente:** `read_pdf` e `list_materials` NUNCA podem retornar chunks nem listar materiais na lixeira; `read_pdf` deve retornar `{ status: 'not_found' | 'trashed', message }` claro ao modelo em vez de erro genérico ou exceção não tratada. (Testado na Task 2.)
2. **Material cadastrado mas ainda não indexado (`pending` / `failed` / 0 chunks):** `read_pdf` deve retornar `{ status: 'not_indexed', materialId, title, indexingStatus, message }` claro para orientar o tutor a avisar o estudante em vez de retornar texto vazio ambíguo. (Testado na Task 2.)
3. **Material extenso (centenas de chunks) estourando janela de contexto do LLM:** `readMaterialContent` deve aplicar paginação (`chunkOffset`, `limit` limitado a `<= 20`) e teto rígido de caracteres (`maxChars = 12_000`), truncando no limite seguro e informando `hasMore` e `nextOffset`. (Testado na Task 2.)
4. **Descoberta por título (`titleQuery`) quando o estudante pergunta pelo nome sem saber o `materialId`:** `read_pdf` aceita `materialId` ou `titleQuery`, e `list_materials` aceita filtro opcional `query`/`format` retornando `materialId`, `title`, `format`, `associations`, `indexingStatus` e `chunkCount`. (Testado nas Tasks 2 e 3.)
5. **Falha no `searchHybridRag` automático do store (`createSupportingFlowsStore.ts:581-591`):** O erro não pode abortar o envio da mensagem, mas não pode mais ser engolido silenciosamente — deve emitir aviso estruturado sanitizado via logger/console.warn sem vazar tokens/segredos (`RN-07`). (Testado na Task 3.)

---

### Task 1: Catálogo de Tools (`ALLOWED_TOOLS`, `CANONICAL_AI_TOOLS`, `explicador-rag`) (TDD)

**Files:**
- Modify: `app/src/domain/ai/AiDomainModels.ts:13-34` (adicionar `'list_materials'` em `ToolExecutionGuard.ALLOWED_TOOLS`)
- Modify: `app/src/application/ai/AiUseCases.ts:49-139,184-197`
- Test: `app/src/domain/ai/__tests__/ai-invariants.test.ts` (Extend)
- Test: `app/src/application/ai/__tests__/AiUseCases.test.ts` (Extend)

**Interfaces:**
- Consumes: `AiToolDeclaration`.
- Produces:
  - `ToolExecutionGuard.ALLOWED_TOOLS`: inclui `'list_materials'` e `'read_pdf'`.
  - `CANONICAL_AI_TOOLS`: inclui declarações:
    - `list_materials` (`parametersSchema`: `{ query?: string, format?: string, limit?: integer }`)
    - `read_pdf` (`parametersSchema`: `{ materialId?: string, titleQuery?: string, sectionPath?: string, chunkOffset?: integer, limit?: integer }`)
  - `BUILTIN_SKILLS_SEED` (`explicador-rag`): `allowedTools: ['list_materials', 'read_pdf', 'search_documents']`.

- [ ] **Step 1: Escrever testes falhando em `ai-invariants.test.ts` e `AiUseCases.test.ts`**

Cobrir:
1. `ToolExecutionGuard.assertAllowedTools(['list_materials', 'read_pdf', 'search_documents'])` não lança; ferramenta fora do catálogo continua lançando `AI-06`.
2. `CANONICAL_AI_TOOLS` declara `read_pdf` (com `materialId`, `titleQuery`, `sectionPath`, `chunkOffset`, `limit`) e `list_materials`.
3. `explicador-rag` em `BUILTIN_SKILLS_SEED` inclui `'list_materials'`, `'read_pdf'` e `'search_documents'`.

- [ ] **Step 2: Rodar testes para confirmar falha**

Run: `cd app && pnpm test src/domain/ai/__tests__/ai-invariants.test.ts src/application/ai/__tests__/AiUseCases.test.ts`
Expected: FAIL (`AI-06` para `list_materials`; `read_pdf` ausente de `CANONICAL_AI_TOOLS`).

- [ ] **Step 3: Atualizar `AiDomainModels.ts` e `AiUseCases.ts`**

Adicionar `'list_materials'` em `ToolExecutionGuard.ALLOWED_TOOLS`, declarar `list_materials` e `read_pdf` em `CANONICAL_AI_TOOLS`, e atualizar `explicador-rag.manifest.allowedTools`.

- [ ] **Step 4: Rodar testes**

Run: `cd app && pnpm test src/domain/ai/__tests__/ai-invariants.test.ts src/application/ai/__tests__/AiUseCases.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/domain/ai/AiDomainModels.ts app/src/application/ai/AiUseCases.ts app/src/domain/ai/__tests__/ai-invariants.test.ts app/src/application/ai/__tests__/AiUseCases.test.ts
git commit -m "feat(ai): declare list_materials and read_pdf in closed catalog and explicador-rag skill (#33)"
```

---

### Task 2: Métodos de Descoberta e Leitura Paginada em `RagApplicationService` (TDD)

**Files:**
- Modify: `app/src/application/rag/RagUseCases.ts:39-47,225-301`
- Test: `app/src/application/rag/__tests__/RagMaterialReading.test.ts` (Create)

**Interfaces:**
- Consumes: `IStudyMaterialRepository` (`listAll`, `findById`), `IDerivedRagIndexRepository` (`listChunksForMaterial`), `StudyMaterial`, `DocumentChunk`.
- Produces in `RagApplicationService`:
  ```ts
  export interface ActiveMaterialSummaryDto {
    readonly materialId: string;
    readonly title: string;
    readonly format: StudyMaterialFormat;
    readonly disciplineIds: ReadonlyArray<string>;
    readonly indexingStatus: IndexingStatus;
    readonly chunkCount: number;
  }

  export interface ReadMaterialContentInput {
    readonly materialId?: string;
    readonly titleQuery?: string;
    readonly sectionPath?: string;
    readonly chunkOffset?: number;
    readonly limit?: number;
    readonly maxChars?: number;
  }

  export interface ReadMaterialContentResult {
    readonly status: 'ok' | 'not_found' | 'trashed' | 'not_indexed';
    readonly message?: string;
    readonly materialId?: string;
    readonly title?: string;
    readonly format?: StudyMaterialFormat;
    readonly totalChunks: number;
    readonly offset: number;
    readonly returnedChunks: number;
    readonly hasMore: boolean;
    readonly nextOffset: number | null;
    readonly chunks: ReadonlyArray<{
      readonly chunkIndex: number;
      readonly headingPath: string;
      readonly pageNumber: number | null;
      readonly contentText: string;
    }>;
  }

  public async listActiveMaterials(filter?: { query?: string; format?: string; limit?: number }): Promise<ActiveMaterialSummaryDto[]>;
  public async readMaterialContent(input: ReadMaterialContentInput): Promise<ReadMaterialContentResult>;
  ```

- [ ] **Step 1: Escrever testes falhando em `RagMaterialReading.test.ts`**

Cobrir:
1. `listActiveMaterials`: lista apenas materiais com `lifecycle.isActive()`, exclui materiais na lixeira, filtra por `query` (case-insensitive no título) e `format`, e traz `chunkCount`.
2. `readMaterialContent` por `materialId` (PDF, MD e EPUB): retorna chunks ordenados por `chunkIndex` com paginação (`chunkOffset`, `limit`), `hasMore: true` e `nextOffset`.
3. Filtro por `sectionPath` e busca por `titleQuery` retornam apenas os chunks da seção/material correspondente.
4. Proteção de janela de contexto (`maxChars`): com `maxChars: 150` sobre vários chunks de 100 chars, interrompe antes de estourar o limite (retornando ao menos 1 chunk truncado se o primeiro já exceder `maxChars`) e sinaliza `hasMore: true`.
5. Material inexistente (`status: 'not_found'`), material movido para lixeira (`status: 'trashed'`) e material sem chunks/pendente (`status: 'not_indexed'`) retornam status explícito e `chunks: []`.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/application/rag/__tests__/RagMaterialReading.test.ts`
Expected: FAIL (`listActiveMaterials` e `readMaterialContent` inexistentes).

- [ ] **Step 3: Implementar `listActiveMaterials` e `readMaterialContent` em `RagUseCases.ts`**

Aplicar clamps seguros (`limit` default `8`, máximo `20`; `maxChars` default `12_000`, máximo `24_000`; `chunkOffset >= 0`), filtrar apenas versão vigente quando aplicável (`chunk.materialVersion === material.versionNumber`), e nunca retornar itens cuja `lifecycle.isActive()` seja `false`.

- [ ] **Step 4: Rodar testes de RAG**

Run: `cd app && pnpm test src/application/rag/__tests__/RagMaterialReading.test.ts src/application/rag/__tests__/bc04-usecases.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/application/rag/RagUseCases.ts app/src/application/rag/__tests__/RagMaterialReading.test.ts
git commit -m "feat(rag): add listActiveMaterials and paginated readMaterialContent use cases (#33)"
```

---

### Task 3: Conectar `list_materials` e `read_pdf` no Executor + Observabilidade RAG no Store (TDD)

**Files:**
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:225-305` (`createAiToolExecutor`)
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts:581-591` (log estruturado sanitizado no `catch` de `searchHybridRag`)
- Test: `app/src/infrastructure/composition/__tests__/AiRagToolsExecutor.test.ts` (Create)

**Interfaces:**
- Consumes: `RagApplicationService.listActiveMaterials`, `RagApplicationService.readMaterialContent`, `createAiToolExecutor`.
- Produces:
  - Handlers `'list_materials'` e `'read_pdf'` em `createAiToolExecutor` (nunca retornando `'unsupported'`).
  - Helper exportado ou interno `logRagAutoSearchFailure(err: unknown)` em `createSupportingFlowsStore.ts` mascarando eventuais tokens/chaves (`AIza...` / `Bearer ...`) conforme `RN-07` antes de chamar `console.warn`.

- [ ] **Step 1: Escrever testes falhando em `AiRagToolsExecutor.test.ts`**

Cobrir:
1. Integração real `AiApplicationService` + skill `explicador-rag` + `createStudyAppCompositionRoot`: agente chama `list_materials` -> descobre `materialId` -> chama `read_pdf({ materialId, chunkOffset: 0, limit: 2 })` -> recebe conteúdo paginado e devolve resposta sem status `'unsupported'`.
2. Chamar `read_pdf` para material movido para lixeira via `ragApp.moveMaterialToTrash` retorna `{ status: 'trashed' }` sem expor chunks.
3. Em `createSupportingFlowsStore.sendAiMessage`: quando `searchHybridRag` rejeita com `Error('RAG index offline AIzaSecret123')`, `console.warn` é invocado com aviso estruturado contendo o código/mensagem **mascarando qualquer segredo** (`RN-07`), `ragContext` fica `[]` e `sendAiMessage` conclui normalmente.

- [ ] **Step 2: Rodar teste para confirmar falha**

Run: `cd app && pnpm test src/infrastructure/composition/__tests__/AiRagToolsExecutor.test.ts`
Expected: FAIL (`Tool 'read_pdf' has no registered executor` e `console.warn` não chamado).

- [ ] **Step 3: Implementar handlers em `CompositionRoot.ts` e observabilidade sanitizada em `createSupportingFlowsStore.ts`**

Conectar `list_materials` -> `ragApp.listActiveMaterials(...)` e `read_pdf` -> `ragApp.readMaterialContent(...)` em `createAiToolExecutor`, e registrar erro sanitizado em `createSupportingFlowsStore.ts:589-591`.

- [ ] **Step 4: Rodar testes de executor, composição e store**

Run: `cd app && pnpm test src/infrastructure/composition/__tests__/AiRagToolsExecutor.test.ts src/infrastructure/repositories/ai/__tests__/SqliteAiRepositories.test.ts src/infrastructure/composition/__tests__/composition-root-e2e.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/infrastructure/composition/CompositionRoot.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/infrastructure/composition/__tests__/AiRagToolsExecutor.test.ts
git commit -m "feat(composition,store): wire list_materials and read_pdf executor and log sanitized RAG warnings (#33)"
```

---

### Task 4: Atualizar Especificação BC-05 e Validação Completa

**Files:**
- Modify: `docs/StudyApp/architecture/arquitetura-ia-skills.md:117-118` (atualizar `AllowedToolId` incluindo `list_materials` e ferramentas autorizadas)
- Modify: `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md:38-49` (atualizar `DA-03` no lugar incluindo `list_materials` e leitura paginada `read_pdf`)

- [ ] **Step 1: Atualizar `arquitetura-ia-skills.md` e `decisoes-ia-agentes-skills.md`**

Preservar todos os cabeçalhos formais (`DA-01`..`DA-06`) sem adicionar `DA-07` nem quebrar links Obsidian ou pipes em tabelas.

- [ ] **Step 2: Executar auditoria de documentação e suíte completa**

Run:
- `powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`
- `cd app && pnpm test`
- `cd app/src-tauri && cargo test`
Expected: `AUDITORIA CONCLUIDA COM SUCESSO! (0 erros encontrados)` e todos os testes PASS.

- [ ] **Step 3: Commit**

```bash
git add docs/StudyApp/architecture/arquitetura-ia-skills.md docs/StudyApp/decisions/decisoes-ia-agentes-skills.md
git commit -m "docs(bc-05): document list_materials and read_pdf contract in DA-03 (#33)"
```
