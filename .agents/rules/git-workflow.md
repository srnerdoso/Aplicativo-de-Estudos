---
trigger: model_decision
description: "Aplicar ANTES de criar ou editar qualquer arquivo no repositório e em qualquer operação Git/PR: proíbe trabalhar direto em dev ou main (protegidas) e define branches, commits, pushes e PRs."
---

# Fluxo Git, Branches, Commits, Pushes e PRs

As branches `main` e `dev` são **protegidas contra push direto**. Toda integração nessas branches ocorre exclusivamente via **Pull Request (PR)**.

---

## 1. Gate Pré-Edição e Fluxo de Branches

* **Antes de criar ou editar qualquer arquivo:** verifique a branch atual (`git branch --show-current`).
  * Se estiver em `dev` ou `main`, **não altere arquivos nela** — crie e troque para uma branch de trabalho (ou worktree isolada) antes de iniciar as edições.
  * Se já estiver em uma branch de trabalho dedicada à tarefa, continue nela.
* **`dev` (Integração):** base padrão de desenvolvimento. Recebe PRs de branches de trabalho (`feat/*`, `fix/*`, `refactor/*`, `docs/*`, `test/*`, `chore/*`).
* **`main` (Produção):** recebe apenas PRs de release vindos de `dev` ou PRs urgentes de `hotfix/*` (criados a partir de `main`).
* **Proibido em `dev` e `main`:** editar/commitar diretamente, fazer merge local para push direto e executar `git push` (incluindo `--force`).
* **Formato da branch de trabalho (`kebab-case`):**
  * Com issue: `<tipo>/issue-<numero>-<descricao-curta>` (ex.: `feat/issue-68-sync-contract`)
  * Sem issue: `<tipo>/<descricao-curta>` (ex.: `chore/git-workflow-rule`)
  * Tipos: `feat`, `fix`, `hotfix`, `refactor`, `docs`, `test`, `chore`, `ci`.

---

## 2. Padrão de Commits (Conventional Commits)

```text
<tipo>(<escopo-opcional>): <descrição curta no imperativo>

[corpo opcional]

[rodapé opcional: Refs #123 | BREAKING CHANGE: ...]
```

* **Tipos:** `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `ci`, `perf`, `build`.
* **Escopos comuns:** `bc-01`..`bc-08`, `domain`, `ui`, `rust`, `sqlite`, `sync`, `rules`, `ci`.
* Não usar mensagens genéricas (`wip`, `ajustes`, `fix bug`).

---

## 3. Regras de Push e Compatibilidade com Skills/Swarm

* **Push:** permitido apenas na branch de trabalho (`git push -u origin <sua-branch>`). Use `--force-with-lease` somente em branch individual após `rebase` local antes do merge. Nunca incluir `.env` ou arquivos temporários.
* **Worktrees (`using-git-worktrees`):** nunca commitar alterações (nem `.gitignore`) em `dev` ou `main`; crie/troque para a branch de trabalho primeiro.
* **Finalização (`finishing-a-development-branch`):** quando a branch base for `dev` ou `main`, não use merge local + push; integre sempre via branch de trabalho + PR.
* **Swarm (Coordinator):** se a entrega visar `dev` ou `main`, integre os worktrees em uma branch de trabalho/PR derivada de `dev` (não em `dev`/`main` diretamente) e abra o PR correspondente.

---

## 4. Pull Requests e Estratégia de Merge

* **Base padrão de PR:** `dev` (ou `main` apenas para `hotfix/*` e promoção de `dev`).
* **Título e corpo:** título em Conventional Commits e descrição seguindo `.github/pull_request_template.md`.
* **Vínculo com Issues:** use `Refs #<numero>` por padrão para não fechar a issue automaticamente antes de marcar checklists e confirmar o fechamento com o usuário (use `Closes #<numero>` apenas após essa confirmação/atualização).
* **Pré-requisitos:** verificações aplicáveis do `AGENTS.md` / `.github/workflows/quality-gates.yml` verdes e revisão aprovada.
* **Estratégia de Merge:**
  * Branch de trabalho → `dev`: **Squash and merge** (e deletar a branch após o merge).
  * `dev` → `main`: **Merge commit** (preserva histórico de releases).
