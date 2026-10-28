# README, CONTEXT.md e Ecossistema .agents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar a documentação de entrada do repositório (`README.md` human-first, `CONTEXT.md` ai-first e `AGENTS.md`) e configurar a estrutura nativa de customizações do workspace Antigravity (`.agents/rules/` e `.agents/skills/`), fornecendo guardrails, roteamento de especificações e verificação automatizada.

**Architecture:** Arquitetura de Divulgação Progressiva (*Progressive Disclosure*) em conformidade com as skills nativas `agy-customizations` e `writing-skills`. O `AGENTS.md` na raiz inclui o `CONTEXT.md` (mantido estritamente abaixo de 15 KB para respeitar o teto de 24 KB por arquivo de regra). O diretório `.agents/rules/` estabelece regras modulares de arquitetura e documentação, enquanto `.agents/skills/` expõe sob demanda 3 skills de workflow (`studyapp-spec-navigator`, `studyapp-domain-builder` e `studyapp-docs-auditor`).

**Tech Stack:** Markdown GFM / Obsidian Wikilinks, Mermaid, PowerShell 7/Windows PowerShell, YAML frontmatter para Skills e Regras do Antigravity.

## Global Constraints

- **Teto de Regras Antigravity:** O arquivo `CONTEXT.md` e qualquer regra em `.agents/rules/*.md` não devem exceder 24.000 bytes (teto de truncamento do motor de regras).
- **Formatação Obsidian/GFM:** Todo pipe dentro de links em tabelas Markdown deve ser escapado (`\|`).
- **Padrão de Skills:** Toda skill em `.agents/skills/<name>/SKILL.md` deve conter frontmatter YAML com `name` (kebab-case) e `description` em terceira pessoa indicando quando deve ser ativada.
- **Rastreabilidade de Domínio:** O `CONTEXT.md` e `README.md` devem manter total consistência com os 8 Bounded Contexts (`BC-01`..`BC-08`), 40 Decisões (`D/DS/DD/DM/DA/DL/DY`), 62 Casos de Uso (`UC-01`..`UC-62`) e 91 Invariantes (`K/Q/S/A/P/M/AI/L/Y`).

---

### Task 1: Housekeeping Preliminar nos Documentos Existentes

**Files:**
- Modify: `docs/StudyApp/modeling/domain/modelo-conceitual.md:44-61`
- Modify: `docs/superpowers/plans/2026-10-28-01-context-map.md:40-75`
- Modify: `docs/superpowers/plans/2026-10-28-04-materiais-rag.md:40-95`

**Interfaces:**
- Consumes: Arquivos existentes de documentação e planos anteriores.
- Produces: Base 100% limpa com zero pipes desescapados e rastreamento de tarefas anteriores concluído.

- [x] **Step 1: Escapar os 4 pipes em `modelo-conceitual.md`**
Substituir as ocorrências de `[[...|...]]` por `[[...\|...]]` nas linhas 44, 59, 60 e 61 de `docs/StudyApp/modeling/domain/modelo-conceitual.md`.

- [x] **Step 2: Marcar checkboxes concluídos no Plano 01 e Plano 04**
Atualizar `- [ ]` para `- [x]` nas tarefas já implementadas de `docs/superpowers/plans/2026-10-28-01-context-map.md` e `docs/superpowers/plans/2026-10-28-04-materiais-rag.md`.

- [x] **Step 3: Verificar sintaxe dos arquivos modificados**
Garantir que não restem pipes `|` não escapados dentro de células de tabela em `modelo-conceitual.md`.

---

### Task 2: Implementar o `README.md` (Human-First)

**Files:**
- Create: `README.md`

**Interfaces:**
- Consumes: `docs/superpowers/specs/2026-10-28-readme-context-agents-design.md`, `docs/StudyApp/requirements/SRS.md`, `docs/StudyApp/architecture/arquitetura-sistema.md`.
- Produces: Ponto de entrada amigável para humanos, apresentando a visão do produto, arquitetura hexagonal, stack e mapa dos 27 documentos.

- [x] **Step 1: Redigir o `README.md`**
Escrever `README.md` na raiz do repositório contendo visão human-first, badges, diferenciais funcionais, diagrama Mermaid hexagonal, tabela da stack e mapa navegável dos 27 documentos.

- [x] **Step 2: Validar links e tabelas do `README.md`**
Verificar se todos os links relativos apontam para caminhos existentes em `docs/StudyApp/`.

---

### Task 3: Implementar o `AGENTS.md` (AI-First na Raiz, Token-Efficient)

**Files:**
- Create: `AGENTS.md`

**Interfaces:**
- Consumes: `docs/superpowers/specs/2026-10-28-readme-context-agents-design.md`, `docs/StudyApp/modeling/domain/context-map.md`, `docs/StudyApp/architecture/persistencia-sqlite.md`.
- Produces: Documento unificado central AI-First na raiz do repositório (< 20 KB), combinando protocolo operacional de agentes, guardrails inegociáveis, matriz mestra dos 8 Bounded Contexts, tabela de roteamento de especificações e síntese do schema SQLite.

- [ ] **Step 1: Redigir o `AGENTS.md` na raiz do repositório**
Escrever `AGENTS.md` sem frontmatter YAML (conforme convenção nativa do Antigravity), cobrindo:
  - Protocolo Operacional para Agentes (TDD, consulta às specs antes de codificar, respeito aos 91 invariantes).
  - Identidade do Sistema e Princípios Fundamentais (Local-First, Offline-First, Hexagonal/DDD, Tauri 2 + Rust + React/TS/Zustand + SQLite).
  - Guardrails Inegociáveis (Pureza de `src/domain/`, UnitOfWork, Separação de tabelas primárias vs derivadas, Política Anti-Spoiler e Staging de IA).
  - Matriz Mestra dos 8 Bounded Contexts (`BC-01` a `BC-08`) com Agregados, Decisões, UCs e Invariantes.
  - Guia de Roteamento de Especificações ("Se sua tarefa é X, leia Y").
  - Síntese da Persistência SQLite (as 17 tabelas, tipos de merge HLC e pragmas obrigatórios).

- [ ] **Step 2: Validar o tamanho e integridade do `AGENTS.md`**
Garantir via PowerShell que o tamanho do arquivo seja menor que 24.000 bytes (orçamento do motor de regras do Antigravity).

---

### Task 4: Implementar Regras de Workspace (`.agents/rules/`)

**Files:**
- Create: `.agents/rules/architecture-and-ddd.md`
- Create: `.agents/rules/documentation-conventions.md`

**Interfaces:**
- Consumes: Convenções da skill nativa `agy-customizations/docs/rules.md`.
- Produces: Regras automáticas modulares de contexto para Antigravity e outros agentes de IA no workspace.

- [ ] **Step 1: Criar `.agents/rules/architecture-and-ddd.md`**
Documentar regras estritas sobre a estrutura de diretórios em `app/src/`, contratos de portas, imutabilidade de histórico de simulados e isolamento de dependências externas.

- [ ] **Step 2: Criar `.agents/rules/documentation-conventions.md`**
Documentar regras para modificação de especificações em `docs/StudyApp/` (Obsidian wikilinks, escape de pipes em tabelas, preservação de IDs sequenciais).

---

### Task 5: Implementar Skills Locais em `.agents/skills/`

**Files:**
- Create: `.agents/skills/studyapp-spec-navigator/SKILL.md`
- Create: `.agents/skills/studyapp-domain-builder/SKILL.md`
- Create: `.agents/skills/studyapp-docs-auditor/SKILL.md`
- Create: `.agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`

**Interfaces:**
- Consumes: Diretrizes de `agy-customizations/docs/skills.md` e `writing-skills`.
- Produces: 3 skills sob demanda para guiar agentes em navegação de requisitos, implementação de domínio e auditoria contínua.

- [ ] **Step 1: Criar `studyapp-spec-navigator/SKILL.md`**
Definir a skill com frontmatter e runbook de busca e mapeamento das especificações de cada Bounded Context.

- [ ] **Step 2: Criar `studyapp-domain-builder/SKILL.md`**
Definir a skill com frontmatter e ciclo TDD passo a passo para construir agregados, portas e use cases sem acoplamento a frameworks.

- [ ] **Step 3: Criar `studyapp-docs-auditor/SKILL.md` e seu script executável `verify-docs.ps1`**
Implementar o script PowerShell que valida automaticamente se todos os wikilinks existem, se não há pipes desescapados em tabelas e se os totais de decisões, UCs e invariantes conferem.

---

### Task 6: Verificação Integrada e Auditoria Final

**Files:**
- Read/Test: Todos os novos arquivos e os 27 documentos de `docs/StudyApp/`.

- [ ] **Step 1: Executar o script de auditoria `verify-docs.ps1`**
Executar `.agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1` e confirmar código de saída 0 com relatório sem erros.

- [ ] **Step 2: Verificar limites de tamanho e estrutura do `.agents/`**
Verificar se nenhum arquivo de regra excede 24 KB e se todas as 3 skills estão no formato exigido.

