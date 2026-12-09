# Política de Segurança — StudyApp (`SECURITY.md`)

A segurança, a privacidade por padrão e a soberania dos dados locais do usuário são pilares inegociáveis da arquitetura **Local-First & Offline-First** do **StudyApp**. Este documento define as versões suportadas, o protocolo oficial para divulgação coordenada de vulnerabilidades (*Coordinated Vulnerability Disclosure — CVD*) e o modelo de ameaças da aplicação.

---

## 1. Versões Suportadas (*Supported Versions*)

Atualmente, apenas a linha principal de desenvolvimento (`main`) e a versão ativa listada abaixo recebem atualizações e patches de segurança:

| Versão | Status de Suporte | Runtime Desktop (Tauri / Rust) | Frontend (React / TypeScript) |
| :--- | :--- | :--- | :--- |
| **`0.1.x` (`main`)** | ✅ **Suportada** | Tauri 2.x / Rust Edition 2024 | React 19.x / TypeScript 6.x |
| **`< 0.1.0`** | ❌ **Não suportada** | Pré-release / Protótipo | Pré-release / Protótipo |

---

## 2. Como Reportar uma Vulnerabilidade (*Private Vulnerability Reporting*)

> [!CAUTION]
> **NUNCA reporte vulnerabilidades de segurança através de Issues públicas, Pull Requests públicos ou Discussões abertas no GitHub.**

Utilizamos o recurso nativo **GitHub Private Vulnerability Reporting** integrado à aba **Security & quality** para garantir sigilo e proteção até que a correção seja disponibilizada.

### Passo a passo para relato privado:
1. Acesse a aba **[Security & quality](https://github.com/srnerdoso/Aplicativo-de-Estudos/security)** deste repositório no GitHub.
2. Clique em **Advisories** no menu lateral esquerdo (ou diretamente no botão **"Report a vulnerability"**).
3. Preencha o formulário privado de *Security Advisory* contendo:
   * **Componente / Bounded Context afetado** (ex.: `BC-05 AI Orchestration`, `BC-07 Sync Engine`, `BC-08 Security & OS Keyring`, `Rust SQLite Core`).
   * **Vetor de ataque e pré-condições** (ex.: arquivo `.studybackup` malicioso, PDF/Markdown com payload específico, bypass de IPC no Tauri).
   * **Passos de reprodução determinísticos** (*Proof of Concept — PoC*).
   * **Impacto estimado** (violação de confidencialidade de credenciais, execução remota/local de código, corrupção de histórico de simulados ou bypass de política de segurança).

### SLA de Resposta e Divulgação Coordenada (CVD):
* **Confirmação de recebimento (*Triage*):** Em até **48 horas**.
* **Validação técnica e classificação de severidade (CVSS v3.1 / v4.0):** Em até **5 dias úteis**.
* **Desenvolvimento de Patch e Release:**
  * **Crítica / Alta:** 7 a 14 dias.
  * **Média / Baixa:** 15 a 30 dias (ou próximo ciclo de release).
* **Créditos e CVE:** Após a publicação do patch, o *GitHub Security Advisory* será publicado com os devidos créditos ao pesquisador (salvo solicitação de anonimato).

---

## 3. Arquitetura de Segurança Local-First e Garantias do Sistema

Para auxiliar pesquisadores e auditores de código a distinguir comportamentos esperados de falhas reais de segurança, o StudyApp implementa 5 barreiras arquiteturais auditáveis (especificadas em [`docs/StudyApp/architecture/seguranca-observabilidade-ui.md`](docs/StudyApp/architecture/seguranca-observabilidade-ui.md) e [`AGENTS.md`](AGENTS.md)):

### 3.1 Cofre Nativo de Credenciais do Sistema Operacional (`RN-07`, `RF-57`, `RF-123`)
* **Zero Credenciais em Texto Claro no Banco:** Chaves de API de provedores de IA (ex.: Google Gemini no modelo *BYOK — Bring Your Own Key*) e tokens OAuth 2.0 (`access_token` e `refresh_token` do Google Drive) **jamais** são persistidos em tabelas SQLite, `localStorage`, arquivos de configuração ou pacotes de sincronização (`SyncedSettings`).
* **Isolamento via OS Keyring:** Os segredos residem exclusivamente nos cofres nativos de cada plataforma suportada via crate Rust `keyring` (`SecureStoragePort`):
  * **Windows:** Windows Credential Manager (`DPAPI` / `CredWrite`).
  * **Linux:** Secret Service API (`libsecret` / GNOME Keyring / KWallet).
  * **Android:** Android Keystore System + `EncryptedSharedPreferences`.
* **Blindagem de Frontend:** A camada de apresentação (React/Zustand) não lê o segredo bruto após o cadastro, recebendo apenas metadados opacos (`CredentialVaultRef` e flag booleana `hasConfiguredCredential`).

### 3.2 Hardening de Persistência SQLite e Criptografia Local (`RF-120` a `RF-122`)
* **Pragmas Obrigatórios de Defesa em Profundidade:** Toda conexão inicializada pelo `SqliteDbManager` em Rust aplica obrigatoriamente:
  ```sql
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA trusted_schema = OFF; -- Impede execução de funções/triggers maliciosos em arquivos SQLite externos
  ```
* **Criptografia em Repouso e PIN Local:** Suporte a criptografia de dados locais via **SQLCipher (`AES-256-CBC` com `HMAC-SHA512`)** ou envelopamento `AES-256-GCM`, com derivação de chave a partir de PIN do usuário utilizando **Argon2id** e integração com biometria nativa (`RF-121`).

### 3.3 Redação Obrigatória em Logs e Observabilidade (`RF-143`, `RF-144`)
* O componente `SensitiveContentRedactor` intercepta todos os registros enviados ao `DiagnosticLogger` (`logs/app-diagnostic.jsonl`):
  * Chaves de API, tokens Bearer/OAuth e segredos são **sempre** substituídos por `[REDACTED_SECRET]`, independentemente de configurações de debug.
  * Por padrão (`allowSensitiveContentInLogs == false`), enunciados de questões, respostas de tentativas, conversas de IA e trechos de materiais PDF/Markdown são mascarados com `[REDACTED_CONTENT]`.

### 3.4 Sincronização E2EE e Isolamento de Dados Derivados (`BC-07`, Guardrail 3)
* A sincronização multi-dispositivo utiliza a pasta isolada `appDataFolder` do Google Drive do próprio usuário via **OAuth 2.0 com PKCE**, ordenação causal por **Relógio Lógico Híbrido (HLC)** e **criptografia ponta a ponta (E2EE)**.
* **Barreira de Isolamento (`Y-10`):** As 3 tabelas derivadas locais (`derived_weak_points`, `derived_rag_chunks`, `derived_rag_chunks_fts`) nunca trafegam pela rede e são estritamente rejeitadas pelo motor de sincronização.

### 3.5 Guardrails de IA: Anti-Spoiler, Tool Whitelist e Staging (`BC-05`, Guardrail 5)
* **`AntiSpoilerPolicy` (`AI-03`):** Durante tentativas de simulado com status `InProgress`, gabaritos e explicações de resolução são removidos do `ContextBundle` antes do envio ao modelo de IA.
* **`ToolExecutionGuard` & `StagedOperation` (`AI-05`):** Agentes de IA operam sob uma *whitelist* estrita de ferramentas e não possuem permissão de escrita direta nas tabelas primárias; toda criação ou edição gerada por IA entra obrigatoriamente em fila de *staging* (`draft`) exigindo confirmação humana explícita.

---

## 4. Escopo de Segurança (*In-Scope* vs. *Out-of-Scope*)

### 🎯 Dentro do Escopo (*In-Scope*)
* **Exfiltração de Credenciais:** Qualquer fluxo capaz de extrair chaves Gemini ou tokens OAuth do `keyring` para o frontend, logs (`app-diagnostic.jsonl`), tabelas SQLite ou pacotes `.studybackup`.
* **Vulnerabilidades na Ponte IPC Tauri (Rust ↔ Frontend):** Escalonamento de privilégios, *Path Traversal* na importação de materiais (PDF/MD/EPUB) ou manipulação de pacotes ZIP de backup (`.studybackup`, *Zip Slip* / *Zip Bomb*).
* **Injeção de SQL ou Bypass de `trusted_schema = OFF`:** Vulnerabilidades na camada `rusqlite` ou ao abrir/restaurar snapshots de backup.
* **Prompt Injection com Bypass de Guardrails (`BC-05`):** Payloads em materiais de estudo (RAG) ou mensagens que consigam burlar o `ToolExecutionGuard`, persistir dados sem passar por `StagedOperation`, ou vazar o gabarito oculto durante um simulado ativo (`AntiSpoilerPolicy`).
* **Falhas Criptográficas ou de Integridade no Sync (`BC-07`):** Corrupção de estado primário, bypass da barreira `Y-10` ou falhas no envelopamento E2EE.

### 🚫 Fora do Escopo (*Out-of-Scope*)
* Ataques que exijam acesso físico já desbloqueado com privilégios de administrador (`root` / `SYSTEM`) na máquina local do usuário para inspecionar memória RAM do processo ativo.
* Engano voluntário do próprio usuário fora de modo simulado (ex.: pedir respostas à IA em modo de estudo livre, onde a `AntiSpoilerPolicy` de prova não está ativa por design).
* Vulnerabilidades em dependências de terceiros que já possuam alerta aberto pelo **Dependabot** na aba *Security & quality* sem vetor de exploração demonstrável no código do StudyApp.
* Negação de serviço (DoS) puramente local causada pela inserção intencional de arquivos de múltiplos gigabytes pelo próprio dono do dispositivo.

---

## 5. Verificação Automatizada Contínua (Security & Quality Gates)

Todo Pull Request submetido a este repositório passa por verificações automatizadas vinculadas à aba **Security & quality**:
1. **GitHub Secret Scanning & Push Protection:** Bloqueio preventivo contra commit de chaves de API e segredos.
2. **GitHub CodeQL (`security-and-quality`):** Análise estática semântica para **TypeScript** (`/app`) e **Rust** (`/app/src-tauri`).
3. **Dependabot Security & Version Updates:** Monitoramento contínuo de `pnpm-lock.yaml` e `Cargo.lock`.
4. **Testes Arquiteturais e de Domínio:** Validação de pureza da camada de domínio (`arch-purity.test.ts`), testes de redação de logs (`SensitiveContentRedactor`) e auditoria formal da documentação (`verify-docs.ps1`).
