# Plano de Implementação TDD — Issue #138 (UI/UX em Disciplinas)

> **Idioma e convenções:** Este plano está em PT-BR, mas **todo código-fonte, testes, nomes de arquivos, identificadores, comentários e mensagens de commit devem ser escritos em inglês**. **Não incluir IDs de spec** (`TP-*`, `TN-*`, `TV-*`, `RF-*`, `K-*`, `UC-*`, `RN-*`, `D-*`, `Q-*`) em código, testes ou commits.

---

## 1. Resumo e Escopo

Implementar as 3 entregas de UI/UX previstas para o módulo de Disciplinas na **Issue #138**:

1. **Tempo restante de retenção na Lixeira:** exibir quantos dias restam para restauração (base de **30 dias** a partir de `trashedAt`) usando helper puro com `Clock` injetável, incluindo tratamento das bordas (`30 dias`, `1 dia`, `0 dias / vencido` e `trashedAt` ausente/inválido).
2. **No-op no formulário de renomeação:** em `DisciplineFormModal.tsx`, manter o botão *"Salvar alterações"* desabilitado quando o nome sanitizado (mesma regra de `NodeName`: `trim`, `NFC`, colapso de espaços internos múltiplos) for exatamente igual (`===`) ao nome atual; alterações apenas de caixa continuam habilitando o envio.
3. **Feedback discreto pós-restauração com atalho "Ver em Ativas":** após `restoreDiscipline()` concluir com sucesso, permanecer na aba `Lixeira`, recarregar a lista e exibir um aviso discreto com o botão **"Ver em Ativas"** (alterna para `"active"`, recarrega e seleciona a disciplina restaurada) e botão de dispensar.

### Pré-condição / Dependência de Execução
- Esta issue assume que a **Issue #137 já foi implementada** (separação entre `loadError` e `bannerError` em `disciplines-store.ts`, e resiliência de recarga pós-commit).
- **Independência em relação à Issue #135:** atualmente `app/src/domain/knowledge/node-name.ts` faz apenas `trim()` + `toLowerCase()` na normalização. Por isso, este plano define um helper puro de sanitização para comparação no formulário (`trim`, `normalize("NFC")`, colapso `/\s+/g` → `" "`) sem modificar o domínio. Quando a Issue #135 for integrada, o helper poderá delegar para a mesma função compartilhada de sanitização se desejado.

### Fora de Escopo
- Alterações no domínio (`app/src/domain/`), casos de uso (`app/src/application/`), adaptadores Tauri/SQLite ou backend Rust.
- Expurgo automático de itens vencidos na lixeira.
- Alteração de `isSameDraft` em `DisciplineFormModal.tsx` (mantém igualdade bruta `a.name === b.name` para preservar rascunho exato ao reabrir).
- Adição de novas dependências em `app/package.json` (`jsdom`, `@testing-library/react`, etc.).

### Ambiente de Testes e Restrição de Dependências
- `app/vitest.config.ts` executa com `environment: "node"` e `include: ["src/**/__tests__/**/*.spec.ts"]`.
- `app/package.json` **não** possui `jsdom` nem `@testing-library/react`. Portanto, toda a lógica nova deve residir em helpers puros e na store Zustand, testados diretamente via `.spec.ts` no Vitest em Node.
- **Não instalar** bibliotecas de DOM/renderização silenciosamente; se testes interativos de JSX forem desejados depois, solicitar aprovação prévia ao Coordinator/usuário.

---

## 2. Contratos de Estado, Helpers e i18n

### 2.1 Helper de retenção na Lixeira (`app/src/presentation/lib/trash-retention.ts`)

Reutilizar a interface `Clock` já existente em `app/src/application/shared` (`{ nowIso(): string }`).

```ts
import type { Clock } from "../../application/shared";

export const TRASH_RETENTION_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type TrashRetentionResult =
  | { readonly status: "remaining"; readonly daysRemaining: number }
  | { readonly status: "expired"; readonly daysRemaining: 0 };

export const SYSTEM_CLOCK: Clock = {
  nowIso: () => new Date().toISOString(),
};

export function calculateTrashRetention(
  trashedAt: string | null,
  clock: Clock = SYSTEM_CLOCK,
): TrashRetentionResult | null {
  // 1. Se trashedAt for null/vazio ou não parseável -> null
  // 2. Se clock.nowIso() não for parseável -> null
  // 3. expiresAtMs = trashedAtMs + TRASH_RETENTION_DAYS * MS_PER_DAY
  // 4. remainingMs = expiresAtMs - nowMs
  // 5. Se remainingMs <= 0 -> { status: "expired", daysRemaining: 0 }
  // 6. Caso contrário -> days = Math.min(TRASH_RETENTION_DAYS, Math.ceil(remainingMs / MS_PER_DAY))
  //    retorna { status: "remaining", daysRemaining: days }
}
```

**Tabela de bordas:**

| Tempo decorrido desde `trashedAt` | `remainingMs` | Retorno | Texto exibido (PT-BR) |
|---|---|---|---|
| `< 0 ms` (relógio atrasado / *skew*) | `> 30 dias` | `{ status: "remaining", daysRemaining: 30 }` | `30 dias restantes` |
| `0 ms` | `30 dias` | `{ status: "remaining", daysRemaining: 30 }` | `30 dias restantes` |
| `1 hora` | `29d 23h` | `{ status: "remaining", daysRemaining: 30 }` | `30 dias restantes` |
| `1 dia` | `29 dias` | `{ status: "remaining", daysRemaining: 29 }` | `29 dias restantes` |
| `29 dias` | `1 dia` | `{ status: "remaining", daysRemaining: 1 }` | `1 dia restante` |
| `29d 23h59m` | `1 min` | `{ status: "remaining", daysRemaining: 1 }` | `1 dia restante` |
| `30 dias` | `0 ms` | `{ status: "expired", daysRemaining: 0 }` | `Prazo encerrado` |
| `31 dias` | `-1 dia` | `{ status: "expired", daysRemaining: 0 }` | `Prazo encerrado` |
| `trashedAt: null` ou inválido | N/A | `null` | omitir selo de retenção (ou `—` no inspetor) |

> **Observação:** usar `Math.ceil` evita exibir `0 dias` enquanto ainda restam horas dentro do último dia. Quando `remainingMs <= 0`, o retorno é `status: "expired"` (`daysRemaining: 0`).

### 2.2 Helper de no-op para renomeação (`app/src/presentation/lib/discipline-rename.ts`)

```ts
export function sanitizeDisciplineNameInput(raw: string): string {
  return raw.trim().normalize("NFC").replace(/\s+/g, " ");
}

export function isRenameNoOp(
  mode: "create" | "rename",
  rawName: string,
  initialName: string,
): boolean {
  if (mode !== "rename") {
    return false;
  }
  return (
    sanitizeDisciplineNameInput(rawName) ===
    sanitizeDisciplineNameInput(initialName)
  );
}
```

**Comportamento:**
- `mode === "create"` → sempre `false` (validação de vazio continua governando).
- `"Física"` vs `"  Física  "` → `true` (botão desabilitado e submit bloqueado).
- `"Direito  Civil"` vs `"Direito Civil"` → `true`.
- `"Fi\u0301sica"` (NFD) vs `"Física"` (NFC) → `true`.
- `"Calculus"` vs `"calculus"` → `false` (mudança apenas de caixa **habilita** o botão e permite submissão).
- `"Física"` vs `"Física I"` → `false`.

### 2.3 Contrato de estado na store (`app/src/presentation/stores/disciplines-store.ts`)

Adicionar à interface `DisciplinesState` (preservando `loadError` e `bannerError` da Issue #137):

```ts
export interface RestoreFeedback {
  readonly disciplineId: string;
  readonly disciplineName: string;
}

// Novos campos em DisciplinesState:
readonly restoreFeedback: RestoreFeedback | null;
readonly dismissRestoreFeedback: () => void;
readonly viewRestoredInActive: () => Promise<void>;
```

**Regras de transição:**
- **Estado inicial:** `restoreFeedback: null`.
- **`restoreDiscipline(disciplineId)`:**
  - Limpar `restoreFeedback: null` ao iniciar nova tentativa de restauração (evita exibir confirmação antiga se a nova tentativa falhar).
  - Capturar `const restored = await useCases.restore({ disciplineId })`.
  - Após `restore()` commitar com sucesso, gravar `restoreFeedback: { disciplineId: restored.id, disciplineName: restored.name }` (usando os dados retornados pelo caso de uso como fonte da verdade).
  - **Permanecer** na aba atual (`Lixeira`) e recarregar a lista via `useCases.list({ status: get().filter })`, atualizando `selectedId` com `pickSelectedId(items, state.selectedId)` (seleciona o próximo item disponível ou `null`).
  - Se `list()` falhar após o commit (resiliência da Issue #137): manter na aba `Lixeira`, exibir `bannerError` de recarga e **preservar** `restoreFeedback` para que o usuário ainda possa usar **"Ver em Ativas"**.
  - Se `restore()` falhar (antes do commit): não preencher `restoreFeedback`; registrar erro em `bannerError`.
- **`dismissRestoreFeedback()`:** define `{ restoreFeedback: null }`.
- **`setFilter(filter)`:** quando `filter === "active"`, limpar `restoreFeedback: null` (o atalho deixa de fazer sentido se o usuário já navegou para `Ativas`).
- **`createDiscipline(rawName)`:** após `useCases.create(...)` commitar com sucesso (e alternar/recarregar `filter: "active"`), limpar `restoreFeedback: null` para não manter o atalho *"Ver em Ativas"* visível quando a própria criação já levou o usuário à aba `Ativas` (inclusive quando acionada a partir da `Lixeira`).
- **`viewRestoredInActive()`:**
  - Se `get().restoreFeedback` for `null`, retornar imediatamente sem chamar `useCases.list`.
  - Capturar `targetId = feedback.disciplineId` e `requestSeq = ++loadSeq`.
  - Limpar imediatamente `restoreFeedback: null`, `items: []`, `filter: "active"`, `selectedId: null`, `fieldError: null`, `loadError: null`, `isLoading: true`.
  - Chamar `useCases.list({ status: "active" })`.
  - Se `requestSeq !== loadSeq`, descartar resposta (proteção contra *race condition*).
  - Em sucesso: atualizar `items`, `filter: "active"`, `selectedId: pickSelectedId(items, targetId)`, `isLoading: false` e **limpar `bannerError: null` quando `state.bannerError === "errors.RELOAD_AFTER_MUTATION"`** (preservando eventuais outros erros de mutação, em paridade com `loadDisciplines()` da Issue #137).
  - Em falha: `set({ isLoading: false, loadError: mapDisciplineErrorToKey(error) })` (compatível com o estado de erro dedicado da Issue #137).
  - *Dica de implementação:* extrair helper interno `runLoad(targetFilter, preferredSelectedId?)` dentro de `createDisciplinesStore` para evitar duplicação da lógica de `loadSeq`, `loadError` e limpeza de `"errors.RELOAD_AFTER_MUTATION"` entre `loadDisciplines` e `viewRestoredInActive`.

### 2.4 Chaves i18n (`app/src/presentation/i18n/pt-br.ts`)

| Chave | Ação | Valor PT-BR |
|---|---|---|
| `disciplines.form.submitRename` | **Atualizar** (estava `"Salvar nome"`) | `"Salvar alterações"` |
| `disciplines.meta.retention` | **Adicionar** | `"Retenção"` |
| `disciplines.retention.daysRemaining` | **Adicionar** | `"{count} dias restantes"` |
| `disciplines.retention.oneDayRemaining` | **Adicionar** | `"1 dia restante"` |
| `disciplines.retention.expired` | **Adicionar** | `"Prazo encerrado"` |
| `disciplines.restoreFeedback.message` | **Adicionar** | `'Disciplina "{name}" restaurada.'` |
| `disciplines.restoreFeedback.viewInActive` | **Adicionar** | `"Ver em Ativas"` |
| `disciplines.restoreFeedback.dismissAria` | **Adicionar** | `"Dispensar aviso de restauração"` |

> O helper `t(key, params)` em `app/src/presentation/i18n/t.ts` já suporta interpolação `{count}` e `{name}`.

### 2.5 Visual e Acessibilidade (`DisciplinesPage.tsx`)
- **Retenção na Lixeira:**
  - Propriedade opcional `readonly clock?: Clock` em `DisciplinesPageProps` (default `SYSTEM_CLOCK`), mantendo `app/src/App.tsx` inalterado.
  - Exibir na linha do item `trashed` na lista (junto à data `Enviada em: <data>`) separado por `·` quando `calculateTrashRetention(item.trashedAt, clock)` não for `null` (ex.: `Enviada em: 20/12/2026 10:00 · 22 dias restantes`).
  - Exibir campo `Retenção` no grid de metadados do inspetor quando `selectedDiscipline.status === "trashed"`.
  - Se `status === "expired"`, aplicar classe semântica `text-danger` para destacar prazo encerrado.
- **Aviso discreto pós-restauração:**
  - Renderizar abaixo de `bannerError` e acima das abas (ou imediatamente acima do container *Master-Detail*), apenas quando `restoreFeedback !== null`.
  - Usar tokens existentes da identidade Editorial Suíça (`bg-accent-structural-tint`, `border-border-hairline`, `border-l-[length:var(--bar-width)]`, `border-l-accent-structural`, `rounded-sm`), seguindo o mesmo padrão visual do callout *"Rascunho restaurado"* de `DisciplineFormModal.tsx`.
  - Atributos de acessibilidade: `role="status"` e `aria-live="polite"`.
  - Ação primária discreta: `<button type="button">` com texto `t("disciplines.restoreFeedback.viewInActive")` (`disabled={isSubmitting}`), acionando `void viewRestoredInActive()`, usando classes de contraste WCAG sobre `bg-accent-structural-tint`: `text-text-secondary hover:text-text-primary underline underline-offset-2` (ou `text-text-primary`, seguindo `DisciplineFormModal.tsx:150`) — **não** usar `text-accent-structural` sobre `bg-accent-structural-tint`.
  - Ação de dispensar: `<button type="button">` com `<CloseIcon size={14} />` e `aria-label={t("disciplines.restoreFeedback.dismissAria")}`, acionando `dismissRestoreFeedback()`.

---

## 3. Arquivos Alterados / Criados

| Arquivo | Ação | Responsabilidade |
|---|---|---|
| `app/src/presentation/lib/trash-retention.ts` | Criar | Helper puro `calculateTrashRetention`, `TRASH_RETENTION_DAYS`, `SYSTEM_CLOCK` |
| `app/src/presentation/lib/__tests__/trash-retention.spec.ts` | Criar | Testes unitários do cálculo de retenção e bordas |
| `app/src/presentation/lib/discipline-rename.ts` | Criar | Helpers puros `sanitizeDisciplineNameInput` e `isRenameNoOp` |
| `app/src/presentation/lib/__tests__/discipline-rename.spec.ts` | Criar | Testes unitários de sanitização `NFC`/espaços/caixa para no-op |
| `app/src/presentation/i18n/pt-br.ts` | Editar | Atualizar `submitRename` e adicionar chaves de retenção e feedback pós-restauração |
| `app/src/presentation/stores/disciplines-store.ts` | Editar | `RestoreFeedback`, `restoreFeedback`, `dismissRestoreFeedback`, `viewRestoredInActive` (com limpeza de `RELOAD_AFTER_MUTATION`), ajuste em `restoreDiscipline`, limpeza em `setFilter("active")` e `createDiscipline` |
| `app/src/presentation/stores/__tests__/disciplines-store.spec.ts` | Editar | Testes de `restoreFeedback`, `dismissRestoreFeedback`, `viewRestoredInActive`, *race condition*, fallback de seleção e falha pós-commit |
| `app/src/presentation/components/DisciplineFormModal.tsx` | Editar | Integrar `isRenameNoOp` na desabilitação do botão e no guard de `handleFormSubmit` |
| `app/src/presentation/components/DisciplinesPage.tsx` | Editar | Prop opcional `clock`, renderização da retenção na lista e no inspetor, banner discreto pós-restauração com **"Ver em Ativas"** e dispensar |

---

## 4. Passos TDD (RED → GREEN)

Seguir estritamente o ciclo RED → GREEN em cada bloco. Nenhum teste ou código deve conter IDs de spec.

### Passo 1 — Retenção na Lixeira (`trash-retention`)
1. **RED:** criar `app/src/presentation/lib/__tests__/trash-retention.spec.ts` cobrindo:
   - `returns 30 days remaining when trashed at current instant`
   - `returns 30 days remaining when clock is slightly behind trashedAt`
   - `returns 30 days remaining when trashed 1 hour ago`
   - `returns 29 days remaining when trashed 1 day ago`
   - `returns 1 day remaining when exactly 24 hours remain`
   - `returns 1 day remaining when less than 24 hours remain`
   - `returns expired with 0 days remaining at the exact 30-day boundary`
   - `returns expired with 0 days remaining after 30 days have passed`
   - `returns null for null, empty, or invalid trashedAt timestamps`
   - `returns null when clock returns an invalid ISO timestamp`
2. Confirmar falha ao rodar `pnpm test`.
3. **GREEN:** criar `app/src/presentation/lib/trash-retention.ts` com o mínimo necessário para passar todos os casos.
4. Reexecutar `pnpm test` e confirmar verde.

### Passo 2 — No-op no formulário de renomeação (`discipline-rename`)
1. **RED:** criar `app/src/presentation/lib/__tests__/discipline-rename.spec.ts` cobrindo:
   - `trims, normalizes to NFC, and collapses internal whitespace`
   - `returns false in create mode even when input matches initial name`
   - `returns true in rename mode when input equals initial name exactly`
   - `returns true in rename mode when difference is only outer or repeated internal whitespace`
   - `returns true in rename mode when difference is only Unicode NFC vs NFD normalization`
   - `returns false in rename mode when only letter casing changes`
   - `returns false in rename mode when name content changes`
2. Confirmar falha ao rodar `pnpm test`.
3. **GREEN:** criar `app/src/presentation/lib/discipline-rename.ts`.
4. Reexecutar `pnpm test` e confirmar verde.

### Passo 3 — Feedback pós-restauração na store (`disciplines-store`)
1. **RED:** adicionar testes em `app/src/presentation/stores/__tests__/disciplines-store.spec.ts` cobrindo:
   - `sets restoreFeedback from restored DTO and keeps trashed filter after restore`
   - `selects the next trashed item or null after restoring from trash`
   - `preserves restoreFeedback and sets reload error when list fails after restore commits`
   - `clears previous restoreFeedback and does not set new feedback when restore fails`
   - `dismissRestoreFeedback clears restoreFeedback`
   - `clears restoreFeedback when manually switching filter to active`
   - `clears restoreFeedback when createDiscipline commits and switches to active from trashed tab`
   - `viewRestoredInActive is a no-op when restoreFeedback is null`
   - `viewRestoredInActive switches to active, reloads list, selects restored discipline, and clears restoreFeedback`
   - `viewRestoredInActive clears RELOAD_AFTER_MUTATION bannerError on successful reload while preserving other mutation errors`
   - `viewRestoredInActive falls back to first active item when restored discipline is no longer returned`
   - `viewRestoredInActive discards stale response if another filter change occurs in flight`
   - `viewRestoredInActive records loadError when loading active list fails`
2. Confirmar falha ao rodar `pnpm test`.
3. **GREEN:** atualizar `app/src/presentation/stores/disciplines-store.ts` adicionando `RestoreFeedback`, `restoreFeedback`, `dismissRestoreFeedback`, `viewRestoredInActive`, ajuste em `restoreDiscipline` e limpeza em `setFilter("active")`.
4. Reexecutar `pnpm test` e confirmar verde.

### Passo 4 — i18n, `DisciplineFormModal.tsx` e `DisciplinesPage.tsx`
1. Atualizar `app/src/presentation/i18n/pt-br.ts`:
   - Alterar `disciplines.form.submitRename` para `"Salvar alterações"`.
   - Adicionar `disciplines.meta.retention`, `disciplines.retention.{daysRemaining,oneDayRemaining,expired}` e `disciplines.restoreFeedback.{message,viewInActive,dismissAria}`.
2. Atualizar `app/src/presentation/components/DisciplineFormModal.tsx`:
   - Calcular `const renameNoOp = isRenameNoOp(mode, name, initialName);`.
   - Bloquear submit (`handleFormSubmit`) e desabilitar botão de submit quando `trimmedEmpty || renameNoOp || isSubmitting`.
3. Atualizar `app/src/presentation/components/DisciplinesPage.tsx`:
   - Aceitar prop opcional `readonly clock?: Clock`.
   - Criar helper local `formatTrashRetentionLabel(retention: TrashRetentionResult): string` mapeando para as chaves i18n (`daysRemaining`, `oneDayRemaining`, `expired`).
   - Exibir retenção nos itens `trashed` da lista e no inspetor (com destaque `text-danger` quando `status === "expired"`).
   - Assinar `restoreFeedback`, `dismissRestoreFeedback` e `viewRestoredInActive` da store e renderizar o banner discreto (`role="status"`, `aria-live="polite"`) com botão **"Ver em Ativas"** e botão de dispensar.

### Passo 5 — Auditoria de Escopo e Limpeza
- Verificar via `git diff` que:
  - Nenhuma alteração foi feita fora dos arquivos listados na seção 3.
  - Nenhum ID de spec aparece em código, testes ou commits.
  - Todos os identificadores e testes estão em inglês; textos visíveis ao usuário estão 100% em i18n PT-BR.

---

## 5. Comandos de Verificação

Executar dentro de `app/`:

```powershell
cd app
pnpm test
pnpm exec tsc --noEmit
pnpm lint
```

> **Nota sobre `typecheck`:** `app/package.json` atualmente não define script `"typecheck"` (apenas `"build": "tsc && vite build"`). Usar `pnpm exec tsc --noEmit` (ou `pnpm build` se quiser validar também o bundle Vite).

Critério de aprovação:
- Todos os testes Vitest passando (`0 failed`).
- `tsc --noEmit` sem erros (`strict: true`, `noUnusedLocals: true`, `noUnusedParameters: true`).
- `eslint . --max-warnings=0` com exit code `0`.

---

## 6. Commit Sugerido (após aprovação do revisor)

```text
feat(disciplines): add trash retention, rename no-op guard, and restore shortcut
```
