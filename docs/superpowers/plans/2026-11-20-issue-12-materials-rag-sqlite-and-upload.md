# Issue #12: Materiais RAG em SQLite + Upload de Arquivos (PDF, DOCX, MD) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corrigir a indexação na seção **Materiais RAG** (persistindo materiais e chunks no SQLite real + listando materiais indexados + exibindo feedback/erros) e adicionar suporte a upload de arquivos (`.pdf`, `.docx`, `.md`, `.txt`) usando o extrator do backend Rust (Issue `#13`).

**Architecture:**
1. **Persistência SQLite real (`BC-04`):** Implementar `SqliteStudyMaterialRepository` (tabela primária `study_materials`) e `SqliteDerivedRagIndexRepository` (tabelas derivadas locais `derived_rag_chunks` + `derived_rag_chunks_fts` com busca `MATCH` FTS5 real) usando `ISqliteConnection` (`TauriSqliteConnection`), e conectá-los em `createProductionCompositionRoot` (`CompositionRoot.ts`).
2. **Adaptador de extração de arquivo:** Criar `TauriDocumentExtractor` em `app/src/infrastructure/rag/TauriDocumentExtractor.ts` que lê um `File` (via `arrayBuffer()`) e invoca `rag_extract_document_text` no Rust (com fallback UTF-8 puro em memória para `.md`/`.txt` quando fora do Tauri, facilitando testes).
3. **Store & UI (`createSupportingFlowsStore.ts` + `App.tsx`):** Adicionar estado `materials: StudyMaterial[]`, `loadMaterials()`, `indexMaterialFile(file, customTitle?)` e feedback visual (`isIndexingMaterial`, mensagem de sucesso, exibição de `ragError`, lista de materiais indexados e input de arquivo `.pdf,.docx,.md,.txt`).

**Tech Stack:** TypeScript (Strict Mode), React, Zustand, SQLite + FTS5 (via Tauri IPC), Vitest.

**Spec:** `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md`, `docs/StudyApp/architecture/persistencia-sqlite.md`, `AGENTS.md` (Guardrails 1, 2 e 3), GitHub Issue `#12` (depende da Issue `#13` Task 1 para extração de PDF/DOCX no desktop).

## Global Constraints

- **Guardrail 1:** `app/src/domain/rag/` permanece 100% puro; repositórios SQLite e adaptador de arquivo ficam em `app/src/infrastructure/rag/` e `app/src/infrastructure/repositories/rag/`.
- **Guardrail 3 (`RN-21`):** `derived_rag_chunks` e `derived_rag_chunks_fts` são tabelas derivadas locais — zero colunas `sync_revision`/`sync_content_hash`, 100% reconstruíveis.
- **Invariantes `M-01`..`M-06`:** Título não vazio, formato permitido (`pdf`, `md`, `txt`, `epub`, `docx`, `webpage`), `contentSha256` não vazio, `fileSizeBytes > 0`, materiais na lixeira excluídos imediatamente de `derived_rag_chunks` e `derived_rag_chunks_fts`.
- **Segurança FTS5:** Sanitizar termos de consulta antes de passar ao operador `MATCH` do SQLite FTS5 (escapando aspas duplas e caracteres especiais como `*`, `-`, `:`, `(`) para nunca lançar erro de sintaxe SQLite com perguntas naturais do usuário!
- **Atomic commits:** Commits pequenos e atômicos com testes passando.

## Review Focus

- Consulta do usuário com pontuação/caracteres especiais FTS5 (ex.: `"o que é art. 5º (CF/88)?"`): sem sanitização FTS5, o SQLite lança `fts5: syntax error near "?"`; sanitizar termos em tokens quoted ou fallback `LIKE` se a query ficar vazia.
- Upload de arquivo sem preencher o campo de título: preencher automaticamente o título a partir do nome do arquivo (sem extensão), permitindo edição opcional antes de indexar.
- Deduplicação por `contentSha256`: quando o usuário envia um arquivo já indexado (`RagUseCases` linha 48 retorna `existing`), exibir aviso amigável (`"Material já estava indexado"`), em vez de parecer que o botão não fez nada!
- Botão "Indexar Material" clicado com campos vazios: desabilitar o botão ou exibir mensagem clara de validação em vez de ignorar silenciosamente o clique.
- Hidratação inicial em `App.tsx`: carregar a lista de materiais indexados do SQLite ao abrir o app para o usuário ver imediatamente tudo o que já subiu.

---

### Task 1: Implementar `SqliteStudyMaterialRepository` e `SqliteDerivedRagIndexRepository` (FTS5)

**Files:**
- Create: `app/src/infrastructure/repositories/rag/SqliteRagRepositories.ts`
- Modify: `app/src/infrastructure/composition/CompositionRoot.ts:310-357` (injetar ambos no `createProductionCompositionRoot` e reconstruir `ragApp` com `uow` SQLite)
- Test: `app/src/infrastructure/repositories/rag/__tests__/SqliteRagRepositories.test.ts`

**Interfaces:**
- Consumes: `ISqliteConnection`, `IStudyMaterialRepository`, `IDerivedRagIndexRepository`, `StudyMaterial`, `DocumentChunk`.
- Produces:
  - `SqliteStudyMaterialRepository implements IStudyMaterialRepository`
  - `SqliteDerivedRagIndexRepository implements IDerivedRagIndexRepository`
  - `sanitizeFts5Query(rawQuery: string): string`

- [ ] **Step 1: Write failing unit tests**

Criar `app/src/infrastructure/repositories/rag/__tests__/SqliteRagRepositories.test.ts` com mock de `ISqliteConnection` testando:
- `SqliteStudyMaterialRepository`: `save`, `findById`, `findByContentSha256`, `listAll`, `delete` mapeando todas as colunas de `study_materials` em `V001__initial_schema.sql`.
- `SqliteDerivedRagIndexRepository`: `replaceChunksForMaterial` apaga chunks antigos e insere em `derived_rag_chunks` + `derived_rag_chunks_fts`; `deleteChunksForMaterial` limpa ambas as tabelas; `searchLexicalFts` sanitiza pontuação (`art. 5º? (CF/88)`) e executa query `MATCH` segura.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/infrastructure/repositories/rag/__tests__/SqliteRagRepositories.test.ts`
Expected: FAIL porque `SqliteRagRepositories.ts` não existe.

- [ ] **Step 3: Implement `SqliteRagRepositories.ts` and wire into `createProductionCompositionRoot`**

Implementar ambos os repositórios e substituir o `ragApp` em `createProductionCompositionRoot` (`CompositionRoot.ts`) para usar `SqliteStudyMaterialRepository`, `SqliteDerivedRagIndexRepository` e o `SqliteUnitOfWork`.

- [ ] **Step 4: Run tests**

Run: `cd app; pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/infrastructure/repositories/rag/ app/src/infrastructure/composition/CompositionRoot.ts
git commit -m "feat(rag): implement SQLite + FTS5 repositories and wire production root (#12)"
```

---

### Task 2: Adicionar `TauriDocumentExtractor`, upload de arquivos e feedback/listagem na UI

**Files:**
- Create: `app/src/infrastructure/rag/TauriDocumentExtractor.ts`
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts`
- Modify: `app/src/App.tsx:75-83`, `app/src/App.tsx:562-646`
- Test: `app/src/infrastructure/rag/__tests__/TauriDocumentExtractor.test.ts`

**Interfaces:**
- Consumes: Comando Tauri `rag_extract_document_text` (Issue `#13`), `RagApplicationService`.
- Produces:
  - `IDocumentExtractorPort`: `extractFromFile(file: { name: string; bytes: Uint8Array }): Promise<ExtractedDocument>`
  - `SupportingFlowsState`: `studyMaterials: StudyMaterial[]`, `ragSuccessMessage: string | null`, `loadStudyMaterials()`, `indexStudyMaterialFile(file: File, customTitle?: string)`.

- [ ] **Step 1: Write failing tests for `TauriDocumentExtractor` and store file indexing**

Testar em `TauriDocumentExtractor.test.ts`:
- Em runtime Tauri, encaminha `fileName` e `Array.from(bytes)` para `invoke('rag_extract_document_text', ...)`.
- Fora do Tauri, extrai `.md` e `.txt` diretamente via `TextDecoder` e rejeita `.pdf`/`.docx` com mensagem clara.
- Na store, `indexStudyMaterial` e `indexStudyMaterialFile` atualizam `studyMaterials`, `ragSuccessMessage` e `ragError`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/infrastructure/rag/__tests__/TauriDocumentExtractor.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `TauriDocumentExtractor`, store methods, and Materials RAG UI in `App.tsx`**

- Em `App.tsx` (`case 'materials_rag'`):
  - Adicionar `<input type="file" accept=".pdf,.docx,.md,.txt" />` com exibição do arquivo selecionado e preenchimento automático do título.
  - Exibir estado de carregamento (`Indexando...`), mensagem de sucesso (`ragSuccessMessage`) e erro (`ragError`).
  - Exibir a lista de **Materiais Indexados** (título, formato, status) hidratada via `loadStudyMaterials()` no `useEffect` inicial.

- [ ] **Step 4: Run full frontend test suite**

Run: `cd app; pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/infrastructure/rag/ app/src/presentation/stores/createSupportingFlowsStore.ts app/src/App.tsx
git commit -m "feat(ui): add file upload, SQLite hydration, and feedback to Materials RAG (#12)"
```
