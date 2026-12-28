---
trigger: model_decision
description: "Aplicar ANTES de criar ou editar qualquer arquivo no repositório e em qualquer operação Git/PR: proíbe trabalhar direto em dev ou main (protegidas), define fatiamento e limite de tamanho de PRs, cadência de revisão humana, PR Artifacts, branches, commits, pushes e estratégia de merge."
---

# Fluxo Git, Fatiamento de PRs, PR Artifacts, Branches e Merge

As branches `main` e `dev` são **protegidas contra push direto**. Toda integração nessas branches ocorre exclusivamente via **Pull Request (PR)** pequeno, revisável e com escopo fechado.

---

## 1. Gate Pré-Edição, Planejamento de Fatiamento e Branches

* **Gate de Fatiamento (antes de codificar):**
  * Sempre que uma tarefa estimar **mais de 1 PR** ou puder ultrapassar o *soft cap* da Seção 4, **apresente o plano de fatias/stack** (escopo de cada PR, ordem de entrega e estimativa de arquivos) e **aguarde aprovação do usuário** antes de começar a codificar.
* **Gate de Branch (antes de criar ou editar qualquer arquivo):** verifique a branch atual (`git branch --show-current`).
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
* **Sem IDs de spec em commits e títulos de PR:** descreva o comportamento em linguagem de domínio, sem citar `RF-*`, `RN-*`, `UC-*`, `BC-*`, `K..Y` ou `D..DY` (mantenha apenas `Refs #N` / `Closes #N` para issues do GitHub). No **corpo** de issues/PRs, referências a `docs/StudyApp/` podem aparecer apenas quando necessárias para rastreabilidade.

---

## 3. Regras de Push e Compatibilidade com Skills/Swarm

* **Push:** permitido apenas na branch de trabalho (`git push -u origin <sua-branch>`). Use `--force-with-lease` somente em branch individual após `rebase` local antes do merge. Nunca incluir `.env` ou arquivos temporários.
* **Worktrees (`using-git-worktrees`):** nunca commitar alterações (nem `.gitignore`) em `dev` ou `main`; crie/troque para a branch de trabalho primeiro.
* **Finalização (`finishing-a-development-branch`):** quando a branch base for `dev` ou `main`, não use merge local + push; integre sempre via branch de trabalho + PR.
* **Swarm (Coordinator):** abra **1 PR pequeno por worker/issue** (nunca consolide múltiplos workers/issues em um mega-PR), respeitando o *soft cap* da Seção 4, e pare após a abertura para aguardar a revisão humana.

---

## 4. Fatiamento, Escopo e Cadência de Pull Requests

* **Unidade de entrega (modelo híbrido):**
  * **Padrão:** **`1 spec = 1 plano = 1 PR pequeno`** — uma operação/recurso especificado em `docs/specs/<modulo>/<operacao>.md` (ou fatia vertical curta equivalente).
  * **Quando exceder o limite:** fatiar em **Stacked PRs** por camada (`domínio` → `infra/persistência` → `UI`), seguindo a skill global `stacked-pull-requests`.
* **Limite de tamanho (*soft cap*):**
  * Referência: **até ~10–15 arquivos** e **~400–500 linhas de código de produção** (excluindo lockfiles, arquivos gerados e fixtures/testes extensos).
  * Acima desse patamar, **divida o PR**; exceções exigem justificativa explícita na descrição do PR.
* **Guardrails de escopo e revisabilidade:**
  * **Escopo único:** proibido misturar refatoração/limpeza oportunista, formatação ampla ou múltiplas issues no mesmo PR.
  * **Zero *spec drift*:** não adicionar campos, abstrações ou funcionalidades fora de `docs/StudyApp/`, `docs/specs/` ou do escopo da issue sem aprovação prévia do usuário. Se uma regra de negócio mudar durante o PR, **atualize `docs/specs/<modulo>/<operacao>.md` no mesmo PR** (planos do `writing-plans` são descartados após o merge).
  * **Testes objetivos:** siga `.agents/rules/testing.md` (dono único, sem redundância e nomes desacoplados de specs).
* **Cadência (pausa obrigatória):**
  * Ao abrir um PR, **pare e aguarde a revisão/merge do usuário** antes de iniciar a próxima fatia (salvo instrução explícita em contrário). Mesmo em **Stacked PRs** aprovados no Gate de Fatiamento, a pausa ocorre **após cada PR** (`1/N` → aguarda revisão/merge → só então inicia `2/N`).

---

## 5. Descrição de PR, PR Artifacts e Estratégia de Merge

* **Base padrão de PR:** `dev` (ou `main` apenas para `hotfix/*` e promoção de `dev`).
* **Descrição do PR (enxuta):**
  * Título em Conventional Commits e corpo baseado em `.github/pull_request_template.md`.
  * Deve conter: resumo objetivo, `Refs #<numero>` (use `Closes #<numero>` apenas após marcar checklists e confirmar fechamento com o usuário), seção explícita **"Fora de escopo"** e checklist de qualidade.
* **PR Artifacts (aba *Artifacts* do GitHub):**
  * **Quando exigir:** obrigatório em PRs de código, UI ou comportamento (`feat`, `fix`, `refactor`, `perf`); opcional em PRs puramente de `docs` ou `chore` triviais.
  * **Cadeia de publicação e fallback:**
    1. **Primário (MCP):** publicar via `pull_request_artifact_write` do GitHub MCP Server.
    2. **Fallback 1 (GitHub CLI):** se a tool não estiver ativa no MCP, **avise/pause e peça permissão ao usuário** para publicar via `gh pr-artifact`.
    3. **Fallback 2 (Descrição do PR):** somente se tanto o MCP quanto o `gh` não estiverem disponíveis ou não forem autorizados, registre o conteúdo de forma enxuta na descrição do PR.
  * **Categorias e versionamento por rodada:** criar novos artefatos separados por categoria a cada rodada de revisão/ajustes (`v1`, `v2`, ...) para preservar o histórico das rodadas anteriores:
    * `manual-review-v<n>` — guia de revisão manual (o que testar na UI/fluxo, cenários esperados e *edge cases*).
    * `verification-v<n>` — evidências de verificação automatizada (resumo de testes, build/typecheck, `verify-docs`).
    * `ui-evidence-v<n>` — evidências visuais **Desktop + Mobile** (screenshots/comparação), obrigatório quando houver alteração de UI.
  * **Formato:** **Markdown** por padrão; usar **HTML interativo** apenas quando agregar valor visual (ex.: comparação antes/depois de UI).
* **Pré-requisitos:** verificações aplicáveis do `AGENTS.md` / `.github/workflows/quality-gates.yml` verdes e revisão aprovada.
* **Estratégia de Merge:**
  * Branch de trabalho → `dev`: **Squash and merge** (e deletar a branch após o merge).
  * `dev` → `main`: **Merge commit** (preserva histórico de releases).

---

## 6. Higiene de Worktrees e Artefatos de Build (Swarm / Tauri / pnpm)

Para evitar acúmulo de dezenas de GB em `target/` duplicados e worktrees órfãos durante ciclos de Swarm:

* **`CARGO_TARGET_DIR` compartilhado (Rust/Tauri, sem symlink):**
  * Configure `CARGO_TARGET_DIR` no ambiente local da máquina apontando para um diretório compartilhado **fora das worktrees**:
    * **Windows (PowerShell):** `[Environment]::SetEnvironmentVariable("CARGO_TARGET_DIR", "$env:LOCALAPPDATA\studyapp-cargo-target", "User")` (reabra o terminal após definir).
    * **Linux / macOS:** `export CARGO_TARGET_DIR="$HOME/.cache/studyapp-cargo-target"` no perfil do shell.
  * **Nunca** hardcode caminhos absolutos de máquina local em arquivos versionados (ex.: `.cargo/config.toml`), para não interferir no CI (`.github/workflows/quality-gates.yml`, que faz cache de `app/src-tauri -> target`).
  * **Swarm paralelo:** o Cargo aplica *file lock* no diretório `target` compartilhado — builds concorrentes são serializados com segurança, sem corromper artefatos. Caso a serialização vire gargalo no futuro, considere adotar `sccache` como alternativa opcional.
* **Isolamento de `node_modules` com `pnpm` (sem symlink/junction):**
  * **Proibido** criar symlink ou junction de `node_modules` entre a árvore principal e worktrees (risco de contaminar dependências da árvore principal e quebrar resolução `realpath` no Vite, Vitest e TypeScript).
  * Use `pnpm install --prefer-offline` em cada worktree para reaproveitar os hardlinks do store global do `pnpm` com isolamento seguro.
* **Checklist de encerramento de worktrees (obrigatório após PR/integração):**
  1. Encerrar (`kill`) todos os workers do Swarm cuja tarefa foi concluída/integrada.
  2. Executar `git worktree prune` na árvore principal para limpar referências órfãs.
  3. Quando não houver workers ativos, remover eventuais pastas `target/` remanescentes em worktrees antigos (PowerShell):
     ```powershell
     Get-ChildItem "$env:USERPROFILE\.gemini\antigravity\worktrees" -Directory -ErrorAction SilentlyContinue |
       ForEach-Object { Join-Path $_.FullName "app\src-tauri\target" } |
       Where-Object { Test-Path $_ } |
       Remove-Item -Recurse -Force
     ```
