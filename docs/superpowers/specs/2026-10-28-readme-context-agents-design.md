# Design Spec: `README.md` (Human-First), `CONTEXT.md` (AI-First) e Ecossistema `.agents/`

**Data:** 2026-10-28  
**Status:** Aprovado  
**Escopo:** Criação da documentação raiz do projeto (`README.md`, `CONTEXT.md`, `AGENTS.md`) e configuração do diretório `.agents/` (regras e skills locais do workspace) seguindo as diretrizes nativas do Google Antigravity (`agy-customizations` e `writing-skills`).

---

## 1. Contexto e Objetivo

Com a conclusão integral dos 27 artefatos de especificação, modelagem DDD e arquitetura em `docs/StudyApp/` (compreendendo 1 SRS, 7 registros de decisão com 40 decisões formais, 7 especificações totalizando 62 casos de uso, 7 modelos de domínio/context map e 5 especificações de arquitetura com 91 invariantes e 17 tabelas SQLite), o projeto entra na transição da **Fase 1 (Especificação e Arquitetura Pré-Código)** para a **Fase 2 (Implementação da Stack `Tauri 2 + Rust + React + TypeScript + SQLite`)**.

Para suportar essa transição com máxima eficiência tanto para desenvolvedores humanos quanto para agentes de codificação (Antigravity IDE/CLI, subagentes e ferramentas compatíveis), este design define três entregas complementares:

1. **`README.md` (Otimizado para Humanos):** Portal de entrada do repositório com visão do produto, funcionalidades por módulo, arquitetura hexagonal, stack tecnológica, guia navegável pelos 27 documentos de `docs/StudyApp/` e roadmap de implementação.
2. **`CONTEXT.md` (Otimizado para IAs):** Mapa técnico de alta densidade e baixo custo de tokens (< 15 KB) com restrições arquiteturais pétreas, contrato de fronteira `TypeScript ↔ Rust`, registro dos 8 Bounded Contexts (`BC-01`..`BC-08`), tabela de roteamento tarefa → especificação e resumo do schema SQLite/HLC.
3. **`AGENTS.md` e `.agents/` (Ecossistema Nativo Antigravity):**
   - `AGENTS.md` na raiz do repositório como ponte de carregamento automático (`@[CONTEXT.md](CONTEXT.md)`) respeitando o limite de `24 KB` por arquivo de regra do Antigravity.
   - `.agents/rules/` contendo regras modulares para arquitetura Hexagonal/DDD e convenções de documentação Obsidian.
   - `.agents/skills/` contendo 3 skills locais sob demanda (*progressive disclosure*) para navegação nas especificações, implementação TDD do domínio/aplicação e auditoria automatizada da documentação.

---

## 2. Arquitetura da Solução (Progressive Disclosure)

```mermaid
flowchart TB
    subgraph ROOT["Raiz do Repositório"]
        README["README.md<br/>(Human-First: Visão, Stack, Índice Navegável)"]
        CONTEXT["CONTEXT.md<br/>(AI-First: Mapa Técnico, BCs, Invariantes, SQLite)"]
        AGENTS_MD["AGENTS.md<br/>(Regra Hierárquica Raiz -> inclui CONTEXT.md)"]
    end

    subgraph DOT_AGENTS[".agents/ (Customizações do Workspace Antigravity)"]
        subgraph RULES[".agents/rules/ (Regras Contextuais)"]
            R_ARCH["architecture-and-ddd.md"]
            R_DOCS["documentation-conventions.md"]
        end

        subgraph SKILLS[".agents/skills/ (Skills On-Demand)"]
            S_NAV["studyapp-spec-navigator/SKILL.md"]
            S_DOM["studyapp-domain-builder/SKILL.md"]
            S_AUD["studyapp-docs-auditor/SKILL.md + scripts/verify-docs.ps1"]
        end
    end

    subgraph DOCS["docs/StudyApp/ (27 Artefatos Autoritativos)"]
        SRS["requirements/SRS.md"]
        DEC["decisions/*.md (40 Decisões)"]
        UC["modeling/usecases/*.md (62 Casos de Uso)"]
        DOM["modeling/domain/*.md (Modelos Táticos + Context Map)"]
        ARCH["architecture/*.md (Sistema, IA, Sync, SQLite, Segurança/UI)"]
    end

    AGENTS_MD --> CONTEXT
    CONTEXT --> DOCS
    README --> DOCS
    S_NAV --> DOCS
    S_DOM --> DOCS
    S_AUD --> DOCS
```

### Princípios de Design Aplicados

1. **Separação de Audiência (`README.md` vs. `CONTEXT.md`):**
   - Humanos precisam de contexto visual, motivação do produto, explicação progressiva e links clicáveis organizados por tema.
   - Agentes de IA precisam de tabelas densas, identificadores exatos (`BC-01..08`, `K-01..07`, `Q-01..11`, `S-01..06`, `A-01..12`, `P-01..10`, `M-01..10`, `AI-01..12`, `L-01..11`, `Y-01..12`), caminhos de arquivos explícitos e regras imperativas sem ambiguidade.
2. **Conformidade com Limites do Motor Antigravity (`agy-customizations`):**
   - Cada arquivo de regra (`AGENTS.md`, `.agents/rules/*.md`) deve permanecer estritamente abaixo do limite de `24.000 bytes` (após expansão de includes `@[label](path)`), preservando o orçamento agregado de `20.000 tokens` (`defaultRulesBudget`).
   - Procedimentos extensos (como checklists de implementação por Bounded Context ou scripts de verificação de wikilinks/pipes) ficam encapsulados em `.agents/skills/<skill-name>/SKILL.md`, onde apenas `name` e `description` são injetados inicialmente no prompt do sistema (*progressive disclosure*).

---

## 3. Especificação Detalhada dos Componentes

### 3.1. `README.md` (Otimizado para Humanos)

* **Público-alvo:** Desenvolvedores, arquitetos e revisores humanos.
* **Seções Obrigatórias:**
  1. **Título, Subtítulo e Badges de Status:** Identificação clara do **StudyApp** como plataforma *local-first* e *offline-first* de estudos orientada a questões, simulados, diagnóstico de pontos fracos, materiais com RAG híbrido e assistência de IA com *anti-spoiler*.
  2. **Visão Geral e Diferenciais Funcionais:**
     - Organização do conhecimento em Grafo Acíclico Dirigido (DAG) de pré-requisitos (`BC-01`).
     - Banco de questões versionado com revisão retroativa de gabarito e simulados cronometrados (`BC-01`, `BC-02`).
     - Diagnóstico explicável de pontos fracos com agregação ascendente no DAG (`BC-03`).
     - Repositório local de materiais (PDF, Markdown, EPUB, DOCX, TXT) com busca híbrida BM25 + Embeddings ONNX (`BC-04`).
     - Assistente de IA configurável (BYOK/OAuth) com bloqueio *anti-spoiler* durante tentativas ativas, *staging* de escrita para aprovação humana e extensibilidade via Skills e servidores MCP em sandbox (`BC-05`).
     - Lixeira com retenção configurável, pacotes `.studybackup` (ZIP + Zstd) e sincronização multi-dispositivo via Google Drive (`appDataFolder`) com relógio lógico híbrido (HLC) e criptografia ponta a ponta opcional (`BC-06`, `BC-07`).
  3. **Arquitetura e Stack Tecnológica:**
     - Diagrama Mermaid da Arquitetura Hexagonal (`Ports & Adapters`) + DDD Tático.
     - Tabela da Stack:
       - **Domínio Puro & Aplicação:** `TypeScript 5.x` + `Zod` (zero dependências de infraestrutura em `src/domain/`).
       - **Apresentação / UI Multiplataforma:** `React` + `Zustand` (Desktop Windows/Linux/macOS e Android).
       - **Core Nativo & IPC:** `Tauri 2` + `Rust` (extração PDF, chunking, embeddings ONNX locais, cofre Keystore/Keychain, criptografia XChaCha20-Poly1305/AES-GCM e backups).
       - **Persistência Local:** `SQLite` (`WAL`, `FTS5`, `SQLCipher` opcional com derivação `Argon2id`).
  4. **Índice Completo da Documentação (`docs/StudyApp/`):**
     - Tabela estruturada com links relativos para todos os **27 documentos** divididos em:
       - Requisitos (`SRS.md`)
       - Modelos Estratégicos (`modelo-conceitual.md`, `context-map.md`)
       - Recortes por Bounded Context (`BC-01` a `BC-07`: Decisões + Casos de Uso + Modelo de Domínio/Arquitetura)
       - Arquitetura Transversal e `BC-08` (`arquitetura-sistema.md`, `persistencia-sqlite.md`, `seguranca-observabilidade-ui.md`)
  5. **Estrutura de Diretórios do Repositório:**
     - Árvore documentando `app/`, `docs/StudyApp/`, `docs/superpowers/`, `.agents/`, `AGENTS.md`, `CONTEXT.md` e `README.md`.
  6. **Status Atual e Próximos Marcos (Roadmap):**
     - Checklist mostrando a Fase 1 (Especificação e Modelagem DDD — 100% Concluída) e os passos da Fase 2 (Bootstrap `app/`, Schema SQLite `V001`, implementação incremental `BC-01` → `BC-08`).

---

### 3.2. `CONTEXT.md` (Otimizado para Agentes de IA)

* **Público-alvo:** LLMs e agentes autônomos de engenharia de software.
* **Orçamento de Tamanho:** Entre `6 KB` e `14 KB` (garantindo que `AGENTS.md` + `@[CONTEXT.md](CONTEXT.md)` fique folgadamente abaixo do teto de `24 KB`).
* **Seções Obrigatórias:**
  1. **System Identity & Core Architecture:** Resumo executivo técnico (Local-First, Offline-First, Hexagonal Architecture + Tactical DDD, `React/TS/Zustand/Zod` + `Tauri 2/Rust` + `SQLite/FTS5/SQLCipher`).
  2. **Non-Negotiable Architectural Guardrails (Hard Rules):**
     - Pureza absoluta de `app/src/domain/` (proibido importar `tauri`, `sqlite`, `react`, `zustand`, `fetch` ou SDKs externos).
     - Controle transacional explícito via porta `UnitOfWork` em `app/src/application/`, despachando eventos de domínio no `InProcessEventBus` somente após `commit()`.
     - Separação estrita entre **Estado Primário Sincronizável** (14 tabelas SQLite com `hlc_timestamp`, `updated_at`, `deleted_at`) e **Estado Derivado Local** (`derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`), que nunca trafega na sincronização nem bloqueia backups.
     - Segurança e IA: chaves de API/tokens OAuth residem exclusivamente no Keystore/Keychain nativo via Rust (nunca em SQLite em texto claro ou em `SyncedSettings`); agentes de IA operam sob filtro `AntiSpoilerPolicy` (`AI-03`) e toda mutação proposta por IA passa por `StagedOperation` (`AI-05`) exigindo aprovação humana.
  3. **Bounded Contexts Master Matrix (`BC-01`..`BC-08`):**
     - Tabela relacionando cada `BC` aos seus Agregados Raiz, Prefixos de Decisão (`D`, `DS`, `DD`, `DM`, `DA`, `DL`, `DY`), Faixas de Casos de Uso (`UC-01`..`UC-62`), Prefixos de Invariantes (`K`, `Q`, `S`, `A`, `P`, `M`, `AI`, `L`, `Y`) e caminhos exatos dos documentos em `docs/StudyApp/`.
  4. **Task-to-Spec Routing Guide:**
     - Instruções diretas de quais arquivos de `docs/StudyApp/` o agente deve ler antes de alterar ou implementar qualquer funcionalidade (evitando adivinhações ou leitura desnecessária de todos os 27 arquivos de uma só vez).
  5. **SQLite Schema & Sync Quick Reference:**
     - Lista das 17 tabelas (14 sincronizáveis + 3 derivadas), estratégias de resolução de conflito (`LWW`, `Set-Union`, `Append-Only`) e pragmas obrigatórios (`WAL`, `foreign_keys = ON`, `trusted_schema = OFF`).

---

### 3.3. `AGENTS.md` e Diretório `.agents/`

Seguindo rigorosamente a especificação da skill nativa `agy-customizations` (`SKILL.md`, `docs/rules.md`, `docs/skills.md`) e `writing-skills`:

1. **`AGENTS.md` (Raiz do Workspace):**
   - Sem frontmatter YAML (conforme regra do Antigravity para `AGENTS.md` standalone).
   - Inclui o contexto técnico central via `@[CONTEXT.md](CONTEXT.md)`.
   - Define o protocolo operacional de agentes no repositório:
     1. Consultar a tabela de roteamento do `CONTEXT.md` antes de planejar/codificar.
     2. Usar as skills locais de `.agents/skills/` quando aplicável (`studyapp-spec-navigator`, `studyapp-domain-builder`, `studyapp-docs-auditor`).
     3. Preservar 100% dos invariantes formais e manter rastreabilidade com `SRS.md`.
2. **`.agents/rules/architecture-and-ddd.md`:**
   - Regra focada na estrutura de código de `app/` (camadas `domain`, `application`, `infrastructure`, `presentation` e `src-tauri`), contratos de eventos de domínio, imutabilidade de snapshots (`AttemptQuestionSnapshot`, `AnswerRevision`) e proibições de acoplamento.
3. **`.agents/rules/documentation-conventions.md`:**
   - Regra focada na edição de arquivos Markdown em `docs/StudyApp/`: sintaxe de wikilinks do Obsidian (`[[Arquivo#Secao|Label]]`), obrigatoriedade de escapar pipes (`\|`) dentro de células de tabelas Markdown, validação de blocos Mermaid e manutenção dos IDs sequenciais de decisões, casos de uso e invariantes.
4. **`.agents/skills/studyapp-spec-navigator/SKILL.md`:**
   - Frontmatter YAML válido (`name: studyapp-spec-navigator`, `description` em terceira pessoa indicando quando ativar).
   - Guia passo a passo e catálogo indexado dos 27 documentos de `docs/StudyApp/` com as seções-chave e invariantes de cada Bounded Context para consulta rápida sob demanda.
5. **`.agents/skills/studyapp-domain-builder/SKILL.md`:**
   - Frontmatter YAML válido (`name: studyapp-domain-builder`, `description` em terceira pessoa).
   - Workflow TDD para implementar ou modificar agregados, Value Objects, Use Cases, repositórios SQLite e comandos Tauri IPC respeitando os 91 invariantes, `UnitOfWork`, geração de `hlc_timestamp` e testes unitários/integração.
6. **`.agents/skills/studyapp-docs-auditor/SKILL.md` + `.agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`:**
   - Frontmatter YAML válido (`name: studyapp-docs-auditor`, `description` em terceira pessoa).
   - Script executável em PowerShell (`verify-docs.ps1`) que verifica automaticamente nos 27 arquivos de `docs/StudyApp/`:
     - Existência de todos os arquivos-alvo de wikilinks `[[...]]`;
     - Ausência de pipes não escapados dentro de wikilinks em tabelas Markdown;
     - Contagem esperada de decisões (40), casos de uso (62), invariantes (91) e tabelas DDL (17).
   - Nota: Aproveitaremos a execução desta skill/script para corrigir os 4 pipes legados em `docs/StudyApp/modeling/domain/modelo-conceitual.md` e alinhar os checkboxes pendentes nos planos `01` e `04`, deixando o repositório 100% verde no auditor.

---

## 4. Critérios de Aceitação e Verificação

1. **`README.md`** criado na raiz, claro, escaneável por humanos, contendo diagrama Mermaid de arquitetura, stack tecnológica completa e links válidos para todos os 27 documentos de `docs/StudyApp/`.
2. **`CONTEXT.md`** criado na raiz, otimizado para consumo por IA, com tamanho `< 15 KB`, cobrindo os 8 Bounded Contexts, 91 invariantes (por faixa/prefixo e localização), 17 tabelas SQLite e regras de negócio/arquitetura.
3. **`AGENTS.md`** na raiz + `.agents/rules/*.md` respeitando o limite de `24 KB` por arquivo documentado em `agy-customizations`.
4. **3 Skills em `.agents/skills/*/SKILL.md`** com frontmatter YAML válido (`name` em kebab-case e `description` em terceira pessoa) seguindo `agy-customizations/docs/skills.md` e `writing-skills`.
5. **Script `.agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1`** executando com código de saída `0` (zero wikilinks quebrados e zero pipes não escapados em tabelas em todo `docs/StudyApp/`).

