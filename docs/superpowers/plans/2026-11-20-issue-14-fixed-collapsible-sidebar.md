# Issue #14: Barra Lateral Fixa no Desktop e Botão para Minimizar — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Garantir que a barra lateral de navegação desktop em `AppShell.tsx` permaneça fixa na tela enquanto o conteúdo principal faz scroll, e adicionar um botão acessível para minimizar/expandir a barra lateral em modo minimalista (apenas ícones), persistindo a preferência localmente.

**Architecture:** Alterar o container raiz de `AppShell.tsx` no breakpoint `md:` para `md:h-screen md:overflow-hidden` (em vez de `min-h-screen` que deixa a janela inteira rolar junto com a sidebar), mantendo o `<main>` com `overflow-y-auto` independente. Adicionar estado `isSidebarCollapsed` (com persistência opcional em `localStorage` via chave `studyapp:sidebar-collapsed:v1`) e um botão de toggle no topo/rodapé da sidebar que alterna entre largura expandida (`w-60`) e recolhida (`w-16`, exibindo ícones centralizados com `title` e `aria-label` completos).

**Tech Stack:** React, TypeScript (Strict Mode), Tailwind CSS v4, Vitest.

**Spec:** `docs/StudyApp/architecture/seguranca-observabilidade-ui.md`, GitHub Issue `#14`.

## Global Constraints

- Manter 100% funcional a barra inferior mobile (`md:hidden fixed bottom-0 ...`) com alvos de toque `>= 48dp` (`min-h-12 min-w-12`).
- Manter intactos os atalhos globais `Alt+1`..`Alt+8` e os atributos de acessibilidade (`aria-current="page"`, `aria-expanded`, `aria-label`).
- O banner `ActiveAttemptBanner` (quando há simulado ativo) deve continuar fixo no topo da coluna de conteúdo principal, acima do `<main>` rolável.
- **Atomic commits:** Commits pequenos e atômicos com testes verdes.

## Review Focus

- Scroll longo em páginas extensas (ex.: **Sync & Ajustes** ou **Questões & Temas**): a sidebar inteira (logo "StudyApp" + itens de navegação + botão minimizar) deve permanecer 100% estacionária na viewport.
- Modo minimizado (`w-16`): ocultar texto dos labels e badges `Alt+N`, centralizar ícones e adicionar `title={`${item.label} (${item.shortcut})`}` para tooltip nativo no hover e `aria-label` para leitores de tela.
- Botão de toggle com transição suave (`transition-all duration-200`) e ícone direcional claro (chevron esquerda/direita ou ícone de painel lateral).
- Janela desktop redimensionada para altura baixa: a lista interna `<ul className="flex-1 overflow-y-auto">` da própria sidebar permite rolar apenas os itens de menu se a janela for muito baixa, sem perder o cabeçalho.
- SSR / Node.js tests sem `window.localStorage`: leitura/escrita do estado `isSidebarCollapsed` protegida com `try/catch` e `typeof window !== 'undefined'`.

---

### Task 1: Fixar sidebar no desktop e implementar toggle minimalista em `AppShell.tsx`

**Files:**
- Modify: `app/src/presentation/shell/AppShell.tsx:71-76`, `app/src/presentation/shell/AppShell.tsx:158-251`
- Test: `app/src/presentation/design-system/__tests__/ui-ux-design-system.test.ts`

**Interfaces:**
- Consumes: `PRIMARY_NAV_ITEMS`, `ActiveAttemptBanner`.
- Produces:
  ```ts
  export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'studyapp:sidebar-collapsed:v1';
  export interface AppShellProps {
    readonly activeSection: string;
    readonly onSelectSection: (sectionId: string) => void;
    readonly activeAttempt?: Omit<ActiveAttemptBannerProps, 'className'> | null;
    readonly defaultSidebarCollapsed?: boolean;
    readonly children?: React.ReactNode;
  }
  ```

- [ ] **Step 1: Write failing tests**

Adicionar testes em `app/src/presentation/design-system/__tests__/ui-ux-design-system.test.ts` (ou novo arquivo `app/src/presentation/shell/__tests__/AppShell.test.tsx` usando `renderToStaticMarkup` / helpers) verificando:
- Container desktop usa `md:h-screen md:overflow-hidden` e `<main>` possui `overflow-y-auto` para manter a sidebar fixa.
- `AppShell` renderiza o botão de toggle com `aria-label` ("Minimizar barra lateral" / "Expandir barra lateral") e alterna entre classes de largura expandida (`w-60`) e recolhida (`w-16`).
- Em modo recolhido (`defaultSidebarCollapsed={true}`), os botões de navegação preservam `title` e `aria-label` acessíveis e ocultam o rótulo expandido e `<kbd>`.

- [ ] **Step 2: Run test to verify it fails**

Run: `cd app; pnpm test src/presentation/design-system/__tests__/ui-ux-design-system.test.ts`
Expected: FAIL porque `AppShell` ainda usa `min-h-screen` sem `defaultSidebarCollapsed` nem botão de minimizar.

- [ ] **Step 3: Implement fixed viewport layout and collapsible sidebar in `app/src/presentation/shell/AppShell.tsx`**

- Alterar container raiz para `min-h-screen md:h-screen md:overflow-hidden flex flex-col md:flex-row`.
- Adicionar `useState` para `isCollapsed` (inicializado via `defaultSidebarCollapsed` ou `localStorage`).
- Adicionar botão de toggle acessível no cabeçalho/rodapé da sidebar alternando entre `w-60` e `w-16` com transição suave.
- Manter `<div className="flex-1 flex flex-col min-w-0 md:h-full md:overflow-hidden pb-16 md:pb-0">` envolvendo o `ActiveAttemptBanner` e `<main className="flex-1 p-4 md:p-6 overflow-y-auto">`.

- [ ] **Step 4: Run full frontend test suite**

Run: `cd app; pnpm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```powershell
git add app/src/presentation/shell/AppShell.tsx app/src/presentation/design-system/__tests__/ui-ux-design-system.test.ts
git commit -m "feat(ui): keep desktop sidebar fixed on scroll and add collapse toggle (#14)"
```
