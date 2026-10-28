# StudyApp — Plataforma Local-First & Offline-First de Estudos e Simulados

[![Fase do Projeto](https://img.shields.io/badge/Fase%201-Especifica%C3%A7%C3%A3o%20100%25-brightgreen.svg)](#6-roadmap-e-status-do-projeto)
[![Arquitetura](https://img.shields.io/badge/Arquitetura-Hexagonal%20%7C%20DDD%20T%C3%A1tico-blue.svg)](#3-arquitetura-e-stack-tecnol%C3%B3gica)
[![Plataformas](https://img.shields.io/badge/Plataformas-Desktop%20%7C%20Android-informational.svg)](#1-vis%C3%A3o-geral)
[![Paradigma](https://img.shields.io/badge/Paradigma-Local--First%20%7C%20Offline--First-orange.svg)](#2-diferenciais-e-m%C3%B3dulos-do-sistema)
[![Core Nativo](https://img.shields.io/badge/Core-Tauri%202%20%2B%20Rust-red.svg)](#3-arquitetura-e-stack-tecnol%C3%B3gica)
[![Frontend](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript%20%2B%20Zustand-cyan.svg)](#3-arquitetura-e-stack-tecnol%C3%B3gica)
[![Persistência](https://img.shields.io/badge/Database-SQLite%20(WAL%20%2B%20FTS5)-blueviolet.svg)](#3-arquitetura-e-stack-tecnol%C3%B3gica)

O **StudyApp** é uma plataforma de alta performance para preparação de estudos, resolução de questões e execução de simulados, projetada sob os paradigmas **Local-First** e **Offline-First**. 

Projetado para estudantes e candidatos que necessitam de foco absoluto, velocidade instantânea de navegação e soberania completa sobre seus dados, o StudyApp combina a robustez e segurança de uma aplicação desktop nativa (Tauri 2 + Rust) com uma interface ágil e reativa (React + TypeScript + Zustand), integrando Inteligência Artificial contextualizada com proteção estrita contra *spoilers* de gabarito e busca semântica local via RAG híbrido.

---

## 1. Visão Geral

Ao contrário de plataformas convencionais que dependem de conexão permanente à internet e bancos de dados remotos em nuvens proprietárias, o StudyApp adota o princípio de **soberania de dados locais**:

* **Execução 100% Local e Autônoma:** Todos os seus cadernos, árvores de disciplinas, bancos de questões, notas, materiais em PDF e históricos de simulados residem diretamente no seu dispositivo em banco de dados SQLite de alta velocidade.
* **Privacidade e Sem Custos Ocultos:** Suas anotações e documentos não são transferidos para servidores de terceiros para treinamento de modelos. Chaves de API (Google Gemini) são mantidas exclusivamente no cofre nativo de credenciais do seu sistema operacional (*OS Keychain/Keyring*).
* **Nuvem Pessoal como Transporte:** O aplicativo não exige criação de conta em servidores proprietários. A sincronização multi-dispositivo opcional utiliza o seu próprio **Google Drive** (`appDataFolder`) com ordenação causal via Relógio Lógico Híbrido (HLC) e criptografia ponta a ponta (E2EE).

---

## 2. Diferenciais e Módulos do Sistema

O sistema foi rigorosamente modelado através de **Domain-Driven Design (DDD)** dividido em 8 Bounded Contexts interdependentes mas desacoplados:

### 🧠 Organização do Conhecimento em Grafo DAG (`BC-01`)
* Modelagem hierárquica e relacional em **Grafo Acíclico Dirigido (DAG)** de pré-requisitos entre disciplinas, assuntos e subassuntos.
* Permite visualizar dependências conceituais ("para dominar *Controle de Constitucionalidade*, domine antes *Processo Legislativo*") e estruturar planos de estudo adaptativos.
* Classificação temática unificada para questões e materiais.

### 📝 Banco de Questões e Simulados Auditáveis (`BC-01`, `BC-02`)
* Banco de questões com múltiplos formatos: múltipla escolha, certo/errado, assertivas combinadas e discursivas abertas.
* **Imutabilidade Histórica com Snapshotting:** Ao resolver um simulado, as questões respondidas são congeladas em um `QuestionSnapshot` imutável. Se o gabarito ou o enunciado de uma questão for editado futuramente, o sistema oferece recálculo histórico controlado e transparente via `AnswerRevision`, sem corromper a fidelidade da tentativa original.
* Modo de simulação com contagem regressiva rigorosa, pausa justificada, controle de tempo por questão e bloqueio total de gabaritos imediatos até o término da prova.

### 🎯 Diagnóstico Explicável de Pontos Fracos (`BC-03`)
* Detecção determinística e transparente de deficiências de aprendizagem com base em 4 dimensões combinadas: taxa de erro recente, persistência temporal de erros, impacto em pré-requisitos descendentes e peso em simulados.
* **Propagação Ascendente no Grafo DAG:** Erros recorrentes em subassuntos específicos alertam a disciplina-raiz sobre a lacuna conceitual.
* Geração com 1 clique de simulados de recuperação inteligentes, selecionando questões inéditas ou erradas focadas exatamente nos seus nós fracos.

### 📚 Repositório de Materiais com RAG Local Híbrido (`BC-04`)
* Indexação de materiais de estudo em múltiplos formatos (PDF, Markdown, EPUB, DOCX e TXT).
* **Busca Híbrida BM25 + Embeddings Vetoriais Locais:** Combinação do poder de busca exata e booleana do SQLite FTS5 com busca semântica em Rust via ONNX Runtime local (modelo `all-MiniLM-L6-v2`), operando 100% offline sem custos por requisição de embedding.
* Resumos e citações com vínculo direto à página e parágrafo de origem (`RAGReference`).

### 🤖 Assistente de IA com Bloqueio Anti-Spoiler e Staging (`BC-05`)
* Integração direta com Google Gemini sob modelo BYOK (*Bring Your Own Key*) ou autenticação OAuth nativa.
* **Política Anti-Spoiler (`AI-03`):** Durante uma tentativa de simulado em andamento, a IA é estritamente proibida de fornecer respostas diretas ou enunciar a alternativa correta; ela atua como um tutor socrático que sugere reflexões e conceitos teóricos sem queimar a questão.
* **Staging de Operações (`AI-05`):** Toda ação de mutação sugerida pela IA (criação de novas questões a partir de textos, geração de flashcards ou edição de materiais) é isolada em rascunhos para aprovação humana explícita antes de tocar o banco de dados.
* Extensibilidade através de Skills modulares e servidores MCP (*Model Context Protocol*) em ambiente controlado.

### 📦 Lixeira em Dois Estágios e Backups `.studybackup` (`BC-06`)
* Exclusão não destrutiva com máquina de estados de Lixeira (`Active` $\rightarrow$ `Trashed` $\rightarrow$ `Purged`), restauração em lote por lote de exclusão (`TrashBatchId`) e retenção temporal configurável.
* Pacotes abertos de backup `.studybackup` (arquivos ZIP encapsulados com compressão ultrarrápida Zstandard), contendo o banco SQLite íntegro, metadados JSON e anexos binários, com garantia de snapshot pré-restauração (`pre_restore`) para proteção contra perdas acidentais.

### 🔄 Sincronização Multi-Dispositivo E2EE via Google Drive (`BC-07`)
* Sincronização sem necessidade de servidores proprietários rodando 24/7: os dispositivos trocam deltas na pasta de aplicação oculta (`appDataFolder`) do Google Drive do usuário.
* **Relógio Lógico Híbrido (HLC):** Ordenação temporal estrita de alterações em ambientes distribuídos, imune a desvios de relógio de hardware.
* Resolução determinística de conflitos (*Last-Write-Wins* causal por campo, junção *Set-Union* para coleções de tags) e tombstones auditáveis.
* Criptografia ponta a ponta opcional (*Zero-Knowledge*): dados cifrados com XChaCha20-Poly1305 antes de sair da sua máquina.

### 🛡️ Configurações, Segurança e Identidade Local (`BC-08`)
* Segregação clara entre configurações sincronizáveis (`SyncedSettings`, como pesos de pontos fracos e modelo de IA) e preferências locais do hardware (`LocalDeviceSettings`, como densidade de interface, tema escuro, zoom e biometria).
* Armazenamento de segredos exclusivamente em Keychains nativos de sistema operacional (Windows Credential Manager, Secret Service no Linux, Keychain no macOS e Keystore no Android).

---

## 3. Arquitetura e Stack Tecnológica

O StudyApp adota a **Arquitetura Hexagonal (*Ports & Adapters*)** complementada por padrões táticos de **Domain-Driven Design (DDD)**. A fronteira entre o código em TypeScript e o core de baixo nível em Rust é estritamente desacoplada através do IPC do Tauri 2:

```mermaid
flowchart TB
    subgraph UI["Camada de Apresentação (React + Zustand)"]
        V["Views / Telas Multiplataforma<br/>(Dashboard, Questões, Simulados, Desempenho, RAG, IA, Configurações)"]
        S["Zustand Stores<br/>(Cache de Leitura e Estado de UI Reativo)"]
    end

    subgraph APP["Camada de Aplicação (TypeScript Puro)"]
        UC["Casos de Uso (UC-01 a UC-62)<br/>(Application Services & Command Handlers)"]
        UOW["UnitOfWork Port<br/>(Demarcação Transacional Atômica)"]
        BUS["InProcessEventBus<br/>(Despacho de Eventos de Domínio Pós-Commit)"]
    end

    subgraph DOM["Camada de Domínio Puro (TypeScript - Zero Dependências Externas)"]
        AGG["Agregados e Entidades de Domínio<br/>(Discipline, Question, Simulation, Attempt, WeakPoint, StudyMaterial)"]
        POL["Políticas e Invariantes Formais<br/>(AntiSpoilerPolicy, DAGValidationPolicy, 91 Invariantes)"]
    end

    subgraph INFRA["Camada de Infraestrutura (TypeScript Adapters + Tauri IPC -> Rust)"]
        REPO["Repositórios SQLite & Projeções Derivadas<br/>(Transações ACID, WAL, HLC Timestamping)"]
        AI_ADAPT["GeminiProvider (AIProvider Port)<br/>(BYOK, Chamadas Streaming, Limite de Tokens)"]
        SYNC_ADAPT["GoogleDriveSyncProvider (SyncProvider Port)<br/>(Upload/Download Deltas em appDataFolder)"]
        RAG_NATIVE["Motor Nativo Rust<br/>(Extração PDF, Chunking, Embeddings ONNX e FTS5)"]
        SEC_NATIVE["Cofre e Criptografia Rust<br/>(OS Keyring, Derivação Argon2id, Cifras XChaCha20/AES-GCM)"]
    end

    V --> S
    S --> UC
    UC --> AGG
    UC --> POL
    UC --> UOW
    UOW --> BUS
    REPO ..|> UOW
    REPO --> RAG_NATIVE
    AI_ADAPT --> SEC_NATIVE
    SYNC_ADAPT --> SEC_NATIVE
```

### Regras Arquiteturais Fundamentais

1. **Pureza Absoluta do Domínio (`src/domain/`):** A camada de domínio não possui nenhuma dependência de infraestrutura, bancos de dados, React, Zustand ou APIs do Tauri/Node.js. Todas as entidades, Value Objects e 91 invariantes são expressos em TypeScript puro com validação via Zod.
2. **Controle Transacional via `UnitOfWork`:** Casos de uso manipulam agregados e submetem alterações por meio da porta `UnitOfWork`. Eventos de domínio são enfileirados e apenas disparados no barramento após a confirmação (`commit`) da transação SQLite.
3. **Segregação de Tabelas Primárias vs. Derivadas:** O banco SQLite conta com 14 tabelas de estado primário sincronizável (com colunas `hlc_timestamp`, `updated_at` e `deleted_at`) e 3 tabelas derivadas locais (`derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`), que podem ser recalculadas a quente a qualquer momento sem poluir a sincronização.

### Tabela da Stack Tecnológica Oficial

| Camada / Responsabilidade | Tecnologias Principais | Papel e Justificativa no Estudo |
|---|---|---|
| **Frontend & Apresentação** | React 19, TypeScript 5.x, Zustand, Tailwind CSS | Interface reativa ultrarrápida, stores desacopladas, layouts responsivos adaptados para Desktop e telas móveis Android. |
| **Validação & Contratos** | Zod | Schemas de validação estritos para DTOs, payloads de Casos de Uso, leitura de JSONs e fronteiras IPC. |
| **Domínio Puro** | TypeScript puro | 8 Bounded Contexts, agregados isolados, políticas de negócio e cumprimento dos 91 invariantes formais. |
| **Aplicação** | TypeScript puro | 62 Casos de Uso estruturados, porta `UnitOfWork`, orquestração de transações e despacho de eventos em memória. |
| **Runtime Desktop & Mobile** | Tauri 2 (Rust) | Binário enxuto (< 30 MB), baixo consumo de memória RAM, segurança de processos e ponte IPC com validação tipada. |
| **Processamento Pesado & IA Local** | Rust + ONNX Runtime (`ort`) | Extração de texto de PDFs, chunking semântico determinístico, geração de embeddings vetoriais locais e hashing Blake3. |
| **Persistência Local** | SQLite (WAL mode, FTS5) | 17 tabelas relacionais com integridade referencial ativa (`foreign_keys = ON`), busca textual avançada BM25 e alta taxa de IOPS. |
| **Segurança & Criptografia** | SQLCipher opcional, Rust (`keyring`, `ring`, `aes-gcm`, `chacha20poly1305`, `argon2`) | Armazenamento de tokens no cofre nativo do SO, proteção de banco local e suporte a sincronização com cifra de conhecimento zero (*Zero-Knowledge*). |
| **Provedores de Nuvem** | Google Drive API (`appDataFolder`) | Troca de dados em nuvem do próprio usuário, eliminando a dependência de infraestrutura centralizada. |
| **Toolchain & Qualidade** | pnpm, Cargo, Vitest, cargo test, Biome / ESLint | Build reproduzível com lockfiles congelados, suíte de testes unitários instantâneos e linting estrito. |

---

## 4. Mapa de Navegação da Documentação

A especificação completa do StudyApp é composta por **27 documentos técnicos exaustivos** localizados no diretório [`docs/StudyApp/`](docs/StudyApp/), estruturados segundo o padrão DDD e divididos em requisitos, modelos estratégicos, decisões, casos de uso, modelos táticos e arquitetura transversal:

| Bounded Context / Módulo | Documento | Categoria | Escopo e Conteúdo Principal |
|---|---|---|---|
| **Geral / Requisitos** | [SRS.md](docs/StudyApp/requirements/SRS.md) | Especificação de Requisitos | Documento de Requisitos de Software consolidado (150 RFs, 28 RNs, 16 RNFs). |
| **Modelagem Estratégica** | [modelo-conceitual.md](docs/StudyApp/modeling/domain/modelo-conceitual.md) | Domínio Estratégico | Modelo conceitual de entidades, relacionamentos e visão geral do domínio de estudos. |
| **Modelagem Estratégica** | [context-map.md](docs/StudyApp/modeling/domain/context-map.md) | Arquitetura DDD | Mapa de Contextos Delimitados (BC-01 a BC-08), Shared Kernel e padrões de integração. |
| **BC-01: Conhecimento e Questões** | [decisoes-organizacao-conhecimento.md](docs/StudyApp/decisions/decisoes-organizacao-conhecimento.md) | Decisões Arquiteturais | Decisões formais `D-01` a `D-07` (Grafo DAG, banco de questões, estados e taxonomias). |
| **BC-01: Conhecimento e Questões** | [organizacao-conhecimento.md](docs/StudyApp/modeling/usecases/organizacao-conhecimento.md) | Casos de Uso | Especificação dos casos de uso `UC-01` a `UC-14` (Gestão do DAG e catálogo de questões). |
| **BC-01: Conhecimento e Questões** | [modelo-dominio-questoes.md](docs/StudyApp/modeling/domain/modelo-dominio-questoes.md) | Modelo de Domínio | Agregados `Discipline`, `Subject`, `Question` e invariantes formais `K-01..07` e `Q-01..11`. |
| **BC-02: Simulados e Tentativas** | [decisoes-simulados-tentativas.md](docs/StudyApp/decisions/decisoes-simulados-tentativas.md) | Decisões Arquiteturais | Decisões formais `DS-01` a `DS-06` (Snapshots, recálculo histórico, cronometragem). |
| **BC-02: Simulados e Tentativas** | [simulados-tentativas.md](docs/StudyApp/modeling/usecases/simulados-tentativas.md) | Casos de Uso | Especificação dos casos de uso `UC-15` a `UC-24` (Criação, execução e auditoria de simulados). |
| **BC-02: Simulados e Tentativas** | [modelo-dominio-simulados.md](docs/StudyApp/modeling/domain/modelo-dominio-simulados.md) | Modelo de Domínio | Agregados `Simulation`, `Attempt`, `AnswerRevision` e invariantes formais `S-01..06` e `A-01..12`. |
| **BC-03: Desempenho e Pontos Fracos** | [decisoes-desempenho-pontos-fracos.md](docs/StudyApp/decisions/decisoes-desempenho-pontos-fracos.md) | Decisões Arquiteturais | Decisões formais `DD-01` a `DD-05` (Algoritmo de diagnóstico, 4 fatores e propagação no DAG). |
| **BC-03: Desempenho e Pontos Fracos** | [desempenho-pontos-fracos.md](docs/StudyApp/modeling/usecases/desempenho-pontos-fracos.md) | Casos de Uso | Especificação dos casos de uso `UC-25` a `UC-31` (Diagnóstico, métricas e simulados de recuperação). |
| **BC-03: Desempenho e Pontos Fracos** | [modelo-dominio-desempenho.md](docs/StudyApp/modeling/domain/modelo-dominio-desempenho.md) | Modelo de Domínio | Agregado `WeakPoint`, projeção `derived_weak_points` e invariantes formais `P-01..10`. |
| **BC-04: Materiais e RAG Local** | [decisoes-materiais-rag.md](docs/StudyApp/decisions/decisoes-materiais-rag.md) | Decisões Arquiteturais | Decisões formais `DM-01` a `DM-06` (Chunking determinístico, modelo ONNX local e BM25). |
| **BC-04: Materiais e RAG Local** | [materiais-rag.md](docs/StudyApp/modeling/usecases/materiais-rag.md) | Casos de Uso | Especificação dos casos de uso `UC-32` a `UC-40` (Upload, indexação híbrida e consulta de materiais). |
| **BC-04: Materiais e RAG Local** | [modelo-dominio-materiais-rag.md](docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md) | Modelo de Domínio | Agregado `StudyMaterial`, chunks vetoriais e invariantes formais `M-01..10`. |
| **BC-05: IA, Agentes e Skills** | [decisoes-ia-agentes-skills.md](docs/StudyApp/decisions/decisoes-ia-agentes-skills.md) | Decisões Arquiteturais | Decisões formais `DA-01` a `DA-05` (Política anti-spoiler, sandbox MCP e governança de tokens). |
| **BC-05: IA, Agentes e Skills** | [ia-agentes-skills.md](docs/StudyApp/modeling/usecases/ia-agentes-skills.md) | Casos de Uso | Especificação dos casos de uso `UC-41` a `UC-49` (Tutor socrático, staging de escrita e skills). |
| **BC-05: IA, Agentes e Skills** | [arquitetura-ia-skills.md](docs/StudyApp/architecture/arquitetura-ia-skills.md) | Arquitetura | Arquitetura do orquestrador de IA, sandboxing e invariantes formais `AI-01..12`. |
| **BC-06: Ciclo de Vida e Backup** | [decisoes-ciclo-vida-importacao-backup.md](docs/StudyApp/decisions/decisoes-ciclo-vida-importacao-backup.md) | Decisões Arquiteturais | Decisões formais `DL-01` a `DL-06` (Lixeira transacional, formato `.studybackup` e snapshots). |
| **BC-06: Ciclo de Vida e Backup** | [ciclo-vida-importacao-backup.md](docs/StudyApp/modeling/usecases/ciclo-vida-importacao-backup.md) | Casos de Uso | Especificação dos casos de uso `UC-50` a `UC-57` (Lixeira, importação/exportação e restauração atômica). |
| **BC-06: Ciclo de Vida e Backup** | [modelo-ciclo-vida-importacao-backup.md](docs/StudyApp/modeling/domain/modelo-ciclo-vida-importacao-backup.md) | Modelo de Domínio | Agregados `TrashEntry`, `BackupSnapshot` e invariantes formais `L-01..11`. |
| **BC-07: Sincronização** | [decisoes-sincronizacao.md](docs/StudyApp/decisions/decisoes-sincronizacao.md) | Decisões Arquiteturais | Decisões formais `DY-01` a `DY-05` (HLC, reconciliação de conflitos, criptografia E2EE). |
| **BC-07: Sincronização** | [sincronizacao.md](docs/StudyApp/modeling/usecases/sincronizacao.md) | Casos de Uso | Especificação dos casos de uso `UC-58` a `UC-62` (Sessões de sync, resolução e reconciliação Google Drive). |
| **BC-07: Sincronização** | [arquitetura-sincronizacao.md](docs/StudyApp/architecture/arquitetura-sincronizacao.md) | Arquitetura | Protocolo de sincronização distribuída, modelo HLC e invariantes formais `Y-01..12`. |
| **BC-08 & Transversal** | [arquitetura-sistema.md](docs/StudyApp/architecture/arquitetura-sistema.md) | Arquitetura | Arquitetura de camadas, fronteira TypeScript ↔ Rust e modelo de configurações (BC-08). |
| **Persistência / Transversal** | [persistencia-sqlite.md](docs/StudyApp/architecture/persistencia-sqlite.md) | Arquitetura de Dados | Esquema completo das 17 tabelas SQLite, índices FTS5, pragmas e mapeamento ORM/Repositórios. |
| **Segurança & UI / Transversal** | [seguranca-observabilidade-ui.md](docs/StudyApp/architecture/seguranca-observabilidade-ui.md) | Arquitetura de Suporte | Cofre OS Keychain, proteção biométrica/PIN, acessibilidade WCAG 2.1 AA e logs auditáveis. |

---

## 5. Estrutura de Diretórios do Repositório

O projeto é organizado de forma clara e modular, separando a base de documentação, o código da aplicação e o ecossistema de automações:

```text
Aplicativo de Estudos/
├── .agents/                                # Customizações de IA locais do workspace Antigravity
│   ├── rules/                              # Regras contextuais automáticas
│   │   ├── architecture-and-ddd.md         # Regras pétreas de isolamento e fronteiras de camadas
│   │   └── documentation-conventions.md    # Convenções Obsidian, wikilinks e tabelas Markdown
│   └── skills/                             # Skills locais sob demanda (Progressive Disclosure)
│       ├── studyapp-spec-navigator/        # Navegador interativo dos 27 documentos de especificação
│       ├── studyapp-domain-builder/        # Workflow TDD para Agregados, Use Cases e Repositórios
│       └── studyapp-docs-auditor/          # Auditoria automatizada de integridade documental
│           └── scripts/verify-docs.ps1     # Script executável de verificação de links e tabelas
├── .superpowers/                           # Planos executivos e relatórios de progresso SDD
├── app/                                    # Código-fonte da aplicação (Tauri 2 + React + Rust)
│   ├── src/                                # Frontend e Camadas de Aplicação/Domínio (TypeScript)
│   │   ├── domain/                         # Domínio Puro (Zero dependências externas, 91 invariantes)
│   │   ├── application/                    # Casos de Uso (UC-01 a UC-62) e UnitOfWork
│   │   ├── infrastructure/                 # Repositórios SQLite, Tauri IPC e Adaptadores Externos
│   │   └── presentation/                   # Componentes React 19, Tailwind CSS e Zustand Stores
│   └── src-tauri/                          # Core Nativo do Aplicativo (Rust)
│       ├── src/                            # Comandos IPC, extração PDF, ONNX Runtime, Keyring e SQLite
│       ├── Cargo.toml                      # Manifesto de dependências do Rust
│       └── tauri.conf.json                 # Configuração de janelas, permissões e plugins do Tauri 2
├── docs/                                   # Documentação de Engenharia e Especificações
│   ├── StudyApp/                           # 27 Documentos de Especificação, Decisões e Modelos DDD
│   │   ├── requirements/                   # SRS / Requisitos formais do sistema
│   │   ├── decisions/                      # Registros formais de decisões arquiteturais
│   │   ├── modeling/                       # Modelos de domínio tático e casos de uso
│   │   └── architecture/                   # Especificações de arquitetura, persistência e segurança
│   └── superpowers/                        # Especificações de design e planos detalhados de tarefas
├── AGENTS.md                               # Regra hierárquica raiz e protocolo operacional para agentes de IA
├── CONTEXT.md                              # Mapa técnico de alta densidade (< 15 KB) para agentes de IA
└── README.md                               # Este arquivo (Portal de entrada e visão human-first)
```

---

## 6. Roadmap e Status do Projeto

O desenvolvimento do StudyApp segue um planejamento rigoroso dividido em fases estruturadas:

### 🟢 Fase 1: Especificação e Modelagem Formal DDD (100% Concluída)
- [x] Elaboração e consolidação do Documento de Requisitos de Software ([SRS.md](docs/StudyApp/requirements/SRS.md)) com 150 RFs e 28 RNs.
- [x] Modelagem do [Context Map](docs/StudyApp/modeling/domain/context-map.md) delimitando os 8 Bounded Contexts e o Shared Kernel.
- [x] Formalização de 40 Decisões Arquiteturais em 7 registros temáticos (`D`, `DS`, `DD`, `DM`, `DA`, `DL`, `DY`).
- [x] Especificação exaustiva de 62 Casos de Uso (`UC-01` a `UC-62`).
- [x] Definição formal de 91 Invariantes de Negócio (`K`, `Q`, `S`, `A`, `P`, `M`, `AI`, `L`, `Y`).
- [x] Especificação da Arquitetura Transversal: Persistência SQLite (17 tabelas), Sincronização HLC/E2EE, IA/Skills e Segurança/UI.
- [x] Criação da infraestrutura de governança para agentes e desenvolvedores (`README.md`, `CONTEXT.md`, `AGENTS.md`, `.agents/`).

### 🟡 Fase 2: Bootstrap da Stack Tecnológica e Persistência Inicial (Próximo Marco)
- [ ] Inicialização da estrutura de monorepo/workspace em `app/` com `pnpm` e `Tauri 2`.
- [ ] Configuração do pipeline de TypeScript 5.x, React 19, Zustand e Tailwind CSS.
- [ ] Setup do runtime nativo em Rust (`src-tauri/`) com crates base (`rusqlite`, `ort`, `ring`, `keyring`).
- [ ] Implementação da migração inicial SQLite `V001__initial_schema.sql` (14 tabelas base + 3 derivadas).
- [ ] Implementação da porta e adaptador base de `UnitOfWork` com controle transacional e barramento de eventos.

### ⚪ Fase 3: Implementação Incremental por Bounded Context (Abordagem TDD)
- [ ] **Módulo 1 (`BC-01`):** Árvore DAG de conhecimento e gestão do banco de questões.
- [ ] **Módulo 2 (`BC-02`):** Criação e execução de simulados, snapshots e recálculo histórico de gabarito.
- [ ] **Módulo 3 (`BC-03`):** Motor determinístico de cálculo de pontos fracos e simulados de recuperação.
- [ ] **Módulo 4 (`BC-04`):** Parser de PDFs/Markdown, indexação vetorial ONNX local e busca FTS5.
- [ ] **Módulo 5 (`BC-05`):** Integração com Google Gemini, política anti-spoiler e fila de staging.
- [ ] **Módulo 6 (`BC-06`):** Máquina de estados de lixeira e empacotamento `.studybackup` (ZIP + Zstd).
- [ ] **Módulo 7 (`BC-07`):** Sincronização delta via Google Drive com relógio lógico híbrido (HLC).
- [ ] **Módulo 8 (`BC-08`):** Cofre nativo de credenciais, biometria/PIN e refinamento de interface.

---

## 7. Como Começar (Para Desenvolvedores e Agentes)

### Para Desenvolvedores Humanos
1. Comece explorando a especificação funcional em [SRS.md](docs/StudyApp/requirements/SRS.md).
2. Compreenda a divisão entre contextos delimitados em [context-map.md](docs/StudyApp/modeling/domain/context-map.md) e a arquitetura geral em [arquitetura-sistema.md](docs/StudyApp/architecture/arquitetura-sistema.md).
3. Consulte o esquema de dados em [persistencia-sqlite.md](docs/StudyApp/architecture/persistencia-sqlite.md) antes de criar novos fluxos de persistência.

### Para Agentes de IA (Antigravity e Subagentes)
* O arquivo `CONTEXT.md` (na raiz do repositório) foi projetado com máxima densidade de contexto técnico para guiar o planejamento e a codificação.
* Consulte sempre a **Tabela de Roteamento Tarefa $\rightarrow$ Especificação** em `CONTEXT.md` para ler apenas os documentos estritamente necessários antes de iniciar qualquer tarefa.
* Utilize as skills locais de `.agents/skills/` (`studyapp-spec-navigator`, `studyapp-domain-builder`, `studyapp-docs-auditor`) para garantir conformidade imediata com a arquitetura e os invariantes do projeto.
