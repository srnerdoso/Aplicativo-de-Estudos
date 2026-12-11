# GitNexus Global Alignment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align StudyApp's repository config, wrapper scripts, agent rules, skills, and the global Docker/Antigravity setup with the centralized multi-repository read-only GitNexus MCP server (`localhost:3111/mcp`).

**Architecture:** The global container stack in `C:/Users/vfval/Projetos/docker-services/gitnexus/` serves all repositories under `/workspaces` (`C:/Users/vfval/Projetos`) via `gitnexus-mcp` (`GITNEXUS_MCP_READ_ONLY=1`, read-only mounts) and indexes repositories via `gitnexus-cli`. StudyApp drops its conflicting per-repo `docker-compose.yml`, routes CLI commands through `scripts/gitnexus.ps1` to the global `gitnexus-cli` service, updates `.agents/rules/` and `.agents/skills/gitnexus-impact-analysis/SKILL.md` to match the read-only MCP surface and Windows tooling, and adds `.gitnexus/` to `.gitignore`.

**Tech Stack:** Docker Compose v2, Node 26 (`node:26-bookworm-slim`), `gitnexus@1.6.12`, PowerShell 5.1, Git, Antigravity MCP (`http://127.0.0.1:3111/mcp`).

**Spec:** Diagnostic from Antigravity session `b9d56fbb-f6a9-4293-9f39-4c3a176f0ffe`, `C:/Users/vfval/Projetos/docker-services/gitnexus/compose.yaml`, `C:/Users/vfval/.gemini/config/mcp_config.json`, and `.agents/rules/git-workflow.md`.

## Global Constraints

- Protected branches `dev` and `main` MUST NEVER receive direct edits, local merges, or `git push`; all repository changes stay on working branch `chore/update-gitnexus-config` (created from `dev`) and integrate via PR to `dev`.
- Global MCP server runs with `GITNEXUS_MCP_READ_ONLY: "1"` and mounts `/workspaces` and rootfs as `read_only: true`; reindexing MUST run via `gitnexus-cli`, never via `docker exec` on `gitnexus-mcp`.
- Global MCP tool catalog exposes 13 read-only tools (`list_repos`, `query`, `context`, `detect_changes`, `check`, `impact`, `explain`, `pdg_query`, `route_map`, `tool_map`, `shape_check`, `api_impact`, `trace`) and omits `cypher`, `rename`, `read_file`, `grep`, `group_list`, `group_sync`, and `refresh_index`.
- `.gitnexusrc` pins `"name": "studyapp"`, `"pdg": true`, `"indexOnly": true`, `"skipAgentsMd": true`, and `"skipSkills": true`; preserve it unchanged.
- `C:/Users/vfval/Projetos/docker-services/gitnexus/Dockerfile` was already updated with `git` and `git config --system --add safe.directory '*'` prior to plan execution; Task 1 rebuilds and verifies it.
- Host environment is Windows PowerShell 5.1 without `rg` installed; fallback searches use `git grep -n` or `Select-String`.

## Review Focus

1. **Repository folder name contains spaces & bind mount runs as `root`:** Unquoted `/workspaces/Aplicativo de Estudos` splits arguments in shell/Docker calls, and missing `git` / `safe.directory` causes `analyze` to record `lastCommit: ""` (`staleness.status: "unknown"`). Pinned in Task 1 and Task 4.
2. **Port `3111` collision from legacy `docker-compose.yml`:** Leaving `docker-compose.yml` in repo root risks starting the old `akonlabs/gitnexus:latest` container and hijacking port `3111` or writing to the old `gitnexus-registry` volume. Pinned in Task 3.
3. **Read-only failure on `docker exec ... gitnexus-mcp gitnexus analyze`:** Because `gitnexus-mcp` mounts `/workspaces` as `read_only: true` and runs with a read-only rootfs, any rule or skill still instructing `docker exec ... gitnexus analyze` fails at runtime. Pinned in Task 5 and Task 6.
4. **Agents calling unavailable MCP tools (`cypher`, `rename`, `read_file`, `grep`) or omitting `list_repos` / `repo`:** Under `GITNEXUS_MCP_READ_ONLY: "1"` and multi-repo mode, missing `list_repos` or calling stripped MCP tools causes tool errors or wrong-repo queries. Pinned in Task 2, Task 5, and Task 7.
5. **Swarm worktrees outside `/workspaces`:** Antigravity worktrees under `~/.gemini/antigravity/worktrees` are outside `C:/Users/vfval/Projetos`, so containerized `detect_changes({ worktree })` cannot see them. Pinned in Task 5.

---

## File Structure

| Artifact | Action | Responsibility |
| --- | --- | --- |
| `C:/Users/vfval/Projetos/docker-services/gitnexus/Dockerfile` | Verify & Rebuild | Provides `git` + `safe.directory '*'` + `libssl3` + `gitnexus@1.6.12` on Node 26 |
| `C:/Users/vfval/.gemini/GEMINI.md` | Modify | Global Antigravity rule enforcing `list_repos` first, explicit `repo`, read-only fallback, and `gitnexus-cli` |
| `docker-compose.yml` | Delete | Removes obsolete per-project `gitnexus-mcp` service colliding on port `3111` |
| `.gitignore` | Modify | Ignores `.gitnexus/` across all clones/worktrees (~157 MB local index + `run.cjs`) |
| `scripts/gitnexus.ps1` | Modify | Wraps global `gitnexus-cli` service with `/workspaces/Aplicativo de Estudos` path handling |
| `.agents/rules/gitnexus-first.md` | Modify | Aligns repo rules with `list_repos`, read-only MCP tools, `scripts/gitnexus.ps1`, and Windows fallbacks |
| `.agents/rules/token-efficiency.md` | Modify | Replaces missing `rg` command reference with `git grep` / `Select-String` |
| `.agents/skills/gitnexus-impact-analysis/SKILL.md` | Modify | Replaces obsolete `docker exec -w /workspace/studyapp gitnexus-mcp gitnexus analyze` override |
| `docs/superpowers/plans/2026-12-11-update-gitnexus-global-setup.md` | Track/Decide | Implementation plan (excluded or kept per user preference before PR) |

---

### Task 1: Rebuild Global GitNexus Image, Verify Git Support, and Index StudyApp

**Files:**
- Verify: `C:/Users/vfval/Projetos/docker-services/gitnexus/Dockerfile:1-9`
- Verify: `C:/Users/vfval/Projetos/docker-services/gitnexus/compose.yaml:1-43`
- Runtime state updated: `.gitnexus/gitnexus.json`, `.gitnexus/meta.json`, Docker volume `gitnexus_gitnexus-registry`

**Interfaces:**
- Produces: Running `gitnexus-gitnexus-mcp-1` container on `127.0.0.1:3111` with `git` + `safe.directory '*'` and indexed repository `studyapp` at `/workspaces/Aplicativo de Estudos`.

- [ ] **Step 1: Verify `Dockerfile` contains `git` and `safe.directory '*'` configuration**

Run (in `C:/Users/vfval/Projetos/docker-services/gitnexus`): check lines 1–9 of `Dockerfile` contain `libssl3 git` and `git config --system --add safe.directory '*'`.

- [ ] **Step 2: Rebuild and restart global `gitnexus-mcp` container**

Run (requires `BypassSandbox: true` for Docker named pipe on Windows):
```powershell
cd C:\Users\vfval\Projetos\docker-services\gitnexus; docker compose up -d --build gitnexus-mcp
```
Expected: Exit code `0`, `gitnexus-gitnexus-mcp-1` recreated and `Up` on `127.0.0.1:3111->3111/tcp`.

- [ ] **Step 3: Verify `git` and `safe.directory` inside the running `gitnexus-gitnexus-mcp-1` container**

Run (`BypassSandbox: true`):
```powershell
docker exec gitnexus-gitnexus-mcp-1 sh -c "which git; git --version; git config --system --get-all safe.directory; git -C '/workspaces/Aplicativo de Estudos' rev-parse --short HEAD"
```
Expected: Exit code `0`; prints `/usr/bin/git`, git version, `*`, and current short commit hash (no `dubious ownership` error).

- [ ] **Step 4: Index StudyApp via global `gitnexus-cli` (`--force` to rewrite legacy `/workspace/studyapp` metadata)**

Run (`BypassSandbox: true`):
```powershell
cd C:\Users\vfval\Projetos\docker-services\gitnexus; docker compose run --rm gitnexus-cli analyze --force "/workspaces/Aplicativo de Estudos"
```
Expected: Exit code `0`; indexes files with PDG enabled (`pdg: true` from `.gitnexusrc`), registers `"studyapp"` without touching `AGENTS.md` or `.agents/skills/`.

- [ ] **Step 5: Verify CLI registry, non-empty `lastCommit`, and MCP `list_repos`**

Run (`BypassSandbox: true`):
```powershell
cd C:\Users\vfval\Projetos\docker-services\gitnexus; docker compose run --rm gitnexus-cli list
```
And read `.gitnexus/gitnexus.json` lines 1–6, then call MCP `gitnexus:list_repos {}`.
Expected:
- `gitnexus-cli list` and MCP `list_repos` both return `studyapp` at `/workspaces/Aplicativo de Estudos` (`total: 1` or more if other repos exist).
- `.gitnexus/gitnexus.json` shows `"repoPath": "/workspaces/Aplicativo de Estudos"` and a non-empty 40-char `"lastCommit"`.

---

### Task 2: Add Global Multi-Repo GitNexus Rule to `GEMINI.md`

**Files:**
- Modify: `C:/Users/vfval/.gemini/GEMINI.md:1-27`

**Interfaces:**
- Produces: Global Antigravity instruction enforcing `list_repos` first, explicit `repo`, read-only MCP awareness, and `gitnexus-cli` reindexing across all projects.

- [ ] **Step 1: Append `## GitNexus (MCP Global Multi-Repositório)` section to `C:/Users/vfval/.gemini/GEMINI.md`**

Preserve lines 1–27 intact and append:
```markdown

## GitNexus (MCP Global Multi-Repositório)
- **Seleção obrigatória de repositório:** Sempre execute `list_repos` antes de consultar o grafo (paginando com `offset` se `hasMore: true`) para confirmar o nome/caminho exato registrado e **sempre** informe o parâmetro `repo` explicitamente em todas as chamadas MCP (`query`, `context`, `impact`, `detect_changes`, `check`, `explain`, `pdg_query`, `trace`, `route_map`, `tool_map`, `shape_check`, `api_impact`). Nunca assuma o nome do repositório a partir da pasta local.
- **Modo somente leitura (`GITNEXUS_MCP_READ_ONLY=1`):** O servidor MCP global não expõe `cypher`, `rename`, `read_file`, `grep`, `group_list`, `group_sync` nem `refresh_index`. Para leitura/busca textual use as ferramentas nativas do agente (`read_file`, `git grep`, `Select-String`) e para refatorações aplique edições manuais verificadas.
- **Reindexação:** Apenas quando `staleness.status` indicar `behind` ou `diverged`, reindexe pelo serviço `gitnexus-cli` (nunca via `docker exec` no `gitnexus-mcp`, que monta `/workspaces` como `:ro`):
  `docker compose -f "C:/Users/vfval/Projetos/docker-services/gitnexus/compose.yaml" run --rm gitnexus-cli analyze "/workspaces/<pasta-do-repo>"`
```

- [ ] **Step 2: Read `C:/Users/vfval/.gemini/GEMINI.md` to confirm formatting and preservation of existing rules**

Expected: Existing `## GitHub e Issues` and `## Protocolo de Subagentes` sections unchanged; new `## GitNexus` section appended cleanly.

---

### Task 3: Remove Legacy `docker-compose.yml` and Ignore `.gitnexus/` in `.gitignore`

**Files:**
- Delete: `docker-compose.yml`
- Modify: `.gitignore:1-15`

**Interfaces:**
- Produces: Zero port `3111` conflict in repo root and portable Git ignore rule for `.gitnexus/`.

- [ ] **Step 1: Verify no non-legacy project file depends on root `docker-compose.yml`**

Run:
```powershell
git grep -n "docker-compose\.yml"
```
Expected: Only `.gitnexus/gitnexus.json` / `.gitnexus/meta.json` hash entries or docs if any (no active code/CI workflow references root `docker-compose.yml`).

- [ ] **Step 2: Delete root `docker-compose.yml`**

Run (`BypassSandbox: true` if needed, or sandboxed `git rm docker-compose.yml`):
```powershell
git rm docker-compose.yml
```
Expected: `rm 'docker-compose.yml'`, file removed from working tree and staged.

- [ ] **Step 3: Add `.gitnexus/` section to `.gitignore`**

Append to `.gitignore`:
```gitignore
### GitNexus Local Index ###
.gitnexus/
```

- [ ] **Step 4: Verify `.gitnexus/lbug` and `.gitnexus/run.cjs` are ignored via `.gitignore` and check `git status`**

Run:
```powershell
git check-ignore -v .gitnexus/lbug .gitnexus/run.cjs; git status --short
```
Expected: Both paths match `.gitignore` (or `.git/info/exclude`), and `.gitnexus/` remains absent from untracked files in `git status`.

- [ ] **Step 5: Commit `docker-compose.yml` removal and `.gitignore` update**

```powershell
git add .gitignore
git commit -m "chore(gitnexus): remove obsolete local compose and ignore .gitnexus"
```

---

### Task 4: Adapt `scripts/gitnexus.ps1` to the Global `gitnexus-cli` Service

**Files:**
- Modify: `scripts/gitnexus.ps1:1-50`

**Interfaces:**
- Produces: PowerShell wrapper `scripts/gitnexus.ps1` accepting standard GitNexus CLI subcommands (`analyze`, `status`, `list`, `cypher`, `query`, `context`, `impact`, `detect-changes`, `check`, `--help`), locating the global compose file via `$env:GITNEXUS_COMPOSE_FILE` or `../docker-services/gitnexus/compose.yaml`, and running inside container path `/workspaces/Aplicativo de Estudos`.

- [ ] **Step 1: Update `scripts/gitnexus.ps1` implementation and help header**

Update `scripts/gitnexus.ps1` with:
- Updated `.SYNOPSIS`, `.DESCRIPTION`, and `.EXAMPLE` comments reflecting the global `gitnexus-cli` service in `docker-services/gitnexus/compose.yaml` (removing references to `docker-compose.gitnexus.yml` and `gitnexus_studyapp_data`).
- Compose file resolution:
  1. `$env:GITNEXUS_COMPOSE_FILE` if defined and non-empty;
  2. Otherwise `Join-Path (Split-Path -Parent $RepoRoot) 'docker-services\gitnexus\compose.yaml'`.
- Fail fast with clear error message if `$ComposeFile` does not exist.
- Define `$ContainerRepoPath = '/workspaces/Aplicativo de Estudos'`.
- If `$GitNexusArgs[0] -eq 'analyze'` and there is no non-flag positional path argument among `$GitNexusArgs[1..($GitNexusArgs.Count - 1)]`, append `$ContainerRepoPath` so `.\scripts\gitnexus.ps1 analyze` and `.\scripts\gitnexus.ps1 analyze --force` both work safely despite spaces in the folder name.
- Execute `docker compose -f $ComposeFile run --rm -T -w $ContainerRepoPath gitnexus-cli @GitNexusArgs` (preferring `docker compose`, keeping `docker-compose` fallback only if `docker compose` is unavailable).

- [ ] **Step 2: Verify `scripts/gitnexus.ps1` works for `--help`, `status`, `list`, and `cypher`**

Run (`BypassSandbox: true`):
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 status
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 list
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 cypher "MATCH (f:File) RETURN count(f) AS files"
```
Expected: All three commands exit `0`; `status` reports current index for `studyapp`; `list` lists `studyapp`; `cypher` returns the file count (`> 0`) without path errors.

- [ ] **Step 3: Verify `scripts/gitnexus.ps1 analyze` handles spaces cleanly**

Run (`BypassSandbox: true`):
```powershell
powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 analyze
```
Expected: Exit code `0` (fast incremental up-to-date check on `/workspaces/Aplicativo de Estudos` without creating any spurious directory).

- [ ] **Step 4: Commit updated `scripts/gitnexus.ps1`**

```powershell
git add scripts/gitnexus.ps1
git commit -m "chore(gitnexus): route scripts/gitnexus.ps1 to global gitnexus-cli"
```

---

### Task 5: Update Project Exploration and Efficiency Rules

**Files:**
- Modify: `.agents/rules/gitnexus-first.md:1-16`
- Modify: `.agents/rules/token-efficiency.md:1-9`

**Interfaces:**
- Produces: Accurate repo-scoped agent rules compatible with multi-repo MCP, read-only tool catalog, `scripts/gitnexus.ps1`, Swarm worktrees, and Windows PowerShell 5.1.

- [ ] **Step 1: Update `.agents/rules/gitnexus-first.md`**

Keep frontmatter (`trigger: model_decision`, `description`) and update rules 1–4 so they specify:
1. Run `list_repos` first (paging if `hasMore: true`) to confirm the registered `repo` (`"studyapp"` via `.gitnexusrc`), then activate the appropriate `gitnexus-*` skill and pass `repo: "studyapp"` explicitly on every MCP call.
2. Surgical reads with `read_file` (`StartLine`/`EndLine`) only after graph mapping.
3. Unchanged exceptions (`docs/StudyApp/**` → `studyapp-spec-navigator`, `.agents/**`, configs, explicit `@arquivo`).
4. Explicit local environment overrides over `.agents/skills/gitnexus-*`:
   - **Read-only MCP (`GITNEXUS_MCP_READ_ONLY=1`):** `cypher`, `rename`, `read_file`, `grep`, `group_list`, `group_sync` and `refresh_index` are absent from MCP; use `read_file` / `git grep -n` / `Select-String` (or `powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 cypher "<query>"` when raw Cypher is required).
   - **Reindexing:** Only when `staleness.status` is `behind` or `diverged`, run `powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 analyze` (which wraps `docker compose -f ".../docker-services/gitnexus/compose.yaml" run --rm -T gitnexus-cli analyze "/workspaces/Aplicativo de Estudos"`). Never run `docker exec` on `gitnexus-mcp`.
   - **Swarm worktrees:** Linked worktrees created outside `C:/Users/vfval/Projetos` (e.g., `~/.gemini/antigravity/worktrees`) are not mounted in `/workspaces`; run `detect_changes` only on checkouts inside `/workspaces` or fall back to `git diff`.
   - **Unavailable MCP fallback:** Use `git grep -n` or `Select-String` + targeted `read_file` line ranges.

- [ ] **Step 2: Update `.agents/rules/token-efficiency.md` line 8**

Replace `quando rg ou gitnexus puderem localizar o trecho exato` with `quando gitnexus, git grep ou Select-String puderem localizar o trecho exato` (matching available Windows PowerShell 5.1 tooling while preserving the rest of the file).

- [ ] **Step 3: Verify rules with text search for legacy strings**

Run:
```powershell
git grep -n -E "docker exec -w /workspace/studyapp|gitnexus-mcp gitnexus analyze|\brg\b" .agents/rules/
```
Expected: 0 matches (exit code `1` from `git grep` meaning no legacy `docker exec` or bare `rg` commands remain in `.agents/rules/`).

- [ ] **Step 4: Commit updated rules**

```powershell
git add .agents/rules/gitnexus-first.md .agents/rules/token-efficiency.md
git commit -m "docs(rules): align gitnexus-first and token-efficiency with global MCP"
```

---

### Task 6: Align Local GitNexus Skills Without Breaking Upstream Lock Parity Unnecessarily

**Files:**
- Modify: `.agents/skills/gitnexus-impact-analysis/SKILL.md:45-58` (and fallback hints at lines 49, 51, 119, 138, 167)
- Verify untouched: `.agents/skills/gitnexus-debugging/SKILL.md`, `.agents/skills/gitnexus-exploring/SKILL.md`, `.agents/skills/gitnexus-guide/SKILL.md`, `.agents/skills/gitnexus-refactoring/SKILL.md`, `skills-lock.json`

**Interfaces:**
- Produces: Consistent local instructions in `gitnexus-impact-analysis/SKILL.md` (which already had a custom `docker exec` line) while preserving upstream files for the other 4 locked skills (governed by `.agents/rules/gitnexus-first.md`).

- [ ] **Step 1: Update `.agents/skills/gitnexus-impact-analysis/SKILL.md` local reindex & CLI fallback note**

Edit lines 55–57 of `.agents/skills/gitnexus-impact-analysis/SKILL.md`:
- Replace:
  `> If "Index is stale" → run docker exec -w /workspace/studyapp gitnexus-mcp gitnexus analyze in terminal.`
- With:
  `> If "Index is stale" → run powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 analyze in terminal (do not use docker exec on read-only gitnexus-mcp or node .gitnexus/run.cjs on host).`
- Keep upstream examples (`node .gitnexus/run.cjs ...` elsewhere or add one short note under `## Workflow` pointing CLI fallbacks to `powershell -ExecutionPolicy Bypass -File scripts/gitnexus.ps1 <command>` per `.agents/rules/gitnexus-first.md`).

- [ ] **Step 2: Verify zero remaining `/workspace/studyapp`, `akonlabs`, `docker-compose.gitnexus.yml`, or `gitnexus-mcp gitnexus analyze` references across the entire repo**

Run:
```powershell
git grep -n -E "akonlabs|docker-compose\.gitnexus|/workspace/studyapp|gitnexus-mcp gitnexus analyze"
```
Expected: 0 matches (exit code `1` from `git grep`).

- [ ] **Step 3: Commit skill update**

```powershell
git add .agents/skills/gitnexus-impact-analysis/SKILL.md
git commit -m "chore(skills): update gitnexus-impact-analysis reindex command"
```

---

### Task 7: End-to-End Verification & Final Cleanliness Check

**Files:**
- Check: `docs/StudyApp/**` via `.agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`
- Check: `git status`, `git diff dev..HEAD`, MCP tools (`list_repos`, `query`, `impact`, `detect_changes`)

- [ ] **Step 1: Run StudyApp docs integrity audit**

Run:
```powershell
powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1
```
Expected: Exit code `0` (`27` specification files intact, `0` errors).

- [ ] **Step 2: Smoke-test global MCP tools against `repo: "studyapp"`**

Call via MCP `gitnexus`:
1. `list_repos {}` → returns `studyapp` at `/workspaces/Aplicativo de Estudos` with non-empty `lastCommit`.
2. `query { repo: "studyapp", search_query: "UnitOfWork", limit: 2, max_symbols: 2 }` → returns processes and `staleness.status: "current"`.
3. `impact { repo: "studyapp", target: "Discipline", direction: "upstream", summaryOnly: true }` → returns risk summary and `staleness.status: "current"`.
4. `detect_changes { repo: "studyapp", scope: "all" }` → executes without `git` binary error (`partial` not triggered by missing `git`).

- [ ] **Step 3: Inspect branch history, working tree, and confirm plan file disposition**

Run:
```powershell
git branch --show-current; git status --short; git log --oneline dev..HEAD
```
Expected:
- Current branch is `chore/update-gitnexus-config` (never `dev` or `main`).
- Ask user whether to keep `docs/superpowers/plans/2026-12-11-update-gitnexus-global-setup.md` committed in the PR branch or remove it before pushing and opening PR against `dev`.
