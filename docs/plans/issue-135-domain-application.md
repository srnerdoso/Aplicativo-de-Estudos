# Plano TDD — Issue #135: Endurecimento de Domínio, Aplicação e Repositório TS de Disciplinas

> **Issue:** #135 — `[TECH DEBT]: Endurecer validações, ordenação PT-BR, no-op e testes no domínio/aplicação TS de Disciplinas`
> **Escopo:** Camadas `domain/knowledge`, `application/knowledge` e `infrastructure/knowledge` (testes de reidratação/repositório).
> **Idioma:** Este plano está em PT-BR. **Código, testes, identificadores e mensagens de commit devem ser escritos em inglês**, sem citar IDs de spec (`TP-*`, `TN-*`, `TV-*`, `RF-*`, `K-*`, `RN-*`, `UC-*`, `D-*`) em código, testes ou commits.

---

## 1. Resumo e Escopo

Este plano implementa o endurecimento das regras de domínio e aplicação TypeScript de **Disciplinas** e fecha as lacunas de testes mapeadas nas cinco specs aprovadas (`criar.md`, `listar.md`, `renomear.md`, `mover-para-lixeira.md`, `restaurar.md`), mantendo paridade exata com o backend Rust (**Issue #136**).

### Dentro do escopo (#135)
1. **`NodeName` e `normalizeNodeName`** ([node-name.ts](../../app/src/domain/knowledge/node-name.ts)):
   - Rejeitar caracteres de controle e invisíveis/formato antes do `trim()` (`INVALID_NODE_NAME`).
   - Aplicar `trim()`, `normalize("NFC")` e colapso de espaços internos múltiplos (`/\s+/g` → `" "`).
   - Rejeitar vazio após sanitização (`EMPTY_NODE_NAME`).
   - Rejeitar comprimento acima de **120 code points Unicode** (`[...value].length > 120` → `NODE_NAME_TOO_LONG`).
2. **Novos códigos de erro de domínio** ([knowledge-errors.ts](../../app/src/domain/knowledge/knowledge-errors.ts)):
   - Adicionar `"INVALID_NODE_NAME"` e `"NODE_NAME_TOO_LONG"` a `KNOWLEDGE_ERROR_CODES`.
3. **Validação estrita de `trashedAt` ISO-8601 com timezone** ([lifecycle-state.ts](../../app/src/domain/knowledge/lifecycle-state.ts)):
   - Exigir formato ISO-8601 válido e data/hora/offset de calendário reais com timezone obrigatório (`Z` ou `±HH:MM`); caso contrário, lançar `INVALID_TRASH_TIMESTAMP`.
4. **No-op em renomeação com mesmo nome exato** ([Discipline.ts](../../app/src/domain/knowledge/Discipline.ts) e [rename-discipline.ts](../../app/src/application/knowledge/rename-discipline.ts)):
   - Se o nome sanitizado for estritamente igual (`===`) ao atual, não gravar, não checar unicidade desnecessariamente e não emitir `discipline.renamed`.
   - Mudança apenas de caixa (ex.: `"Calculus"` → `"calculus"`) continua sendo alteração real.
5. **Ordenação determinística PT-BR em `listDisciplines`** ([list-disciplines.ts](../../app/src/application/knowledge/list-disciplines.ts)):
   - `active`: `Intl.Collator("pt-BR")` + desempate lexicográfico por `id`.
   - `trashed`: `trashedAt DESC` (por instante UTC via `Date.parse`) + `Intl.Collator("pt-BR")` + desempate lexicográfico por `id`.
   - Sem mutar o array retornado pelo repositório e sem efeitos colaterais.
6. **Cobertura completa de lacunas de testes TS** (domínio, política, casos de uso e repositório Tauri).

### Fora do escopo (#135) — Mapeado explicitamente
- **Backend Rust (`discipline_store.rs`, `commands/disciplines.rs`):** pertence à **Issue #136** (paridade de `NodeName`, `NFC`, `no-op`, validação de `status` e `trashedAt`, testes SQLite).
- **Resiliência pós-commit, estado de erro dedicado e limpeza de rascunho órfão na UI:** pertence à **Issue #137**.
- **Retenção de 30 dias na Lixeira, botão de no-op no formulário e feedback pós-restauração:** pertence à **Issue #138**.
- **Mapeamento dos novos códigos de erro na UI (`error-mapper` + `i18n` + `store`):** **explicitamente fora de #135** para evitar conflito de merge paralelo com **#137** e **#138**, que editam `disciplines-store.ts` e `pt-br.ts`.
  - [tauri-discipline-ipc.ts](../../app/src/infrastructure/knowledge/tauri-discipline-ipc.ts) **já absorve automaticamente** `INVALID_NODE_NAME` e `NODE_NAME_TOO_LONG` via `new Set<string>(KNOWLEDGE_ERROR_CODES)`.
  - Enquanto a UI não mapear esses códigos, `mapDisciplineErrorToKey` em [discipline-errors.ts](../../app/src/presentation/stores/discipline-errors.ts) faz fallback seguro para `"errors.GENERIC"` (sem quebra em runtime).
  - **Contrato de follow-up (para #137 ou PR UI pós-#137):**
    1. [discipline-errors.ts](../../app/src/presentation/stores/discipline-errors.ts): mapear `INVALID_NODE_NAME` e `NODE_NAME_TOO_LONG` em `ERROR_CODE_TO_KEY` e alinhar `validateDisciplineName` às regras de `NodeName`.
    2. [pt-br.ts](../../app/src/presentation/i18n/pt-br.ts): adicionar chaves `errors.INVALID_NODE_NAME` e `errors.NODE_NAME_TOO_LONG`.
    3. [disciplines-store.ts](../../app/src/presentation/stores/disciplines-store.ts): incluir as duas novas chaves na checagem de `fieldError` inline em `createDiscipline` e `renameDiscipline`.

---

## 2. Contratos e Arquivos Alterados

### Mini-contrato compartilhado (#135 ↔ #136)

| Regra | Ordem / Especificação Exata | Erro Semântico |
|---|---|---|
| `NodeName` passo 1 | Rejeitar no `raw` (antes de `trim()`) qualquer caractere em `/[\p{Cc}\p{Cf}\u2800]/u` (`\p{Cc}` = controle `U+0000–U+001F`/`U+007F–U+009F`, `\p{Cf}` = invisíveis/formato, `\u2800` = Braille Blank) | `INVALID_NODE_NAME` |
| `NodeName` passo 2 | `raw.trim().normalize("NFC").replace(/\s+/g, " ")` | — |
| `NodeName` passo 3 | Se `sanitized.length === 0` | `EMPTY_NODE_NAME` |
| `NodeName` passo 4 | Se `[...sanitized].length > 120` (code points Unicode, paridade com `chars().count()` em Rust) | `NODE_NAME_TOO_LONG` |
| `trashedAt` | ISO-8601 completo com timezone obrigatório (`Z` ou `±HH:MM`), parseável e com data/hora/offset de calendário válidos (sem rollover tipo `2026-02-30`) | `INVALID_TRASH_TIMESTAMP` |
| `rename` no-op | `current.value === next.value` → retorna sem escrita, sem rotação de sync e sem evento; diferença apenas de caixa é alteração real | — |
| `listDisciplines` | `active`: `Intl.Collator("pt-BR")` → `id ASC`; `trashed`: `trashedAt DESC` (UTC ms) → `Intl.Collator("pt-BR")` → `id ASC` | — |

> **Observação sobre lint:** Usar `\p{Cc}` na regex Unicode `/[\p{Cc}\p{Cf}\u2800]/u` cobre exatamente os mesmos caracteres de controle (`U+0000–U+001F` e `U+007F–U+009F`) sem acionar `no-control-regex` no ESLint (zero `eslint-disable`).

> **Observação sobre `normalizeNodeName`:** Atualizar `normalizeNodeName(raw)` para `raw.trim().normalize("NFC").replace(/\s+/g, " ").toLowerCase()` garante que `tauri-discipline-repository.ts` (`existsActiveByNormalizedName`) concorde automaticamente com `NodeName.normalized` para nomes com espaços múltiplos ou em forma NFD.

### Arquivos de produção
- [app/src/domain/knowledge/knowledge-errors.ts](../../app/src/domain/knowledge/knowledge-errors.ts) — adicionar `"INVALID_NODE_NAME"` e `"NODE_NAME_TOO_LONG"`.
- [app/src/domain/knowledge/node-name.ts](../../app/src/domain/knowledge/node-name.ts) — exportar `MAX_NODE_NAME_LENGTH = 120`, atualizar `normalizeNodeName` e endurecer `NodeName.create`.
- [app/src/domain/knowledge/index.ts](../../app/src/domain/knowledge/index.ts) — reexportar `MAX_NODE_NAME_LENGTH` (facilita reuso futuro pela UI sem duplicar constante).
- [app/src/domain/knowledge/lifecycle-state.ts](../../app/src/domain/knowledge/lifecycle-state.ts) — adicionar validação estrita `isValidIso8601WithTimezone` em `createTrashedState`.
- [app/src/domain/knowledge/Discipline.ts](../../app/src/domain/knowledge/Discipline.ts) — no-op em `rename(name)` quando `this._name.value === name.value`.
- [app/src/application/knowledge/rename-discipline.ts](../../app/src/application/knowledge/rename-discipline.ts) — short-circuit de no-op antes de `existsActiveByNormalizedName` e `save`, publicando eventos apenas quando `events.length > 0`.
- [app/src/application/knowledge/list-disciplines.ts](../../app/src/application/knowledge/list-disciplines.ts) — ordenação PT-BR para `active` e `trashedAt DESC` + PT-BR + `id` para `trashed`.

> **Sem alterações de produção necessárias em:** [tauri-discipline-repository.ts](../../app/src/infrastructure/knowledge/tauri-discipline-repository.ts) e [tauri-discipline-ipc.ts](../../app/src/infrastructure/knowledge/tauri-discipline-ipc.ts) — ambos já herdam `KNOWLEDGE_ERROR_CODES`, `normalizeNodeName`, `createTrashedState` e `TrashBatchId.create` do domínio.

### Arquivos de teste
- [app/src/domain/knowledge/__tests__/Discipline.spec.ts](../../app/src/domain/knowledge/__tests__/Discipline.spec.ts)
- [app/src/domain/knowledge/__tests__/knowledge-hierarchy-policy.spec.ts](../../app/src/domain/knowledge/__tests__/knowledge-hierarchy-policy.spec.ts)
- [app/src/application/knowledge/__tests__/discipline-use-cases.spec.ts](../../app/src/application/knowledge/__tests__/discipline-use-cases.spec.ts)
- **Novo:** `app/src/infrastructure/knowledge/__tests__/tauri-discipline-repository.spec.ts`

---

## 3. Passos TDD (RED → GREEN)

Seguir estritamente o ciclo **RED → GREEN** em cada etapa. Todos os nomes de `describe`/`it`, helpers e mensagens devem estar em **inglês** e **sem IDs de spec**.

### Etapa 1 — `knowledge-errors.ts` e `NodeName` (`node-name.ts`)

#### RED (escrever/expandir testes antes de editar produção)
Em [Discipline.spec.ts](../../app/src/domain/knowledge/__tests__/Discipline.spec.ts):
1. `rejects control and invisible format characters before trimming`
   - Testar `\n`, `\t`, `\r`, `\u0000`, `\u007F`, `\u0085`, `\u200B`, `\u200E`, `\u202A`, `\u2060`, `\uFEFF`, `\u2800` (tanto isolados quanto misturados em nome válido como `"  \tMath  "` ou `"Bio\u200Blogy"`).
   - Esperado: `KnowledgeDomainError` com `code === "INVALID_NODE_NAME"`.
2. `normalizes to NFC and collapses multiple internal whitespace characters`
   - Entrada `"  Direito   Civil  "` → `value === "Direito Civil"`, `normalized === "direito civil"`.
   - Entradas `"Matemática"` (NFC) e `"Matema\u0301tica"` (NFD) → ambas produzem o mesmo `value` NFC e `equalsIgnoreCase(...) === true`.
   - Acentos distintos (`"História"` vs `"Historia"`) continuam distintos (`equalsIgnoreCase(...) === false`).
3. `rejects empty or whitespace-only names after sanitization`
   - Garantir que `""` e `"   "` continuam lançando `EMPTY_NODE_NAME` (após checar controle/invisíveis).
4. `enforces maximum length of 120 Unicode code points`
   - String com 120 caracteres ASCII → aceita.
   - String com 121 caracteres ASCII → lança `NODE_NAME_TOO_LONG`.
   - String com 120 code points contendo caractere astral (ex.: `"a".repeat(119) + "📚"`) → aceita (comprimento UTF-16 é 121, mas `[...value].length === 120`).
   - String NFD que colapsa para ≤ 120 code points em NFC (ex.: `"e\u0301".repeat(120)`) → aceita (comprimento é medido **após** `normalize("NFC")`).
   - String com espaços extras nas bordas ou internos que colapsam para ≤ 120 code points → aceita (comprimento é medido **após** sanitização).
   - String sanitizada com 121 code points → lança `NODE_NAME_TOO_LONG`.
5. `normalizeNodeName collapses internal whitespace and normalizes NFC`
   - `normalizeNodeName("  Matema\u0301tica   Aplicada  ")` === `"matemática aplicada"`.

Em [knowledge-hierarchy-policy.spec.ts](../../app/src/domain/knowledge/__tests__/knowledge-hierarchy-policy.spec.ts):
6. `treats NFC and NFD forms and collapsed whitespace as duplicates among active disciplines`
   - `"Matemática"` vs `"Matema\u0301tica"` → `DUPLICATE_DISCIPLINE_NAME`.
   - `"Direito Civil"` vs `"Direito   Civil"` → `DUPLICATE_DISCIPLINE_NAME`.

#### GREEN
- Em [knowledge-errors.ts](../../app/src/domain/knowledge/knowledge-errors.ts): adicionar `"INVALID_NODE_NAME"` e `"NODE_NAME_TOO_LONG"` a `KNOWLEDGE_ERROR_CODES`.
- Em [node-name.ts](../../app/src/domain/knowledge/node-name.ts):
  - Exportar `MAX_NODE_NAME_LENGTH = 120`.
  - Definir `DISALLOWED_NODE_NAME_CHARS = /[\p{Cc}\p{Cf}\u2800]/u`.
  - Atualizar `normalizeNodeName(raw)` para `raw.trim().normalize("NFC").replace(/\s+/g, " ").toLowerCase()`.
  - Em `NodeName.create(raw)`:
    1. Testar `DISALLOWED_NODE_NAME_CHARS.test(raw)` → `INVALID_NODE_NAME`.
    2. `const sanitized = raw.trim().normalize("NFC").replace(/\s+/g, " ");`.
    3. Se `sanitized.length === 0` → `EMPTY_NODE_NAME`.
    4. Se `[...sanitized].length > MAX_NODE_NAME_LENGTH` → `NODE_NAME_TOO_LONG`.
    5. Retornar `new NodeName(sanitized)`.
- Reexportar `MAX_NODE_NAME_LENGTH` em [index.ts](../../app/src/domain/knowledge/index.ts).

---

### Etapa 2 — Validação ISO-8601 estrita de `trashedAt` (`lifecycle-state.ts`)

#### RED
Em [Discipline.spec.ts](../../app/src/domain/knowledge/__tests__/Discipline.spec.ts):
1. `accepts valid ISO-8601 trash timestamps with timezone`
   - `"2026-12-23T12:00:00Z"`, `"2026-12-23T12:00:00.123Z"`, `"2026-12-23T12:00:00.123456789+00:00"`, `"2026-12-23T09:00:00-03:00"`, `"  2026-12-23T12:00:00Z  "` (armazenado com `trim()`).
2. `rejects malformed, timezone-less, or calendar-invalid trash timestamps`
   - `""`, `"   "`, `"not-a-date"`, `"2026-12-23"`, `"2026-12-23T12:00:00"` (sem timezone), `"2026-12-23T12:00:00z"` (minúsculo), `"2026-02-30T12:00:00Z"` (data inexistente / rollover), `"2026-13-01T00:00:00Z"`, `"2026-12-23T25:00:00Z"`, `"2026-12-23T12:00:00+24:00"`, `"2026-12-23T12:00:00+03:60"`.
   - Esperado: `KnowledgeDomainError` com `code === "INVALID_TRASH_TIMESTAMP"`.

#### GREEN
- Em [lifecycle-state.ts](../../app/src/domain/knowledge/lifecycle-state.ts):
  - Validar `trimmed` contra regex `/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:Z|([+-])(\d{2}):(\d{2}))$/`.
  - Validar limites numéricos: `hour <= 23`, `minute <= 59`, `second <= 59`, e quando houver offset, `offsetHour <= 23` e `offsetMinute <= 59`.
  - Validar data de calendário real via `new Date(Date.UTC(year, month - 1, day, hour, minute, second))`, conferindo `getUTCFullYear() === year`, `getUTCMonth() === month - 1` e `getUTCDate() === day`.
  - Validar `!Number.isNaN(Date.parse(trimmed))`.
  - Se qualquer checagem falhar, lançar `KnowledgeDomainError("INVALID_TRASH_TIMESTAMP", "Trash timestamp must be a valid ISO-8601 timestamp with timezone.")`.

---

### Etapa 3 — No-op em `Discipline.rename` e `renameDiscipline`

#### RED
Em [Discipline.spec.ts](../../app/src/domain/knowledge/__tests__/Discipline.spec.ts):
1. `treats renaming to the exact same sanitized name as a no-op`
   - `discipline.rename(NodeName.create("  Math  "))` em disciplina `"Math"` → não altera `name` e `pullDomainEvents()` retorna `[]`.
   - `discipline.rename(NodeName.create("math"))` → altera `name` para `"math"` e emite `discipline.renamed` com `previousName: "Math"`, `newName: "math"`.

Em [discipline-use-cases.spec.ts](../../app/src/application/knowledge/__tests__/discipline-use-cases.spec.ts):
2. `skips persistence, uniqueness check, and event publication when renaming to the exact same sanitized name`
   - Spy em `repository.save` e `repository.existsActiveByNormalizedName` e listener em `discipline.renamed`.
   - Testar com espaços extras (`"Física"` → `"  Física  "`), forma NFD (`"Física"` → `"Fi\u0301sica"`) e espaços internos múltiplos (`"Direito Civil"` → `"Direito   Civil"`).
   - Esperado: DTO retornado inalterado, `save` não chamado (0 vezes), `existsActiveByNormalizedName` não chamado (0 vezes) e 0 eventos `discipline.renamed` publicados.
   - Garantir que mudança apenas de caixa (`"Calculus"` → `"calculus"`) continua salvando e emitindo `discipline.renamed`.

#### GREEN
- Em [Discipline.ts](../../app/src/domain/knowledge/Discipline.ts): retornar imediatamente em `rename(name)` se `this._name.value === name.value`.
- Em [rename-discipline.ts](../../app/src/application/knowledge/rename-discipline.ts):
  - Após checar existência e `isActiveState(discipline.lifecycle)`, verificar `if (discipline.name.value === newName.value) { return { dto: toDisciplineDto(discipline), events: [] }; }`.
  - Após o `transaction.execute`, chamar `await deps.eventBus.publishAll(events)` somente se `events.length > 0`.

---

### Etapa 4 — Ordenação PT-BR em `listDisciplines`

#### RED
Em [discipline-use-cases.spec.ts](../../app/src/application/knowledge/__tests__/discipline-use-cases.spec.ts):
1. `sorts active disciplines with pt-BR collation and deterministic id tie-breaker`
   - Inserir fora de ordem: `"Zootecnia"`, `"Ética"`, `"Física"`, `"Biologia"`, `"Álgebra"`, e duas entradas iguais em caixa diferente ou equivalentes com IDs `"d-b"` e `"d-a"` (ou mock retornando na ordem inversa).
   - Esperado: `["Álgebra", "Biologia", "Ética", "Física", "Zootecnia"]` e desempate determinístico por `id` crescente.
2. `sorts trashed disciplines by trashedAt descending, then pt-BR name, then id`
   - Incluir timestamps com offsets diferentes representando instantes UTC distintos (ex.: `"2026-12-23T12:00:00Z"` vs `"2026-12-23T10:00:00-03:00"` = `13:00:00Z`, este último deve vir **primeiro**).
   - Incluir dois itens com o mesmo instante UTC (`"2026-12-23T10:00:00Z"`) e nomes `"Ética"` e `"Biologia"` → `"Biologia"` antes de `"Ética"`.
   - Incluir dois itens com mesmo instante UTC e mesmo nome, IDs `"id-2"` e `"id-1"` → `"id-1"` antes de `"id-2"`.
3. `performs pure read on list without publishing events or mutating repository output`
   - Verificar que nenhum evento é emitido no `EventBus` e nenhuma escrita (`save`) ou chamada de transação é disparada, e que o array original retornado pelo repositório não sofre mutação de ordem.

#### GREEN
- Em [list-disciplines.ts](../../app/src/application/knowledge/list-disciplines.ts):
  - Instanciar `const ptBrCollator = new Intl.Collator("pt-BR");` no módulo.
  - Criar comparador `compareIds(a, b)` lexicográfico puro (`<` / `>`).
  - Criar `compareActive(a, b)`: `ptBrCollator.compare(a.name.value, b.name.value) || compareIds(a.id.value, b.id.value)`.
  - Criar `compareTrashed(a, b)`: comparar `Date.parse(trashedAt)` em ordem decrescente (`bMs - aMs`); em empate, delegar para `compareActive(a, b)`.
  - Ordenar cópia (`[...disciplines].sort(comparator)`) e mapear com `toDisciplineDto`.

---

### Etapa 5 — Lacunas restantes de casos de uso e repositório Tauri

#### RED (verificação/adição de testes; nenhuma alteração extra de produção esperada)
Em [discipline-use-cases.spec.ts](../../app/src/application/knowledge/__tests__/discipline-use-cases.spec.ts):
1. `rejects duplicate active names across Unicode NFC and NFD forms on create` → `DUPLICATE_DISCIPLINE_NAME`, 0 eventos novos.
2. `rejects duplicate active names after collapsing internal whitespace on create` → `DUPLICATE_DISCIPLINE_NAME`.
3. `allows renaming an active discipline to a name currently used by a trashed discipline` → sucesso e `discipline.renamed` emitido.
4. `rejects rename on Unicode NFC/NFD collision and after collapsing internal whitespace` → `DUPLICATE_DISCIPLINE_NAME`.
5. `rejects renaming a trashed discipline without saving or publishing events` → `DISCIPLINE_NOT_ACTIVE`.
6. `rolls back and emits zero events when persistence fails during rename` → rollback incrementado, nome original preservado, 0 eventos.
7. `allows multiple trashed disciplines with distinct ids to coexist with the same name` → ambas `trashed` com `trashedAt` e `trashBatchId` próprios.
8. `rejects trashing an already trashed discipline while preserving original batch id and timestamp` → `INVALID_LIFECYCLE_TRANSITION`, sem `save`, 0 eventos.
9. `rejects trashing when clock returns an invalid ISO-8601 timestamp` → `INVALID_TRASH_TIMESTAMP`, sem `save`, 0 eventos.
10. `publishes discipline.trashed strictly after commit and emits zero events on rollback` → ordem pós-commit validada e rollback sem evento.
11. `rolls back batch restore on Unicode NFC vs NFD conflict against an active discipline` → `DUPLICATE_DISCIPLINE_NAME`, 0 eventos.
12. `rolls back batch restore on Unicode NFC vs NFD conflict within the same trash batch` → `DUPLICATE_DISCIPLINE_NAME`, 0 eventos.

Novo arquivo `app/src/infrastructure/knowledge/__tests__/tauri-discipline-repository.spec.ts`:
13. `rejects rehydrating corrupted trashed records with missing or invalid trashedAt` → `INVALID_TRASH_TIMESTAMP` (cobre `null`, `""` e `"invalid-date"`).
14. `rejects rehydrating corrupted trashed records with missing or blank trashBatchId` → `INVALID_IDENTIFIER` (cobre `null` e `"   "`).
15. `propagates semantic error from listByLifecycle when a persisted trashed record is corrupted`.
16. `detects active name conflicts with Unicode NFD and collapsed internal whitespace across staged and persisted records`.

#### GREEN
- Confirmar que todos os testes passam; caso algum revele bug real em produção, corrigir minimamente no arquivo responsável sem expandir escopo.

---

## 4. Comandos de Verificação

> Nota: `app/package.json` não possui script `typecheck` dedicado (`build` executa `tsc && vite build`). Executar `tsc --noEmit` via `pnpm exec`.

```powershell
cd app; pnpm test
cd app; pnpm exec tsc --noEmit
cd app; pnpm lint
```

Critério de aprovação:
- Todos os testes Vitest verdes (`0 failed`).
- `tsc --noEmit` sem erros.
- `eslint . --max-warnings=0` sem erros nem warnings.
- Nenhum arquivo em `app/src/presentation/` ou `app/src-tauri/` modificado por #135.
- Nenhum ID de spec (`TP-*`, `TN-*`, `TV-*`, `RF-*`, `K-*`, etc.) presente no código, nos testes ou nos commits.
