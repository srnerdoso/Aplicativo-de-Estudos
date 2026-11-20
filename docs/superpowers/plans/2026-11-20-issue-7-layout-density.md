# Issue #7: Densidade do Layout Aplicada na Interface — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer com que a seleção de **Densidade do Layout** (`compact`, `comfortable`, `spacious`) em Aparência & Acessibilidade altere imediatamente os paddings, gaps e espaçamentos de toda a interface do StudyApp.

**Architecture:** O aplicativo utiliza Tailwind CSS v4 (`@import "tailwindcss";` em `tokens.css`), onde todas as utilidades de espaçamento (`p-*`, `px-*`, `py-*`, `gap-*`, `space-y-*`) derivam da variável CSS `--spacing` (padrão `0.25rem`). Ajustar `--spacing` dentro dos seletores `[data-density="compact"]`, `[data-density="comfortable"]` e `[data-density="spacious"]` em `tokens.css` (mantendo `--app-density-pad` e `--app-density-gap` para compatibilidade) faz toda a interface responder de forma uniforme e imediata sem quebrar nenhum teste existente de `ThemeEngine`.

**Tech Stack:** CSS Custom Properties, Tailwind CSS v4, TypeScript, Vitest (`pnpm test`).

**Spec:** `docs/StudyApp/architecture/seguranca-observabilidade-ui.md`, `AGENTS.md`, GitHub Issue `#7`.

## Global Constraints

- Preservar integralmente os tokens existentes em `ThemeEngine.ts` (`--app-density-pad`, `--app-density-gap`, `data-density`) para não quebrar testes existentes (`ui-ux-design-system.test.ts`, `adversarial-m5-stress.test.ts`, `challenger-m5-composition-and-stores.test.ts`).
- Garantir alvos de toque mínimos acessíveis em mobile (`min-h-12 min-w-12` na barra inferior Android) mesmo em modo `compact`.
- **Atomic commits:** Commits pequenos, convencionais e atômicos com testes verdes.

## Review Focus

- `data-density="compact"` não pode colapsar inputs ou botões a ponto de ficarem ilegíveis ou sem área clicável (`--spacing: 0.2rem` reduz ~20% de forma proporcional).
- `data-density="comfortable"` deve manter exatamente o padrão Tailwind (`--spacing: 0.25rem`) para zero regressão visual no estado default.
- `data-density="spacious"` deve ampliar espaçamento (`--spacing: 0.3125rem`, +25%) sem gerar overflow horizontal inesperado em cards e grids.
- Combinação de `fontScalePercent: 150` + `layoutDensity: 'spacious'` não deve cortar controles na tela de Ajustes.
- Atributo `data-density` no `<html>` deve ter precedência sobre `:root` quando aplicado via `ThemeEngine.applyToDocument`.

---

### Task 1: Aplicar escala de `--spacing` por `data-density` em `tokens.css` com testes

**Files:**
- Modify: `app/src/presentation/design-system/tokens.css:89-108`
- Test: `app/src/presentation/design-system/__tests__/ui-ux-design-system.test.ts`

**Interfaces:**
- Consumes: Atributo `data-density` (`compact` | `comfortable` | `spacious`) definido em `document.documentElement` por `ThemeEngine.applyToDocument`.
- Produces: Regras CSS em `tokens.css` definindo `--spacing` para cada variante de `[data-density]` (`compact: 0.2rem`, `comfortable: 0.25rem`, `spacious: 0.3125rem`) mais classes utilitárias `.density-card` e `.density-stack` opcionais que consomem `--app-density-pad` e `--app-density-gap`.

- [ ] **Step 1: Write the failing test**

Adicionar teste em `app/src/presentation/design-system/__tests__/ui-ux-design-system.test.ts` verificando que `tokens.css` define `--spacing` dentro de `[data-density="compact"]`, `[data-density="comfortable"]` e `[data-density="spacious"]` com valores crescentes (`compact` < `comfortable` < `spacious`).

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/presentation/design-system/__tests__/ui-ux-design-system.test.ts`
Expected: FAIL porque `[data-density="..."]` ainda não define `--spacing`.

- [ ] **Step 3: Implement density spacing tokens in `app/src/presentation/design-system/tokens.css`**

Atualizar os blocos `[data-density="compact"]`, `[data-density="comfortable"]` e `[data-density="spacious"]` em `tokens.css` adicionando:
- `[data-density="compact"]`: `--spacing: 0.2rem;`
- `[data-density="comfortable"]`: `--spacing: 0.25rem;`
- `[data-density="spacious"]`: `--spacing: 0.3125rem;`

- [ ] **Step 4: Run full frontend test suite to verify it passes**

Run: `cd app; pnpm test`
Expected: PASS (todos os arquivos e testes passando sem regressões).

- [ ] **Step 5: Commit**

```powershell
git add app/src/presentation/design-system/tokens.css app/src/presentation/design-system/__tests__/ui-ux-design-system.test.ts
git commit -m "fix(ui): apply layout density spacing scale via data-density (#7)"
```
