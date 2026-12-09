# Arquitetura do Sistema e Gestão de Configurações (BC-08)

## 1. Objetivo e escopo

Este documento consolida a arquitetura tecnológica e organizacional do StudyApp, refinando a seção 18 e a seção 25 do [[SRS]] e especificando o modelo de configurações funcionais sincronizáveis vs locais do Bounded Context **Configurações, Segurança e Identidade Local (`BC-08`)** ([[SRS#RF-117 — Configurações|RF-117]] a [[SRS#RF-119 — Configurações locais|RF-119]], [[SRS#RN-26 — Configurações locais|RN-26]]).

## 2. Visão em Camadas e Fronteira TypeScript ↔ Rust (Tauri 2)

O aplicativo utiliza **Arquitetura Hexagonal (Ports & Adapters)** combinada com **DDD Tático**, distribuída entre o frontend (`React + TypeScript + Zustand + Zod`) e o core nativo (`Tauri 2 + Rust`):

```mermaid
flowchart TB
    subgraph UI["Camada de Apresentação (React + Zustand)"]
        V["Views / Páginas (Dashboard, Questões, Simulados, Desempenho, Materiais, IA, Configs)"]
        S["Zustand Stores (Estado de UI e Cache de Leitura)"]
    end

    subgraph APP["Camada de Aplicação (TypeScript)"]
        UC["Use Case Handlers / Application Services"]
        UOW["UnitOfWork Port (Controle Transacional)"]
    end

    subgraph DOM["Camada de Domínio Puro (TypeScript - Zero Dependências de Infra)"]
        AGG["Agregados, Value Objects, Políticas e Eventos (BC-01 a BC-08)"]
    end

    subgraph INFRA["Camada de Infraestrutura (TypeScript Adapters + Tauri IPC -> Rust)"]
        REPO["Repositórios SQLite + Projeções Derivadas"]
        AI_ADAPT["GeminiProvider (AIProvider)"]
        SYNC_ADAPT["GoogleDriveSyncProvider (SyncProvider)"]
        RAG_NATIVE["Motor Nativo Rust: Extração PDF, Chunking, Embeddings ONNX e Backup SQLite"]
        SEC_NATIVE["Cofre Nativo Rust: Keystore/Keychain, Criptografia SQLCipher/AES-GCM e Biometria"]
    end

    V --> S
    S --> UC
    UC --> AGG
    UC --> UOW
    REPO -.->|Implementa| UOW
    REPO --> RAG_NATIVE
    AI_ADAPT --> SEC_NATIVE
    SYNC_ADAPT --> SEC_NATIVE
```

### Regras de Dependência entre Camadas

1. **`src/domain/`**: contém apenas TypeScript puro e schemas de validação de domínio; **proibido** importar `tauri`, `sqlite`, `react`, `zustand`, `fetch` ou SDKs do Google ([[SRS]] §25, item 2).
2. **`src/application/`**: orquestra casos de uso, abre/fecha transações via `UnitOfWork`, despacha eventos de domínio em memória e invoca portas de saída.
3. **`src/infrastructure/`**: implementa as portas definidas pelo domínio/aplicação comunicando-se com o processo Rust via comandos Tauri tipados e de privilégio mínimo ([[SRS]] §20).
4. **`src/presentation/`**: componentes React multiplataforma (Desktop e Android) desacoplados da persistência.

## 3. Modelo de Configurações: `SyncedSettings` vs `LocalDeviceSettings`

Atendendo [[SRS#RF-117 — Configurações|RF-117]] a [[SRS#RF-119 — Configurações locais|RF-119]] e [[SRS#RN-26 — Configurações locais|RN-26]]:

| Classe | Escopo de Sincronização | Campos incluídos | Origem no SRS |
|---|---|---|---|
| **`SyncedSettings`** | **Sincronizada** entre dispositivos via `BC-07` (`RF-93`, `RF-118`) | `activeAiProviderId`, `globalAiModelId` ([[SRS#RF-55 — Modelo global\|RF-55]]), `defaultCorrectionTiming` ([[SRS#RF-24 — Correção configurável\|RF-24]]), `weakPointConfig: WeakPointDetectionConfig` ([[SRS#RF-39 — Pesos configuráveis\|RF-39]], [[SRS#RF-40 — Dados mínimos\|RF-40]]), `trashRetentionDays` ([[SRS#RF-138 — Lixeira\|RF-138]]), `autoSyncEnabled` ([[SRS#RF-96 — Sincronização automática\|RF-96]]), `ragAutoIndexEnabled`, `notificationsEnabled`, `dailyTargetMinutes`, `dailyQuestionGoal` (exclui `autoBackupFrequency` per [[SRS#RN-22 — Backup\|RN-22]]). | [[SRS#RF-117 — Configurações\|RF-117]], [[SRS#RF-118 — Configurações sincronizáveis\|RF-118]] |
| **`LocalDeviceSettings`** | **Exclusivamente local** no dispositivo (`RF-119`, `RN-26`) | `themeMode` (`light \| dark \| system`), `highContrastEnabled` ([[SRS#RF-129 — Alto contraste\|RF-129]]), `fontScalePercent` ([[SRS#RF-128 — Tamanho de texto\|RF-128]]), `uiZoomLevel`, `layoutDensity` (`compact \| comfortable \| spacious` — [[SRS#RF-132 — Densidade\|RF-132]]), `responsiveBreakpointsConfig`, `backupConfig: BackupConfig` (`intervalMinutes = 30`, `retentionDays = 2` — [[SRS#RF-110 — Intervalo\|RF-110]], [[SRS#RF-111 — Retenção\|RF-111]], [[SRS#RN-23 — Backup local\|RN-23]]), `securityLockConfig` (PIN/biometria — [[SRS#RF-120 — Proteção local\|RF-120]]), `allowSensitiveContentInLogs` (`false` por padrão — [[SRS#RF-144 — Conteúdo sensível em logs\|RF-144]]). | [[SRS#RF-119 — Configurações locais\|RF-119]], [[SRS#RN-26 — Configurações locais\|RN-26]], [[SRS]] §25 (item 16) |

## 4. Operação Offline-First, Atualizações e Governança de Dependências

- **Offline-first ([[SRS#RF-145 — Operação offline|RF-145]], [[SRS#RNF-02 — Offline-first|RNF-02]]):** todas as operações de `BC-01`, `BC-02` (exceto correção por IA de resposta aberta), `BC-03`, `BC-04` (incluindo busca FTS e RAG com embeddings locais) e `BC-06` operam com latência local sem rede.
- **Atualizações controladas pelo usuário ([[SRS#RF-146 — Atualizações|RF-146]]):** o verificador de atualizações consulta releases assinadas em segundo plano, exibe changelog e aguarda confirmação explícita do usuário antes de baixar/aplicar, criando um snapshot de backup `pre_restore` antes de migrações de versão.
- **Segurança da cadeia de suprimentos ([[SRS#RF-147 — Auditoria de dependências|RF-147]], [[SRS#RF-148 — Lockfiles|RF-148]], [[SRS#RNF-16 — Segurança de dependências|RNF-16]]):** `package-lock.json` / `pnpm-lock.yaml` e `Cargo.lock` são versionados com integridade de hash obrigatória (`--frozen-lockfile`), auditados em CI via GitHub Actions (`npm audit` + `cargo audit`) e monitorados pelo Dependabot ([[SRS#18.1 Stack|SRS §18.1]]).
