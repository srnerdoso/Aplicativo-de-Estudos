# Plano de Implementação TDD — Resiliência Pós-Commit, Estado de Erro Dedicado e Limpeza de Rascunho na UI de Disciplinas (Issue #137)

> **Ordem de execução:** `#137` deve ser implementada **antes** de `#138`.
> **Convenção obrigatória de código, testes e commits:** todos os nomes de arquivos, símbolos, comentários, JSDoc, descrições de testes (`describe`/`it`) e mensagens de commit devem ser escritos em **inglês** e **sem** IDs de spec/requisito/caso de uso/invariante/decisão/issue (`TP-*`, `TN-*`, `TV-*`, `RF-*`, `RN-*`, `UC-*`, `K-*`, `D-*`, `issue-*`, `#N`). Todo texto visível de UI deve vir exclusivamente de chaves semânticas em `app/src/presentation/i18n/pt-br.ts` (sem strings hardcoded em JSX).

---

## 1. Resumo e Escopo

### Objetivo
Endurecer a camada de apresentação do módulo de Disciplinas (`disciplines-store.ts`, `DisciplinesPage.tsx` e `i18n/pt-br.ts`) em três frentes independentes:

1. **Separação de estado de erro de carregamento vs. erro de mutação/recarga:** introduzir `loadError` na store para distinguir falhas em `loadDisciplines` / `setFilter` de `bannerError` (erros de mutação ou falha de recarga pós-commit), permitindo renderizar um **estado de erro dedicado** com botão **"Tentar novamente"** sem mascarar o erro com *"Nenhuma disciplina cadastrada"* ou *"A lixeira está vazia"*.
2. **Validação e roteamento inline de `NodeName` (`INVALID_NODE_NAME` e `NODE_NAME_TOO_LONG`):** alinhar `validateDisciplineName`, `ERROR_CODE_TO_KEY` (`discipline-errors.ts`), as chaves i18n (`pt-br.ts`) e o `catch` de `createDiscipline`/`renameDiscipline` para exibir erros de caracteres de controle/invisíveis e excesso de tamanho inline em `fieldError` (em vez de `bannerError: "errors.GENERIC"`). Como `ERROR_CODE_TO_KEY` é `Readonly<Record<string, TranslationKey>>`, essa mudança não depende de compilação de `#135`.
3. **Resiliência pós-commit nas 4 mutações (`create`, `rename`, `trash`, `restore`):** separar o `try/catch` da mutação do `try/catch` do `list()` subsequente. Se a mutação commitar e o `list()` falhar:
   - `create`, `rename`, `trash`: limpar o rascunho correspondente (`discipline:create` ou `discipline:rename:<id>`), retornar `true` (para que o modal feche) e definir `bannerError` de erro de recarga na página.
   - `restore`: permanecer na aba `Lixeira` (`filter === "trashed"`) e definir `bannerError` de erro de recarga na página.
4. **Limpeza de rascunho órfão e proteção contra *double-submit* na store:**
   - Após `trash()` commitar com sucesso, remover `discipline:rename:<id>` via `clearFormDraft` (prefixo `studyapp:draft:v1:` no `localStorage`), mesmo que o `list()` subsequente falhe.
   - Proteger `createDiscipline`, `renameDiscipline`, `trashDiscipline` e `restoreDiscipline` com guarda `if (get().isSubmitting) return false;` no nível da store (complementando os bloqueios já existentes nos modais e botões).

### Fora de escopo (fica para #138 ou outras issues)
- Indicador de dias restantes de retenção na Lixeira (30 dias).
- Feedback discreto de sucesso pós-restauração com atalho *"Ver em Ativas"*.
- Botão *"Salvar alterações"* desabilitado quando o nome sanitizado não mudou no modal de renomeação (*no-op*).
- Alterações em domínio, aplicação, infraestrutura TS ou backend Rust (`#135` / `#136`).
- Instalação de novas dependências de teste (`jsdom`, `happy-dom`, `@testing-library/react`): **proibido** adicionar dependências silenciosamente. Conforme `.agents/rules/testing.md`, `app/src/presentation/` testa lógica pura de stores/hooks/helpers com Vitest em ambiente `node`, sem testes frágeis de DOM/markup.

### Contrato compartilhado com #138
- `#137` entrega e estabiliza `loadError`, `clearLoadError`, `bannerError` com `"errors.RELOAD_AFTER_MUTATION"`, a separação em duas fases `try/catch` nas 4 mutações, os helpers de chave de rascunho (`DISCIPLINE_CREATE_DRAFT_KEY` / `getDisciplineRenameDraftKey`), e o estado de erro dedicado em `DisciplinesPage.tsx`.
- `#138` construirá diretamente sobre essa estrutura sem conflito.

---

## 2. Contratos de Estado, Chaves de Rascunho e i18n

### 2.1. Store (`app/src/presentation/stores/disciplines-store.ts`)

**Nota de tipagem:** o contrato conceitual define `loadError: string | null` e `bannerError: string | null`. No código TypeScript do repositório, ambos usam `TranslationKey | null` (subtipo estrito de `string | null`), mantendo segurança de tipos com `t(key)` e `ErrorBanner`.

Novos/alterados campos e ações em `DisciplinesState`:

| Campo / Ação | Tipo | Comportamento |
|---|---|---|
| `loadError` | `TranslationKey \| null` | Inicial `null`. Preenchido apenas quando `loadDisciplines` / `setFilter` falham. |
| `bannerError` | `TranslationKey \| null` | Inicial `null`. Preenchido apenas em falha de mutação (exceto `EMPTY_NODE_NAME`, `INVALID_NODE_NAME`, `NODE_NAME_TOO_LONG` e `DUPLICATE_DISCIPLINE_NAME` em `create`/`rename`, que vão para `fieldError`) ou falha no `list()` pós-commit (`"errors.RELOAD_AFTER_MUTATION"`). |
| `clearLoadError` | `() => void` | Define `{ loadError: null }`. |
| `clearErrors` | `() => void` | Mantém `{ bannerError: null, fieldError: null }`. **Não** limpa `loadError` — evita que abrir/fechar o modal *"Nova disciplina"* após falha de carga mascare o estado de erro com estado vazio. A limpeza de `loadError` ocorre exclusivamente via `clearLoadError()` ou em novas cargas (`loadDisciplines` / `setFilter`). |

**Constantes de chave de rascunho exportadas (fonte única de verdade entre store e página):**

```ts
export const DISCIPLINE_CREATE_DRAFT_KEY = "discipline:create";

export function getDisciplineRenameDraftKey(disciplineId: string): string {
  return `discipline:rename:${disciplineId}`;
}
```

> **Atenção ao prefixo de storage:** usar sempre `clearFormDraft(key)` de `app/src/presentation/lib/form-draft-storage.ts`, que aplica automaticamente `DRAFT_STORAGE_KEY_PREFIX` (`"studyapp:draft:v1:"`) e trata ausência/erro de `window.localStorage` sem lançar exceção. Nunca chamar `localStorage.removeItem("discipline:rename:<id>")` diretamente.

**Fluxo exato das ações da store:**

1. **`loadDisciplines(status?)`**
   - Inicia: `requestSeq = ++loadSeq`, `targetFilter = status ?? get().filter`, `set({ isLoading: true, loadError: null })`.
   - Em sucesso (`requestSeq === loadSeq`):
     - Atualiza `items`, `filter: targetFilter`, `selectedId: pickSelectedId(items, state.selectedId)`, `isLoading: false`, `loadError: null`.
     - Se `state.bannerError === "errors.RELOAD_AFTER_MUTATION"`, limpa `bannerError: null` (pois a recarga foi concluída com sucesso). Erros de mutação distintos permanecem até dispensa explícita.
   - Em erro (`requestSeq === loadSeq`): `set({ isLoading: false, loadError: mapDisciplineErrorToKey(error) })`. Não altera `bannerError`.
   - Se `requestSeq !== loadSeq`: descarta silenciosamente (preserva proteção contra *race condition*).

2. **`setFilter(filter)`**
   - `set({ items: [], filter, selectedId: null, fieldError: null, loadError: null })`.
   - `await get().loadDisciplines(filter)`.

3. **Guarda de *double-submit* nas 4 mutações**
   - Primeira linha de `createDiscipline`, `renameDiscipline`, `trashDiscipline` e `restoreDiscipline`:
     ```ts
     if (get().isSubmitting) {
       return false;
     }
     ```
   - Garantir que em `createDiscipline` e `renameDiscipline` essa guarda rode **antes** de `validateDisciplineName(rawName)` para não alterar `fieldError` durante uma requisição em andamento.

4. **Padrão de duas fases (`try/catch` isolados) nas 4 mutações**
   - **Fase 1 — Mutação:**
     - `set({ isSubmitting: true, fieldError: null, bannerError: null })`.
     - Se `useCases.<op>(...)` lançar:
       - `create`/`rename`: se `EMPTY_NODE_NAME`, `INVALID_NODE_NAME`, `NODE_NAME_TOO_LONG` ou `DUPLICATE_DISCIPLINE_NAME` → `fieldError`; caso contrário → `bannerError`.
       - `trash`/`restore`: sempre `bannerError`.
       - Define `isSubmitting: false`, **não** limpa rascunho e retorna `false` (modal permanece aberto).
   - **Fase 2 — Pós-commit e recarga:**
     - **Imediatamente após o commit** (antes do `list()`):
       - `create`: `clearFormDraft(DISCIPLINE_CREATE_DRAFT_KEY)`.
       - `rename`: `clearFormDraft(getDisciplineRenameDraftKey(disciplineId))`.
       - `trash`: `clearFormDraft(getDisciplineRenameDraftKey(disciplineId))` (limpeza de rascunho órfão).
       - `restore`: não possui rascunho associado.
     - Recarga em `try/catch` próprio (`requestSeq = ++loadSeq`):
       - `create`: chama `useCases.list({ status: "active" })`. Em sucesso (`requestSeq === loadSeq`): `set({ items, filter: "active", selectedId: pickSelectedId(items, created.id), isSubmitting: false, loadError: null })`.
       - `rename`: chama `useCases.list({ status: get().filter })`. Em sucesso (`requestSeq === loadSeq`): `set({ items, selectedId: pickSelectedId(items, updated.id), isSubmitting: false, loadError: null })`.
       - `trash`: chama `useCases.list({ status: get().filter })`. Em sucesso (`requestSeq === loadSeq`): `set((state) => ({ items, selectedId: pickSelectedId(items, state.selectedId), isSubmitting: false, loadError: null }))`.
       - `restore`: chama `useCases.list({ status: get().filter })` (mantém o usuário em `"trashed"`). Em sucesso (`requestSeq === loadSeq`): `set((state) => ({ items, selectedId: pickSelectedId(items, state.selectedId), isSubmitting: false, loadError: null }))`.
       - Em falha do `list()` (qualquer erro): se `requestSeq === loadSeq`, `set({ isSubmitting: false, bannerError: "errors.RELOAD_AFTER_MUTATION" })` (não altera `loadError` nem `fieldError`, e não muda `filter` para evitar misturar aba com itens antigos); caso contrário, apenas `set({ isSubmitting: false })`.
     - Retorna **`true`** em todos os casos pós-commit (fazendo `DisciplineFormModal` e `TrashDisciplineModal` fecharem via `onClose()`, de modo que `bannerError` apareça na página e não dentro de um modal fechado).

> **Observação sobre `DisciplineFormModal` e `TrashDisciplineModal`:**
> - `DisciplineFormModal.tsx` (linhas 94–104) já chama `clearDraft()` e `onClose()` quando `onSubmit(name)` retorna `true`, e já bloqueia submissão, inputs, `Escape` e clique no backdrop quando `isSubmitting` é `true`.
> - `TrashDisciplineModal.tsx` (linhas 33–41) já chama `onClose()` quando `onConfirm()` retorna `true`, e já bloqueia confirmação, cancelamento, `Escape` e clique no backdrop quando `isSubmitting` é `true`.
> - Portanto, ambos os modais já satisfazem o contrato de fechamento e *double-submit* sem exigir alteração estrutural (basta confirmar na revisão).

### 2.2. Validação e mapeamento de erros (`app/src/presentation/stores/discipline-errors.ts`)

- Adicionar em `ERROR_CODE_TO_KEY`:
  - `INVALID_NODE_NAME: "errors.INVALID_NODE_NAME"`
  - `NODE_NAME_TOO_LONG: "errors.NODE_NAME_TOO_LONG"`
- Alinhar `validateDisciplineName(raw: string): TranslationKey | null` às 4 etapas exatas de `NodeName` (ordem obrigatória):
  1. Rejeitar caracteres de controle e invisíveis/formato com `/[\p{Cc}\p{Cf}\u2800]/u` **antes** de `trim()` → `"errors.INVALID_NODE_NAME"` (evitando `no-control-regex` no ESLint sem supressão).
  2. Aplicar `raw.trim().normalize("NFC").replace(/\s+/g, " ")`.
  3. Se `sanitized.length === 0` → `"errors.EMPTY_NODE_NAME"`.
  4. Se `[...sanitized].length > 120` → `"errors.NODE_NAME_TOO_LONG"`.
  5. Caso contrário, retornar `null`.

### 2.3. Helper puro de estado de exibição (`app/src/presentation/lib/disciplines-view-state.ts`)

```ts
export type DisciplinesListViewState = "loading" | "error" | "empty" | "list";

export interface DisciplinesListViewParams {
  readonly isLoading: boolean;
  readonly itemCount: number;
  readonly loadError: string | null;
}

export function resolveDisciplinesListViewState(
  params: DisciplinesListViewParams,
): DisciplinesListViewState {
  if (params.isLoading) {
    return "loading";
  }
  if (params.itemCount === 0 && params.loadError !== null) {
    return "error";
  }
  if (params.itemCount === 0) {
    return "empty";
  }
  return "list";
}

export function shouldShowLoadErrorBanner(
  params: DisciplinesListViewParams,
): boolean {
  return !params.isLoading && params.itemCount > 0 && params.loadError !== null;
}
```

### 2.4. Novas chaves i18n (`app/src/presentation/i18n/pt-br.ts`)

| Chave | Texto PT-BR |
|---|---|
| `"disciplines.loadError.title"` | `"Não foi possível carregar as disciplinas"` |
| `"disciplines.loadError.retry"` | `"Tentar novamente"` |
| `"errors.INVALID_NODE_NAME"` | `"O nome contém caracteres inválidos ou de controle."` |
| `"errors.NODE_NAME_TOO_LONG"` | `"O nome deve ter no máximo 120 caracteres."` |
| `"errors.RELOAD_AFTER_MUTATION"` | `"A operação foi salva, mas não foi possível atualizar a lista. Tente recarregar a página."` |

### 2.5. Renderização em `DisciplinesPage.tsx`

- Ler `loadError` e `clearLoadError` da store.
- Exibir `ErrorBanner` no topo:
  - Quando `bannerError !== null`: mensagem `t(bannerError)` com `onDismiss={clearBannerError}` e `dismissAriaLabel={t("disciplines.error.dismiss")}`.
  - Quando `shouldShowLoadErrorBanner({ isLoading, itemCount: items.length, loadError })`: mensagem `t(loadError)` com `onDismiss={clearLoadError}` e `dismissAriaLabel={t("disciplines.error.dismiss")}` (preserva os itens já carregados enquanto sinaliza o erro de atualização, mantendo acessibilidade `jsx-a11y`).
- No painel da lista, usar `resolveDisciplinesListViewState({ isLoading, itemCount: items.length, loadError })`:
  - `"loading"`: mantém o estado de carregamento atual (`t("disciplines.loading")`).
  - `"error"` (`items.length === 0 && !isLoading && loadError !== null`): renderiza estado de erro dedicado com `role="alert"`, título `t("disciplines.loadError.title")`, descrição `t(loadError)` e `<Button variant="ghost" onClick={() => { void loadDisciplines(); }}>{t("disciplines.loadError.retry")}</Button>`. **Não** renderiza o estado vazio (`empty.activeTitle` / `empty.trashedTitle`).
  - `"empty"`: renderiza o estado vazio contextual da aba atual.
  - `"list"`: renderiza a lista de disciplinas.
- Nos modais `create` e `rename`, reutilizar `DISCIPLINE_CREATE_DRAFT_KEY` e `getDisciplineRenameDraftKey(modal.disciplineId)` em vez de literais soltos.
- Nenhuma alteração necessária em `DisciplineFormModal.tsx` ou `TrashDisciplineModal.tsx` (já verificados).

---

## 3. Arquivos Alterados

| Arquivo | Ação | Motivo |
|---|---|---|
| `app/src/presentation/i18n/pt-br.ts` | Modificar | Adicionar `disciplines.loadError.title`, `disciplines.loadError.retry`, `errors.INVALID_NODE_NAME`, `errors.NODE_NAME_TOO_LONG` e `errors.RELOAD_AFTER_MUTATION`. |
| `app/src/presentation/stores/discipline-errors.ts` | Modificar | Mapear `INVALID_NODE_NAME` e `NODE_NAME_TOO_LONG` em `ERROR_CODE_TO_KEY` e alinhar `validateDisciplineName` às 4 etapas de `NodeName`. |
| `app/src/presentation/lib/disciplines-view-state.ts` | Criar | Helper puro para decisão de estado da lista (`loading` / `error` / `empty` / `list`) e exibição de banner de erro de carga com itens já carregados. |
| `app/src/presentation/stores/disciplines-store.ts` | Modificar | Separar `loadError`/`bannerError`, adicionar `clearLoadError`, manter `clearErrors` preservando `loadError`, exportar constantes de chave de rascunho, rotear `INVALID_NODE_NAME`/`NODE_NAME_TOO_LONG` para `fieldError`, guarda `isSubmitting` nas 4 mutações, `try/catch` pós-commit e limpeza de rascunho em `create`/`rename`/`trash`. |
| `app/src/presentation/components/DisciplinesPage.tsx` | Modificar | Integrar `loadError`, `clearLoadError`, `ErrorBanner` de carga com `dismissAriaLabel`, estado de erro dedicado com botão **"Tentar novamente"** e reutilizar constantes de chave de rascunho. |
| `app/src/presentation/stores/__tests__/disciplines-store.spec.ts` | Modificar | Atualizar testes de `validateDisciplineName`, `setFilter` e limpeza independente de erros; adicionar testes de `INVALID_NODE_NAME`/`NODE_NAME_TOO_LONG` inline, `loadError`, resiliência pós-commit (4 mutações), limpeza de rascunho órfão/formulário e *double-submit*. |
| `app/src/presentation/lib/__tests__/disciplines-view-state.spec.ts` | Criar | Testes puros do helper `disciplines-view-state.ts` (1 arquivo dono por módulo). |

**Arquivos verificados sem necessidade de edição:**
- `app/src/presentation/components/DisciplineFormModal.tsx`
- `app/src/presentation/components/TrashDisciplineModal.tsx`
- `app/src/presentation/lib/form-draft-storage.ts`
- `app/src/presentation/components/ui/ErrorBanner.tsx`
- `app/src/presentation/components/ui/Button.tsx`
- `app/vitest.config.ts` (já inclui `src/**/__tests__/**/*.spec.ts` em `environment: "node"`)

---

## 4. Passos TDD (RED → GREEN → REFACTOR)

### Passo 1 — RED (Escrever / atualizar testes falhando primeiro)

#### 1.1. Criar `app/src/presentation/lib/__tests__/disciplines-view-state.spec.ts`
Casos exatos (descrições em inglês, sem IDs de spec):
1. `returns loading while loading regardless of items or loadError`
2. `returns error when list is empty, not loading, and loadError is present`
3. `returns empty when list is empty, not loading, and loadError is null`
4. `returns list when items exist even if loadError is present`
5. `shows load error banner only when items exist, not loading, and loadError is present`

#### 1.2. Atualizar e expandir `app/src/presentation/stores/__tests__/disciplines-store.spec.ts`

**Helper local de teste:** criar `createMemoryLocalStorage()` com `getItem`/`setItem`/`removeItem` sobre `Map<string, string>`, injetado via `vi.stubGlobal("window", { localStorage })` nos testes que verificam limpeza de rascunho (limpo por `vi.unstubAllGlobals()` no `afterEach` já existente). Usar a constante `DRAFT_STORAGE_KEY_PREFIX` de `../../lib/form-draft-storage`.

**Testes existentes a atualizar (mudança intencional de contrato):**
- `validateDisciplineName` (`disciplines-store.spec.ts:52`): `"   \t  "` contém caractere de controle `\t`, portanto passa a esperar `"errors.INVALID_NODE_NAME"` (rejeição antes de `trim()`); manter teste separado de espaços puros (`"   "`) esperando `"errors.EMPTY_NODE_NAME"`.
- `clears items immediately when setFilter fails so stale items do not leak`: esperar `loadError === "errors.GENERIC"` e `bannerError === null`.
- `sets bannerError when load fails and clears field and banner errors independently` → renomear/atualizar para `separates loadError, bannerError, and fieldError and clears them independently`: validar `loadError === "errors.GENERIC"`, `bannerError === null`, `fieldError === "errors.EMPTY_NODE_NAME"`, `clearErrors()` limpando `bannerError` e `fieldError` **enquanto preserva `loadError`**, e `clearLoadError()`, `clearBannerError()` e `clearFieldError()` limpando cada estado de forma independente.

**Novos testes exatos a adicionar:**
1. **Validação e roteamento inline de `NodeName` (`discipline-errors.ts` + store):**
   - `rejects control and invisible characters before trimming and enforces max length of 120 characters` (em `validateDisciplineName`) — testa `\n`, `\t`, `\u200B`, `\u2800` → `"errors.INVALID_NODE_NAME"`, string vazia/só espaços → `"errors.EMPTY_NODE_NAME"`, 120 code points (incluindo acentos/NFD após normalização `NFC`) → `null`, e 121 code points → `"errors.NODE_NAME_TOO_LONG"`.
   - `maps INVALID_NODE_NAME and NODE_NAME_TOO_LONG to their translation keys` (em `mapDisciplineErrorToKey`).
   - `routes INVALID_NODE_NAME and NODE_NAME_TOO_LONG from create and rename use cases to fieldError` — garante que erros retornados pelo domínio/IPC também vão para `fieldError` inline sem preencher `bannerError` (mantendo o modal aberto e o rascunho preservado).
2. **Separação `loadError` e recuperação em nova tentativa:**
   - `clears loadError on retry load and clears stale reload banner on successful reload` — falha inicial em `loadDisciplines()` define `loadError` sem tocar `bannerError`; retry bem-sucedido limpa `loadError` e popula `items`. Em paralelo, se `bannerError === "errors.RELOAD_AFTER_MUTATION"`, um `loadDisciplines()` bem-sucedido limpa esse `bannerError`; se `bannerError` for outro erro de mutação (ex.: `"errors.DISCIPLINE_NOT_ACTIVE"`), preserva `bannerError`.
3. **Resiliência pós-commit nas 4 mutações (mutação commita, `list()` falha):**
   - `returns true, clears create draft, and sets reload bannerError when list fails after create` — pré-popula rascunho em `studyapp:draft:v1:discipline:create`; `create` resolve e `list` rejeita (inclusive simular erro com código `DUPLICATE_DISCIPLINE_NAME` para garantir que não vaza para `fieldError`); verifica retorno `true`, `isSubmitting === false`, rascunho removido, `bannerError === "errors.RELOAD_AFTER_MUTATION"`, `fieldError === null`, `loadError === null`. Também valida que, se `create` foi disparado com `filter === "trashed"` e `list` falha, `filter` não troca para `"active"` com lista obsoleta.
   - `returns true, clears rename draft, and sets reload bannerError when list fails after rename` — pré-popula `studyapp:draft:v1:discipline:rename:id-1`; `rename` resolve e `list` rejeita; verifica retorno `true`, `isSubmitting === false`, rascunho removido, `bannerError === "errors.RELOAD_AFTER_MUTATION"`, `fieldError === null`, `loadError === null`.
   - `returns true, clears orphan rename draft, and sets reload bannerError when list fails after trash` — pré-popula `studyapp:draft:v1:discipline:rename:id-1`; `trash` resolve e `list` rejeita; verifica retorno `true`, `isSubmitting === false`, rascunho removido, `bannerError === "errors.RELOAD_AFTER_MUTATION"`, `loadError === null`.
   - `returns true, stays on trashed filter, and sets reload bannerError when list fails after restore` — posiciona store em `filter === "trashed"`; `restore` resolve e `list` rejeita; verifica retorno `true`, `filter === "trashed"`, `isSubmitting === false`, `bannerError === "errors.RELOAD_AFTER_MUTATION"`, `loadError === null`.
   - `preserves drafts and returns false when create, rename, or trash mutation itself fails` — garante que falha na Fase 1 (antes do commit) mantém `discipline:create` e `discipline:rename:id-1` intactos no storage e retorna `false`.
   - `ignores stale post-commit list rejection when a newer load supersedes it` — dispara `rename`/`trash`, segura `list()` pós-commit, inicia `loadDisciplines()` mais recente que resolve com sucesso, depois rejeita o `list()` antigo; verifica que `bannerError` permanece `null` e `isSubmitting` é `false`.
4. **Limpeza de rascunho órfão no caminho feliz de `trash`:**
   - `removes orphan rename draft for the trashed discipline without removing other drafts` — pré-popula `discipline:rename:id-1`, `discipline:rename:id-2` e `discipline:create`; executa `trashDiscipline("id-1")` com sucesso; confirma que apenas `studyapp:draft:v1:discipline:rename:id-1` foi removido.
5. **Proteção contra *double-submit* nas 4 mutações:**
   - `ignores concurrent double-submit calls for create, rename, trash, and restore while submitting` — segura a promise pendente de cada mutação (`create`, `rename`, `trash`, `restore`), dispara uma segunda chamada imediatamente (inclusive uma `createDiscipline("   ")` inválida para provar que `fieldError` não é alterado), verifica que a segunda retorna `false` e que o caso de uso foi invocado apenas 1 vez antes de resolver a primeira.

#### 1.3. Confirmar estado RED
```powershell
cd app; pnpm test -- src/presentation/lib/__tests__/disciplines-view-state.spec.ts src/presentation/stores/__tests__/disciplines-store.spec.ts
```
Confirmar que os novos testes falham pelo motivo esperado (módulo inexistente, `loadError` ausente, retorno `false` em falha de `list()` pós-commit, rascunho órfão mantido e chamadas duplicadas em *double-submit*).

### Passo 2 — GREEN (Implementação mínima para passar todos os testes)

1. Adicionar as 5 chaves i18n em `app/src/presentation/i18n/pt-br.ts`.
2. Atualizar `app/src/presentation/stores/discipline-errors.ts` (`ERROR_CODE_TO_KEY` e `validateDisciplineName` em 4 etapas).
3. Criar `app/src/presentation/lib/disciplines-view-state.ts` com `resolveDisciplinesListViewState` e `shouldShowLoadErrorBanner`.
4. Atualizar `app/src/presentation/stores/disciplines-store.ts` conforme o contrato da seção 2.1:
   - Exportar `DISCIPLINE_CREATE_DRAFT_KEY` e `getDisciplineRenameDraftKey`.
   - Adicionar `loadError: TranslationKey | null` e `clearLoadError: () => void`, mantendo `clearErrors()` limpando apenas `bannerError` e `fieldError`.
   - Atualizar `loadDisciplines` e `setFilter`.
   - Rotear `errors.INVALID_NODE_NAME` e `errors.NODE_NAME_TOO_LONG` para `fieldError` no `catch` de `createDiscipline` e `renameDiscipline`.
   - Adicionar guarda `if (get().isSubmitting) return false;` no topo das 4 mutações.
   - Separar Fase 1 (mutação) e Fase 2 (`clearFormDraft` + `try/catch` do `list()`) nas 4 mutações.
5. Atualizar `app/src/presentation/components/DisciplinesPage.tsx` conforme a seção 2.5 (incluindo `dismissAriaLabel` no `ErrorBanner` de `shouldShowLoadErrorBanner`).
6. Reexecutar os testes filtrados e confirmar verde:
   ```powershell
   cd app; pnpm test -- src/presentation/lib/__tests__/disciplines-view-state.spec.ts src/presentation/stores/__tests__/disciplines-store.spec.ts
   ```

### Passo 3 — REFACTOR e Verificação de Escopo
- Revisar se há lógica repetida de atualização pós-commit na store; se deixar o código mais claro sem abstração excessiva, extrair um helper local interno privado (ex.: `reloadAfterCommit`) recebendo `requestSeq` e `onSuccess`.
- Confirmar ausência de strings hardcoded em JSX, ausência de IDs de spec/issue em código/testes/comentários e ausência de alterações fora do escopo.

---

## 5. Comandos de Verificação

Executar em `app/` ao final da implementação:

```powershell
# 1. Suíte completa de testes Vitest
cd app; pnpm test

# 2. Checagem de tipos TypeScript (nota: app/package.json não possui script "typecheck")
cd app; pnpm exec tsc --noEmit

# 3. Lint estrito (zero warnings)
cd app; pnpm lint
```

> **Nota sobre `pnpm typecheck`:** `app/package.json` atualmente define apenas `dev`, `build` (`tsc && vite build`), `preview`, `lint`, `test` e `tauri`. Portanto, utilize `pnpm exec tsc --noEmit` (ou `pnpm build`, caso deseje validar bundle Vite também). Não adicionar script `typecheck` em `app/package.json` neste escopo para evitar drift fora da issue.

### Verificação Manual de UI (Desktop + Mobile — para PR Artifact)
1. **Estado de erro dedicado em Ativas e Lixeira:** simular falha de `list_disciplines` com lista vazia → verificar que aparece *"Não foi possível carregar as disciplinas"* + botão **"Tentar novamente"** e **não** aparece *"Nenhuma disciplina cadastrada"* nem *"A lixeira está vazia"*. Clicar em **"Tentar novamente"** e confirmar recuperação.
2. **Banner de erro de carga com itens já carregados:** simular falha de `loadDisciplines()` após lista preenchida → itens continuam visíveis com `ErrorBanner` dispensável.
3. **Resiliência pós-commit:** simular falha de `list()` após `create`, `rename`, `trash` (confirmar fechamento do modal, limpeza do rascunho no `localStorage` e exibição do banner `errors.RELOAD_AFTER_MUTATION` na página) e após `restore` (confirmar permanência na aba `Lixeira` + exibição do banner).
4. **Limpeza de rascunho órfão:** editar e cancelar renomeação da disciplina X (gerando `studyapp:draft:v1:discipline:rename:<id>`), mover X para a lixeira e confirmar que a chave foi removida do `localStorage`.
5. **Responsividade:** validar estado de erro dedicado e banner em viewport Desktop (≥1024px) e Mobile (≤640px).

---

## 6. Convenção de Commit Sugerida (em inglês, sem IDs de spec)

```text
fix(ui): separate load error state, handle post-commit reload failures, and clear orphan drafts
```
