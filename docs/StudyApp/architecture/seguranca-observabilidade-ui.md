# Arquitetura de Segurança, Observabilidade, Interface e Testes

## 1. Objetivo e escopo

Este documento especifica os mecanismos técnicos para:
- Segurança local, proteção por PIN/biometria, criptografia de dados sensíveis e armazenamento seguro de credenciais e tokens OAuth ([[SRS#RF-120 — Proteção local|RF-120]] a [[SRS#RF-124 — Identidade Google|RF-124]], [[SRS#RN-07 — Credenciais|RN-07]], [[SRS#RNF-03 — Privacidade|RNF-03]], [[SRS#RNF-04 — Segurança de credenciais|RNF-04]] e seção 27 do [[SRS]]);
- Observabilidade e logs locais com privacidade por padrão ([[SRS#RF-143 — Logs locais|RF-143]], [[SRS#RF-144 — Conteúdo sensível em logs|RF-144]], [[SRS#RNF-15 — Observabilidade|RNF-15]]);
- Interface e acessibilidade multiplataforma Android e Desktop ([[SRS#RF-125 — Navegação principal|RF-125]] a [[SRS#RF-132 — Densidade|RF-132]], [[SRS#RNF-13 — Portabilidade|RNF-13]], [[SRS#RNF-14 — Usabilidade|RNF-14]]);
- Estratégia de testes automatizados ([[SRS#RF-141 — Testes de regras de negócio|RF-141]], [[SRS#RNF-12 — Testabilidade|RNF-12]] e seção 24 do [[SRS]]).

## 2. Segurança Local, Criptografia e Cofre de Credenciais

### 2.1 Armazenamento Seguro de Credenciais de IA e Tokens OAuth (`SecureStoragePort`)

Atendendo [[SRS#RF-57 — Credenciais locais|RF-57]], [[SRS#RF-123 — Credenciais não sincronizadas|RF-123]], [[SRS#RN-07 — Credenciais|RN-07]] e a seção 27 do [[SRS]] ("armazenamento seguro de tokens OAuth"):
- As chaves de API de provedores de IA (ex.: Gemini) e os tokens OAuth (`access_token`, `refresh_token`) da conta Google são armazenados exclusivamente nos cofres nativos do sistema operacional via plugin/comando Rust do Tauri 2:
  - **Windows:** Windows Credential Manager (`DPAPI` / `CredWrite`);
  - **Linux:** Secret Service API (`libsecret` / GNOME Keyring / KWallet);
  - **macOS:** Keychain Services;
  - **Android:** Android Keystore System + `EncryptedSharedPreferences`.
- O frontend React/TypeScript **nunca** lê o valor em texto claro do `refresh_token` ou da chave de API após o cadastro: as chamadas HTTP para Gemini e Google Drive podem ser assinadas diretamente pelo adaptador seguro ou recebem apenas estado booleano `hasConfiguredCredential: boolean`.

### 2.2 Criptografia de Dados Sensíveis Locais (`RF-122`)

Atendendo [[SRS#RF-122 — Criptografia|RF-122]] e a seção 27 do [[SRS]] ("criptografia de dados sensíveis"):
- O banco SQLite local utiliza criptografia transparente em repouso via **SQLCipher (AES-256-CBC com HMAC-SHA512)** (ou cifragem de campos sensíveis via `AES-256-GCM` com chave mestra `DEK` gerada por CSPRNG local e envelopada pela chave do Keystore/Keychain do SO).
- Quando o usuário ativa a proteção por PIN/senha ([[SRS#RF-120 — Proteção local|RF-120]]), o segredo do PIN deriva uma chave via **Argon2id** que protege o desbloqueio da sessão local, podendo ser desbloqueado por biometria nativa do sistema operacional quando disponível ([[SRS#RF-121 — Biometria|RF-121]] — Windows Hello / Android BiometricPrompt).

## 3. Observabilidade e Privacidade em Logs (`RF-143` e `RF-144`)

- O serviço `DiagnosticLogger` grava logs estruturados locais em arquivo rotativo (`logs/app-diagnostic.jsonl`).
- **Filtro obrigatório de redação (`SensitiveContentRedactor` — [[SRS#RF-144 — Conteúdo sensível em logs|RF-144]]):**
  - Enquanto `LocalDeviceSettings.allowSensitiveContentInLogs == false` (padrão obrigatório): enunciados de questões, respostas de tentativas, mensagens de conversas de IA e textos extraídos de materiais/PDFs são substituídos por `[REDACTED_CONTENT]` nos logs, registrando apenas IDs, durações, códigos de erro e contagens de tokens.
  - Credenciais, chaves de API e tokens OAuth são **sempre** redigidos (`[REDACTED_SECRET]`), independentemente de qualquer configuração do usuário.

## 4. Arquitetura de Interface e Acessibilidade (Desktop + Android)

Atendendo [[SRS#RF-125 — Navegação principal|RF-125]] a [[SRS#RF-132 — Densidade|RF-132]]:

| Requisito | Especificação de Arquitetura de UI |
|---|---|
| **Navegação principal e durante simulado** ([[SRS#RF-125 — Navegação principal\|RF-125]], [[SRS#RF-127 — Navegação durante simulado\|RF-127]]) | Shell de navegação com seções independentes (Dashboard, Conhecimento/Questões, Simulados, Desempenho, Materiais, IA/Skills, Lixeira, Configurações). Uma tentativa `InProgress` mantém uma barra persistente (*Active Attempt Banner*) que permite navegar para qualquer outra seção do app e retornar instantaneamente à questão atual do simulado sem perder o cronômetro. |
| **Adaptação multiplataforma** ([[SRS#RF-126 — Adaptação multiplataforma\|RF-126]]) | *Sidebar Rail* expansível com atalhos de teclado no Desktop; *Bottom Navigation Bar* ergonômica e *Bottom Sheets* no Android, compartilhando 100% dos casos de uso e componentes de domínio. |
| **Tipografia, Contraste e Densidade** ([[SRS#RF-128 — Tamanho de texto\|RF-128]], [[SRS#RF-129 — Alto contraste\|RF-129]], [[SRS#RF-132 — Densidade\|RF-132]]) | Design tokens baseados em variáveis CSS reativas a `LocalDeviceSettings`: escala tipográfica em `rem` (`85%` a `150%`), tema de alto contraste com razão WCAG AAA ($\ge 7:1$) e espaçamento dinâmico para as 3 densidades (`compact`, `comfortable`, `spacious`). |
| **Teclado e Leitores de Tela** ([[SRS#RF-130 — Navegação por teclado\|RF-130]], [[SRS#RF-131 — Leitores de tela\|RF-131]]) | Semântica ARIA completa (`role`, `aria-live` para progresso de indexação RAG e feedback de correção), gerenciamento de foco previsível e atalhos de teclado na execução de simulados (`1..5` para alternativas, `Setas` para questão anterior/próxima, `P` para pausar). |

## 5. Matriz de Estratégia de Testes Automatizados ([[SRS#RF-141 — Testes de regras de negócio|RF-141]] e Seção 24)

| Camada | Ferramenta | Escopo obrigatório de cobertura | Dependências externas |
|---|---|---|---|
| **Unidade (Domínio e Aplicação)** | `Vitest` + `cargo test` | Todas as invariantes documentadas nos modelos táticos (`K-01..K-07`, `Q-01..Q-11`, `S-01..S-06`, `A-01..A-12`, `P-01..P-10`, `M-01..M-10`, `AI-01..AI-12`, `L-01..L-11`, `Y-01..Y-12`), cálculo de ponto fraco, recuperação ponderada, seleção de questões, mesclagem e `_copy_n`. | **Zero** (100% em memória, sem SQLite, Gemini, Google Drive ou UI — [[SRS]] §24). |
| **Integração** | `Vitest` + SQLite in-memory/temp | Repositórios SQLite, `UnitOfWork` (atomicidade e rollback), busca FTS5 e vetorial RAG, backup `VACUUM INTO` + restauração com `pre_restore`, dublês de contrato para `AIProvider` e `SyncProvider`. | SQLite local real; provedores externos simulados por *Contract Fakes*. |
| **Interface e E2E** | `React Testing Library` + `Playwright` | Fluxos críticos de criação de questão, execução/pausa/alteração pós-finalização de simulado, acessibilidade por teclado/ARIA e resolução visual de conflitos. | Navegador headless com backend local isolado. |
