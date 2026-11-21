# Issue #15 — Full RAG Chunks Viewer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a full RAG chunks inspector on the **Materiais RAG** screen so users can open any indexed material and read all extracted chunks in order (`derived_rag_chunks`), with local filtering, character counts, heading/page metadata, and clean empty/loading/error states.

**Architecture:** `IDerivedRagIndexRepository` (and both `InMemoryDerivedRagIndexRepository` and `SqliteDerivedRagIndexRepository`) already implement `listChunksForMaterial(materialId)` ordered by `chunk_index ASC`. We expose a clean read-only use case `listMaterialChunks(materialId)` on `RagApplicationService`, wire inspection state into `createSupportingFlowsStore`, create a focused, accessible modal/drawer component `RagChunksViewerModal.tsx` (with local text filter and pagination/slice control for huge PDFs so rendering 2,000 chunks never freezes the DOM), and add a **"Ver chunks"** button on each material row in `App.tsx`.

**Tech Stack:** TypeScript (Strict Mode), React 19, Zustand, Tailwind CSS + Design System CSS tokens, Vitest (`react-dom/server` `renderToStaticMarkup`).

**Spec:** GitHub Issue #15 (`[FEATURE]: Adicionar visualizador do RAG completo (inspeção de chunks gerados)`), `AGENTS.md` (Guardrails 1, 3), `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md`.

## Global Constraints

- `app/src/domain/` stays pure TypeScript with zero UI/SQLite imports (Guardrail 1).
- `derived_rag_chunks` remains strictly read-only derived local state (Guardrail 3 — never syncs).
- UI MUST honor all 3 design system themes (`light`, `dark`, `high_contrast`) using semantic CSS variables (`--bg-surface`, `--bg-elevated`, `--text-primary`, `--border-subtle`, `--accent-primary`) and WCAG attributes (`role="dialog"`, `aria-modal="true"`, `aria-labelledby`, Escape key close).
- Tests MUST run in the existing Node Vitest environment (no new test runner dependencies; use `renderToStaticMarkup` for React components).

## Review Focus

1. **Large materials (1,000+ chunks from a textbook PDF)**: Rendering 1,500 chunks at once into the DOM can lag; `RagChunksViewerModal` MUST paginate/window displayed chunks (e.g., initial 50 chunks with a **"Carregar mais (+50)"** button and **"Mostrar todos"** option) while showing accurate total chunk & character counts.
2. **Material with 0 chunks (empty/pending/failed)**: Must display an explicit, helpful empty state (`"Nenhum chunk encontrado para este material."`) without crashing.
3. **Stale inspection after indexing/reindexing**: If the user closes and reopens a material, or clicks **"Ver chunks"** on a different material while a previous load is in flight, the store MUST track the requested `inspectedMaterialId` so stale async responses cannot overwrite the active selection.
4. **Filter returns zero matches**: Filtering inside the modal with a query that matches no chunks MUST show `"Nenhum chunk corresponde ao filtro..."` rather than claiming the material itself has no chunks.
5. **Modal accessibility & dark/high-contrast contrast**: Backdrop and dialog surface MUST use `--bg-surface` / `--bg-elevated` / `--text-primary` and support closing via button click or `Escape` key.

---

### Task 1: Expose `listMaterialChunks` in `RagApplicationService` & Store State (TDD)

**Files:**
- Modify: `app/src/application/rag/RagUseCases.ts` (add `listMaterialChunks(materialId: string): Promise<DocumentChunk[]>`)
- Modify: `app/src/presentation/stores/createSupportingFlowsStore.ts` (add chunk inspector state & actions)
- Test: `app/src/presentation/stores/__tests__/RagChunksViewerStore.test.ts` (Create)

**Interfaces:**
- Consumes: `IDerivedRagIndexRepository.listChunksForMaterial(materialId: string): Promise<DocumentChunk[]>`.
- Produces:
  - `RagApplicationService.listMaterialChunks(materialId: string): Promise<DocumentChunk[]>`
  - On `SupportingFlowsState`:
    - `inspectedMaterial: StudyMaterial | null`
    - `inspectedMaterialChunks: ReadonlyArray<DocumentChunk>`
    - `isLoadingMaterialChunks: boolean`
    - `inspectedChunksError: string | null`
    - `openMaterialChunksViewer(materialId: string): Promise<void>`
    - `closeMaterialChunksViewer(): void`

- [ ] **Step 1: Write failing tests in `app/src/presentation/stores/__tests__/RagChunksViewerStore.test.ts`**

Test cases:
1. `RagApplicationService.listMaterialChunks` returns chunks ordered by `chunkIndex` for an indexed material and returns `[]` for a material with no chunks.
2. `store.getState().openMaterialChunksViewer(materialId)` populates `inspectedMaterial`, `inspectedMaterialChunks`, and resets `isLoadingMaterialChunks` to `false`.
3. `store.getState().closeMaterialChunksViewer()` clears `inspectedMaterial`, `inspectedMaterialChunks`, and `inspectedChunksError`.
4. `openMaterialChunksViewer` with unknown `materialId` sets a clear Portuguese error in `inspectedChunksError`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/presentation/stores/__tests__/RagChunksViewerStore.test.ts`
Expected: FAIL (`listMaterialChunks` and `openMaterialChunksViewer` do not exist).

- [ ] **Step 3: Implement `listMaterialChunks` and store actions**

1. In `app/src/application/rag/RagUseCases.ts`:
   - Add `public async listMaterialChunks(materialId: string): Promise<DocumentChunk[]>` returning `this.indexRepo.listChunksForMaterial(materialId)` sorted by `chunkIndex` ascending.
2. In `app/src/presentation/stores/createSupportingFlowsStore.ts`:
   - Add the 4 state properties and 2 actions (`openMaterialChunksViewer`, `closeMaterialChunksViewer`).
   - Guard against race conditions by checking `get().inspectedMaterial?.id === materialId` before committing loaded chunks.

- [ ] **Step 4: Run test to verify it passes**

Run: `cd app && pnpm test src/presentation/stores/__tests__/RagChunksViewerStore.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/src/application/rag/RagUseCases.ts app/src/presentation/stores/createSupportingFlowsStore.ts app/src/presentation/stores/__tests__/RagChunksViewerStore.test.ts
git commit -m "feat(rag): expose listMaterialChunks use case and store inspector state (#15)"
```

---

### Task 2: Build `RagChunksViewerModal` Component & Wire **"Ver chunks"** in `App.tsx` (TDD)

**Files:**
- Create: `app/src/presentation/components/RagChunksViewerModal.tsx`
- Modify: `app/src/App.tsx:734-760` (add **"Ver chunks"** button per material and render `<RagChunksViewerModal />`)
- Test: `app/src/presentation/components/__tests__/RagChunksViewerModal.test.ts` (Create)

**Interfaces:**
- Consumes: `StudyMaterial`, `DocumentChunk`, and store actions from Task 1.
- Produces:
  ```ts
  export interface RagChunksViewerModalProps {
    material: StudyMaterial | null;
    chunks: ReadonlyArray<DocumentChunk>;
    isLoading: boolean;
    error: string | null;
    onClose: () => void;
    initialPageSize?: number;
  }
  export function filterMaterialChunks(chunks: ReadonlyArray<DocumentChunk>, query: string): DocumentChunk[];
  export const RagChunksViewerModal: React.FC<RagChunksViewerModalProps>;
  ```

- [ ] **Step 1: Write failing tests in `app/src/presentation/components/__tests__/RagChunksViewerModal.test.ts`**

Using `renderToStaticMarkup` + unit tests for `filterMaterialChunks`:
1. Returns `""` when `material === null`.
2. Renders `role="dialog"` and `aria-modal="true"` displaying material title, format, total chunk count, total character count, each chunk's index (`#1`, `#2`), `headingPath`, `pageNumber`, and full `contentText`.
3. Renders loading message (`"Carregando chunks..."`) when `isLoading === true`.
4. Renders empty state (`"Nenhum chunk encontrado para este material."`) when `chunks.length === 0`.
5. Paginates when `chunks.length > initialPageSize` (e.g., 60 chunks with `initialPageSize={50}` renders first 50 and displays `"Carregar mais"` button).
6. `filterMaterialChunks` filters case-insensitively across `contentText` and `headingPath`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app && pnpm test src/presentation/components/__tests__/RagChunksViewerModal.test.ts`
Expected: FAIL (component does not exist).

- [ ] **Step 3: Implement `RagChunksViewerModal.tsx` and integrate into `App.tsx`**

1. Create `app/src/presentation/components/RagChunksViewerModal.tsx`:
   - Pure helper `filterMaterialChunks(chunks, query)`.
   - Accessible overlay dialog (`role="dialog"`, `aria-modal="true"`, `Escape` key handler via `useEffect`).
   - Header: material title, format badge, total chunks, total extracted characters, and close button (`Fechar`).
   - Filter input (`Filtrar nos chunks deste material...`) with distinct no-match message when filtered list is empty.
   - Scrollable chunk cards showing `#chunkIndex + 1`, `headingPath`, optional `Página N`, character count, and `whitespace-pre-wrap` full chunk text.
   - Pagination footer (`Carregar mais (+50)` / `Mostrar todos`) when filtered chunks exceed `visibleCount` (default `initialPageSize = 50`).
2. In `app/src/App.tsx`:
   - Subscribe to `inspectedMaterial`, `inspectedMaterialChunks`, `isLoadingMaterialChunks`, `inspectedChunksError` from `supportingStore`.
   - In the `Materiais Indexados` list (`lines 740-755`), add a **"Ver chunks"** button calling `supportingStore.getState().openMaterialChunksViewer(mat.id)`.
   - Render `<RagChunksViewerModal ... />` inside the `materials_rag` section.

- [ ] **Step 4: Run full Vitest suite**

Run: `cd app && pnpm test`
Expected: PASS (all tests green).

- [ ] **Step 5: Commit**

```bash
git add app/src/presentation/components/RagChunksViewerModal.tsx app/src/presentation/components/__tests__/RagChunksViewerModal.test.ts app/src/App.tsx
git commit -m "feat(ui): add full RAG chunks viewer modal to Materials RAG screen (#15)"
```
