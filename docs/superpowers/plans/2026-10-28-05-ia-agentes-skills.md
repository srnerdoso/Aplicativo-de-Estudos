# Modelagem de IA, Agentes Especializados e Sistema de Skills (BC-05) - Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registrar as decisões arquiteturais e de domínio (`DA-01` a `DA-06`), especificar os casos de uso (`UC-37` a `UC-46`) e definir a Arquitetura e Modelo Tático de IA, Agentes Especializados e Skills (`BC-05`), cobrindo `RF-54` a `RF-78`, `RN-06`, `RN-07`, `RN-11` a `RN-14` e as seções 19 e 20 do SRS.

**Architecture:** Três artefatos novos no vault Obsidian `docs/StudyApp/`: (1) `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md` resolvendo os itens da seção 27 do SRS ("formato concreto do manifesto de Skill compatível com o padrão escolhido", "armazenamento e versionamento de Skills", orquestração ADK e catálogo de ferramentas); (2) `docs/StudyApp/modeling/usecases/ia-agentes-skills.md` com os casos de uso `UC-37` a `UC-46`; (3) `docs/StudyApp/architecture/arquitetura-ia-skills.md` com os agregados `Skill` e `Conversation`, protocolo do `OrchestratorAgent` e dos 5 agentes especializados, `ContextComposerService`, catálogo fechado de ferramentas e invariantes `AI-01` a `AI-12`.

**Tech Stack:** Markdown, wikilinks do Obsidian (`[[Arquivo#Heading|Rótulo]]`), Mermaid (`flowchart`, `classDiagram`, `sequenceDiagram`), JSON Schema/TypeScript para contratos de manifesto, PowerShell para verificações.

## Global Constraints

- Fonte normativa: `docs/StudyApp/requirements/SRS.md` — não modificar.
- Padrão de link: `[[SRS#<Heading exato>|<ID>]]` com travessão `—` (U+2014).
- **Dentro de tabelas Markdown**, escapar o pipe do alias: `[[SRS#RF-54 — Gemini\|RF-54]]`.
- Diagramas em Mermaid (`DR-02` do SRS). Modelagem formal seletiva (`DR-03`).
- Restrições mandatórias da seção 25 do SRS: Gemini é apenas o primeiro provedor de IA; credenciais nunca são sincronizadas (`RN-07`); Skills não criam ferramentas (`RN-13`); Skills não executam código arbitrário (`SRS §20`, `§25`).
- Arquivos novos em UTF-8 com fim de linha LF.

---

### Task 1: Registro de Decisões de IA, Agentes e Skills (DA-01 a DA-06)

**Files:**
- Create: `docs/StudyApp/decisions/decisoes-ia-agentes-skills.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-54` a `RF-78`, `RN-06`, `RN-07`, `RN-11` a `RN-14`, §19, §20, §25, §27), `context-map.md`.
- Produces:
  - Arquivo `decisoes-ia-agentes-skills` com 6 headings exatos:
    - `DA-01 — Topologia Hub-and-Spoke do Orquestrador e Agentes Especializados (RN-12)`
    - `DA-02 — Formato concreto do Manifesto de Skill e proibição de código arbitrário`
    - `DA-03 — Catálogo fechado de ferramentas seguras e validação de permissões (RN-13 e RN-14)`
    - `DA-04 — Armazenamento, versionamento e ciclo de vida de Skills`
    - `DA-05 — Composição dinâmica de contexto mínimo e orçamento de tokens (RN-11 e RNF-01)`
    - `DA-06 — Abstração AIProvider, modelo global, credenciais locais e falha de provedor`

- [ ] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Registro de Decisões: IA, Agentes Especializados e Sistema de Skills (BC-05)

**Status:** Aceitas
**Data:** 2026-10-28
**Origem:** seção 8 (`RF-54` a `RF-78`), seção 16 (`RN-06`, `RN-07`, `RN-11` a `RN-14`), seções 19, 20, 25 e 27 ("formato concreto do manifesto de Skill compatível com o padrão escolhido", "armazenamento e versionamento de Skills") do [[SRS]].

---

### DA-01 — Topologia Hub-and-Spoke do Orquestrador e Agentes Especializados (RN-12)

**Contexto:** [[SRS#RF-68 — Agentes especializados|RF-68]] a [[SRS#RF-70 — Comunicação entre agentes|RF-70]] e [[SRS#RN-12 — Agente principal|RN-12]] determinam que o sistema possua 5 agentes especializados acionados exclusivamente pelo agente principal/orquestrador, proibindo comunicação direta par-a-par entre especialistas.

**Decisão:**
- A orquestração baseada em ADK ([[SRS#18.1 Stack|SRS §18.1]]) adota topologia estrita **Hub-and-Spoke**:
  - **Hub:** `OrchestratorAgent` (recebe a intenção do usuário ou comando de aplicação, seleciona o especialista e/ou Skill ativa, solicita ao `ContextComposerService` o pacote de contexto mínimo e consolida a resposta).
  - **Spokes (5 Agentes Especializados de [[SRS#RF-68 — Agentes especializados|RF-68]]):**
    1. `QuestionGeneratorAgent` — gera questões sempre entregues como rascunho (`Draft`, [[SRS#RF-73 — Questões geradas como rascunho|RF-73]], [[SRS#RN-06 — Questões geradas|RN-06]]);
    2. `OpenAnswerGraderAgent` — corrige respostas abertas registrando `aiModel` ([[SRS#RF-10 — Correção de resposta aberta|RF-10]], [[SRS#RN-05 — Resposta aberta|RN-05]]) e sujeito à revisão humana ([[SRS#RF-75 — Revisão de correção|RF-75]]);
    3. `TutorExplanationAgent` — explica questões, alternativas e conceitos;
    4. `PerformanceAnalystAgent` — analisa pontos fracos, padrões de erro e sugere assuntos/questões ([[SRS#RF-48 — Análise por IA|RF-48]]);
    5. `RAGResearchAgent` — realiza pesquisa contextual aprofundada nos materiais indexados ([[SRS#RF-72 — RAG contextual|RF-72]], [[SRS#RF-90 — Recuperação contextual|RF-90]]).
- Se uma operação exigir múltiplos especialistas (ex.: pesquisar em RAG e depois gerar questão), o `OrchestratorAgent` executa a cadeia em etapas sequenciais mediadas por ele próprio.

---

### DA-02 — Formato concreto do Manifesto de Skill e proibição de código arbitrário

**Contexto:** [[SRS#RF-58 — Skills|RF-58]] a [[SRS#RF-67 — Visualização de permissões|RF-67]], [[SRS#RN-13 — Ferramentas|RN-13]], [[SRS#RN-14 — Permissões|RN-14]] e a seção 20/25 do [[SRS]] estabelecem que Skills são importadas de arquivos locais, possuem manifesto padronizado declarando capacidades, contextos e ferramentas existentes, e **não executam código arbitrário** nem criam ferramentas.

**Decisão:**
- Uma Skill é um pacote declarativo local (arquivo `.skill.json` ou diretório/arquivo Markdown com frontmatter validado por Zod + JSON Schema) composto por:
  - `manifest: SkillManifest` (metadados, versão SemVer, agente alvo compatível, capacidades declaradas, contextos solicitados e lista de ferramentas requeridas do catálogo fechado);
  - `instructions: string` (template declarativo de prompt/instruções pedagógicas e formato de saída estruturado).
- Nenhum script executável (`JS`, `Python`, `Shell`, `Wasm`) é aceito em pacotes de Skill. O validador `SkillValidatorService` rejeita qualquer arquivo com campos fora do schema, ferramentas desconhecidas ou contextos não declarados ([[SRS#RF-65 — Validação de Skills|RF-65]], [[SRS#RF-66 — Bloqueio|RF-66]]).

---

### DA-03 — Catálogo fechado de ferramentas seguras e validação de permissões (RN-13 e RN-14)

**Contexto:** a seção 20 do [[SRS]] exige o princípio do menor privilégio com operações específicas em vez de acesso irrestrito ao sistema de arquivos, e [[SRS#RN-13 — Ferramentas|RN-13]] proíbe Skills de criarem ferramentas.

**Decisão:**
- O aplicativo expõe um **catálogo fechado e imutável de ferramentas de leitura (`AllowedToolId`)**:
  - `read_pdf(documentId, pages)` — lê páginas específicas de um material cadastrado;
  - `search_documents(query, scope)` — pesquisa chunks via `RAGRetrievalPort`;
  - `get_question(questionId)` — lê uma questão ativa;
  - `search_questions(criteria)` — busca questões ativas por filtro temático/dificuldade;
  - `get_performance(criteria)` — lê o resumo de desempenho e pontos fracos (`PerformanceSummary`).
- Em tempo de execução, o `ToolExecutionGuard` intercepta toda chamada de ferramenta feita pelo modelo e verifica se o `AllowedToolId` consta tanto na declaração do agente especialista quanto no `manifest.requiredTools` da Skill ativa e nas permissões aprovadas pelo usuário ([[SRS#RF-67 — Visualização de permissões|RF-67]], [[SRS#RN-14 — Permissões|RN-14]]).

---

### DA-04 — Armazenamento, versionamento e ciclo de vida de Skills

**Contexto:** [[SRS#RF-58 — Skills|RF-58]] exige instalar, editar, ativar, desativar, substituir e restaurar Skills; [[SRS#RF-93 — Dados sincronizados|RF-93]] inclui Skills nos dados sincronizados; a seção 27 pede definir o armazenamento e versionamento de Skills.

**Decisão:**
- `Skill` é raiz de agregado sincronizável com `id: SkillId` (slug/UUID estável), `versionNumber: number` (inteiro incrementado a cada edição ou substituição local), `manifestVersion: string` (SemVer declarada no manifesto), `status: 'inactive' | 'active' | 'blocked'`, `approvedPermissions: PermissionSnapshot` e `previousVersionSnapshot: SkillSnapshot | null` (permitindo restaurar a versão anterior após uma substituição/edição — [[SRS#RF-58 — Skills|RF-58]]) além de suportar a Lixeira padrão (`LifecycleState` — [[SRS#RF-138 — Lixeira|RF-138]]).
- Ao instalar ou substituir uma Skill que solicite novas capacidades/contextos/ferramentas, ela entra como `inactive` até que o usuário visualize e aprove explicitamente as permissões ([[SRS#RF-67 — Visualização de permissões|RF-67]]).

---

### DA-05 — Composição dinâmica de contexto mínimo e orçamento de tokens (RN-11 e RNF-01)

**Contexto:** [[SRS#RF-71 — Contexto automático|RF-71]], [[SRS#RF-92 — Contexto adaptativo|RF-92]], [[SRS#RN-11 — Contexto mínimo|RN-11]] e [[SRS#RNF-01 — Baixo consumo de tokens|RNF-01]] determinam que a IA receba somente o conhecimento estritamente necessário para a operação atual.

**Decisão:**
- O serviço `ContextComposerService` monta um `ContextBundle` sob medida para o tipo de operação e para os `requestedContexts` declarados (`question`, `answer`, `attempt_history`, `performance_summary`, `rag_chunks`, `conversation_window`):
  - Nunca envia o banco de questões inteiro, histórico bruto de tentativas ou PDFs completos;
  - Para `rag_chunks`, delega ao `RAGRetrievalPort` (`BC-04`) com limite estrito de tokens (`maxTokenBudget`);
  - Para `conversation_window`, envia apenas as últimas $K$ mensagens relevantes da conversa atual.

---

### DA-06 — Abstração AIProvider, modelo global, credenciais locais e falha de provedor

**Contexto:** [[SRS#RF-54 — Gemini|RF-54]] a [[SRS#RF-57 — Credenciais locais|RF-57]], [[SRS#RF-78 — Falha do provedor|RF-78]], [[SRS#RN-07 — Credenciais|RN-07]] e a seção 21 do [[SRS]] definem que o Gemini é o primeiro provedor por trás de `AIProvider`, com seleção global de modelo, credenciais locais nunca sincronizadas e tratamento gracioso de indisponibilidade.

**Decisão:**
- A porta `AIProvider` expõe operações tipadas de geração estruturada e chat. `GeminiProvider` é o primeiro adaptador em `infrastructure/ai/`.
- A configuração de IA divide-se em:
  - **Sincronizável (`BC-08`):** `activeProviderId` (ex.: `'gemini'`) e `globalModelId` (ex.: `'gemini-2.5-flash'`, [[SRS#RF-55 — Modelo global|RF-55]]);
  - **Exclusivamente local (`BC-08` — Secure Storage):** chave de API / credencial (`RN-07`, [[SRS#RF-57 — Credenciais locais|RF-57]], [[SRS#RF-123 — Credenciais não sincronizadas|RF-123]]).
- Quando uma chamada a `AIProvider` falha por rede, cota ou indisponibilidade ([[SRS#RF-78 — Falha do provedor|RF-78]], [[SRS#RNF-09 — Disponibilidade da IA|RNF-09]]), o sistema retorna um erro de domínio tipado (`AIProviderUnavailableError`), preserva os dados em tela, notifica o usuário e oferece a troca imediata para outro provedor/modelo configurado, sem bloquear nenhuma funcionalidade offline do aplicativo ([[SRS#RF-145 — Operação offline|RF-145]]).
~~~~

- [ ] **Step 2: Verificar os 6 headings de decisão**

Run:
```powershell
Select-String -Path "docs\StudyApp\decisions\decisoes-ia-agentes-skills.md" -Pattern "^### DA-0[1-6] — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `6`

- [ ] **Step 3: Commit**

```powershell
git add docs/StudyApp/decisions/decisoes-ia-agentes-skills.md
git commit -m "docs: record modeling decisions DA-01 to DA-06 for AI agents and skills"
```

---

### Task 2: Especificar os Casos de Uso de IA, Agentes e Skills (UC-37 a UC-46)

**Files:**
- Create: `docs/StudyApp/modeling/usecases/ia-agentes-skills.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-54` a `RF-78`, `RN-06`, `RN-07`, `RN-11` a `RN-14`), `decisoes-ia-agentes-skills.md`.
- Produces: casos de uso `UC-37` a `UC-46` no arquivo `ia-agentes-skills`.

- [ ] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Casos de Uso: IA, Agentes Especializados e Sistema de Skills (BC-05)

## 1. Objetivo e escopo

Este documento modela os casos de uso do Bounded Context **Orquestração de IA e Skills (`BC-05`)**, cobrindo [[SRS#RF-54 — Gemini|RF-54]] a [[SRS#RF-78 — Falha do provedor|RF-78]], [[SRS#RN-07 — Credenciais|RN-07]] e [[SRS#RN-11 — Contexto mínimo|RN-11]] a [[SRS#RN-14 — Permissões|RN-14]].

*(Nota: os fluxos de geração e revisão de questões por IA (`UC-05` e `UC-07`) já estão modelados em [[organizacao-conhecimento]] e a revisão de correção aberta (`UC-17`) em [[simulados-tentativas]]; aqui modelamos a gestão de provedores/credenciais, ciclo de vida de Skills, orquestração de agentes, tutoria e histórico de conversas).*

## 2. Catálogo de Casos de Uso

| ID | Caso de uso | Requisitos | Objetivo |
|---|---|---|---|
| `UC-37` | Configurar provedor de IA, modelo global e credenciais locais | [[SRS#RF-54 — Gemini\|RF-54]] a [[SRS#RF-57 — Credenciais locais\|RF-57]], [[SRS#RN-07 — Credenciais\|RN-07]] | Selecionar o modelo de IA globalmente e armazenar a credencial exclusivamente no cofre seguro do dispositivo. |
| `UC-38` | Importar e validar Skill local | [[SRS#RF-58 — Skills\|RF-58]] a [[SRS#RF-66 — Bloqueio\|RF-66]], [[SRS#RN-13 — Ferramentas\|RN-13]], [[SRS#RN-14 — Permissões\|RN-14]] | Importar arquivo local de Skill, validar schema, manifesto, ferramentas e capacidades, e bloquear caso inválida. |
| `UC-39` | Revisar permissões e ativar ou desativar Skill | [[SRS#RF-58 — Skills\|RF-58]], [[SRS#RF-61 — Capacidades\|RF-61]], [[SRS#RF-62 — Contexto solicitado\|RF-62]], [[SRS#RF-67 — Visualização de permissões\|RF-67]], [[SRS#RN-14 — Permissões\|RN-14]] | Apresentar ao usuário os recursos, contextos e ferramentas solicitados antes de ativar uma Skill, ou desativá-la. |
| `UC-40` | Editar, substituir e restaurar Skill | [[SRS#RF-58 — Skills\|RF-58]], [[SRS#RF-65 — Validação de Skills\|RF-65]], [[SRS#RF-138 — Lixeira\|RF-138]] | Editar ou substituir uma Skill existente revalidando seu manifesto e permitindo restaurar a versão anterior ou da lixeira. |
| `UC-41` | Orquestrar execução de agente especializado com contexto mínimo | [[SRS#RF-68 — Agentes especializados\|RF-68]] a [[SRS#RF-72 — RAG contextual\|RF-72]], [[SRS#RN-11 — Contexto mínimo\|RN-11]], [[SRS#RN-12 — Agente principal\|RN-12]] | Coordenar pelo Agente Orquestrador a composição de contexto mínimo (incluindo RAG quando relevante) e o acionamento do especialista. |
| `UC-42` | Interagir com Agente de Tutoria e Explicação | [[SRS#RF-68 — Agentes especializados\|RF-68]], [[SRS#RF-71 — Contexto automático\|RF-71]], [[SRS#RF-72 — RAG contextual\|RF-72]], [[SRS#RF-76 — Histórico de conversas\|RF-76]] | Conversar com a IA para tirar dúvidas sobre uma questão, resposta ou assunto, utilizando RAG local e contexto automático. |
| `UC-43` | Executar Agente de Pesquisa Contextual (RAG) | [[SRS#RF-68 — Agentes especializados\|RF-68]], [[SRS#RF-72 — RAG contextual\|RF-72]], [[SRS#RF-90 — Recuperação contextual\|RF-90]], [[SRS#RF-91 — Referências RAG\|RF-91]] | Consultar a base de materiais via IA preservando citações exatas de documento, página e seção. |
| `UC-44` | Gerenciar e excluir histórico de conversas de IA | [[SRS#RF-76 — Histórico de conversas\|RF-76]], [[SRS#RF-77 — Exclusão de conversas\|RF-77]], [[SRS#RF-138 — Lixeira\|RF-138]] | Consultar conversas salvas localmente e movê-las para a lixeira ou excluí-las. |
| `UC-45` | Tratar falha ou indisponibilidade do provedor de IA | [[SRS#RF-78 — Falha do provedor\|RF-78]], [[SRS#RF-145 — Operação offline\|RF-145]], [[SRS#RNF-09 — Disponibilidade da IA\|RNF-09]] | Informar imediatamente a indisponibilidade do provedor e permitir alternar para outro provedor configurado sem perda de trabalho. |
| `UC-46` | Bloquear execução de Skill ou ferramenta não autorizada | [[SRS#RF-63 — Ferramentas existentes\|RF-63]] a [[SRS#RF-66 — Bloqueio\|RF-66]], [[SRS#RN-13 — Ferramentas\|RN-13]], [[SRS#RN-14 — Permissões\|RN-14]] | Impedir em tempo de validação ou execução qualquer acesso a ferramenta fora do catálogo ou sem permissão concedida. |

## 3. Detalhamento dos Casos de Uso

### UC-37 — Configurar provedor de IA, modelo global e credenciais locais
1. O usuário seleciona o provedor de IA (inicialmente Google Gemini — [[SRS#RF-54 — Gemini|RF-54]]) e o modelo global desejado ([[SRS#RF-55 — Modelo global|RF-55]]).
2. O usuário informa sua chave de API/credencial ([[SRS#RF-56 — Credenciais|RF-56]]).
3. O sistema grava a credencial exclusivamente no armazenamento seguro local do dispositivo (`SecureStoragePort`), garantindo que ela jamais vá para o banco sincronizado ou backups ([[SRS#RF-57 — Credenciais locais|RF-57]], [[SRS#RN-07 — Credenciais|RN-07]]).

### UC-38 — Importar e validar Skill local
1. O usuário seleciona um arquivo local de definição de Skill ([[SRS#RF-59 — Skills locais|RF-59]]).
2. O serviço `SkillValidatorService` verifica:
   - presença e validade do `SkillManifest` ([[SRS#RF-60 — Manifesto|RF-60]]);
   - declaração explícita de capacidades e contextos ([[SRS#RF-61 — Capacidades|RF-61]], [[SRS#RF-62 — Contexto solicitado|RF-62]], [[SRS#RN-14 — Permissões|RN-14]]);
   - que todas as ferramentas solicitadas pertencem ao catálogo fechado de ferramentas existentes, sem criação de ferramentas novas e sem código executável ([[SRS#RF-63 — Ferramentas existentes|RF-63]], [[SRS#RF-64 — Criação de ferramentas|RF-64]], [[SRS#RN-13 — Ferramentas|RN-13]]).
3. Se válida, a Skill é registrada como `inactive` aguardando aprovação de permissões (`UC-39`); se inválida, a importação é rejeitada ou a Skill é marcada como `blocked` ([[SRS#RF-65 — Validação de Skills|RF-65]], [[SRS#RF-66 — Bloqueio|RF-66]]).

### UC-39 — Revisar permissões e ativar ou desativar Skill
1. O usuário solicita ativar uma Skill instalada.
2. O sistema exibe de forma clara as capacidades, os contextos de dados solicitados e as ferramentas que a Skill poderá usar ([[SRS#RF-67 — Visualização de permissões|RF-67]]).
3. Somente após o consentimento explícito do usuário a Skill passa ao estado `active` com o registro das permissões aprovadas. O usuário pode desativá-la (`inactive`) a qualquer momento ([[SRS#RF-58 — Skills|RF-58]]).

### UC-40 — Editar, substituir e restaurar Skill
1. O usuário edita as instruções/manifesto de uma Skill ou a substitui por um novo arquivo local ([[SRS#RF-58 — Skills|RF-58]]).
2. O sistema salva um snapshot da versão anterior (`previousVersionSnapshot`), incrementa `versionNumber` e reexecuta a validação (`RF-65`). Se as permissões solicitadas mudarem, exige nova confirmação (`RF-67`).
3. O usuário pode reverter para a versão anterior ou restaurar uma Skill enviada à lixeira ([[SRS#RF-58 — Skills|RF-58]], [[SRS#RF-140 — Restauração da lixeira|RF-140]]).

### UC-41 — Orquestrar execução de agente especializado com contexto mínimo
1. Toda requisição de IA entra exclusivamente pelo `OrchestratorAgent` ([[SRS#RF-69 — Orquestração|RF-69]], [[SRS#RN-12 — Agente principal|RN-12]]).
2. O `OrchestratorAgent` identifica o `SpecialistAgent` adequado (`question_generator`, `open_answer_grader`, `tutor`, `performance_analyst`, `rag_researcher`) e as Skills ativas aplicáveis.
3. O `ContextComposerService` monta apenas os dados estritamente necessários para a operação ([[SRS#RF-71 — Contexto automático|RF-71]], [[SRS#RN-11 — Contexto mínimo|RN-11]]), acionando `RAGRetrievalPort` quando houver materiais relevantes ([[SRS#RF-72 — RAG contextual|RF-72]]).
4. O `OrchestratorAgent` despacha a tarefa ao especialista e retorna o resultado estruturado ao contexto chamador.

### UC-42 — Interagir com Agente de Tutoria e Explicação
1. A partir de uma questão, tentativa ou estudo livre, o usuário envia uma dúvida ao tutor de IA.
2. O `OrchestratorAgent` compõe automaticamente o contexto mínimo (enunciado, opções, resposta do usuário, gabarito, explicação e trechos RAG associados) e aciona o `TutorExplanationAgent`.
3. A resposta (com eventuais citações `RAGReference`) é exibida e persistida na `Conversation` local ([[SRS#RF-76 — Histórico de conversas|RF-76]]).

### UC-43 — Executar Agente de Pesquisa Contextual (RAG)
1. O usuário (ou outro fluxo mediado pelo Orquestrador) solicita uma pesquisa conceitual nos materiais de estudo.
2. O `OrchestratorAgent` aciona o `RAGResearchAgent`, que utiliza apenas as ferramentas autorizadas (`search_documents`, `read_pdf`) e devolve a síntese acompanhada das referências de documento, página e seção ([[SRS#RF-91 — Referências RAG|RF-91]]).

### UC-44 — Gerenciar e excluir histórico de conversas de IA
1. O usuário visualiza o histórico de conversas armazenadas localmente ([[SRS#RF-76 — Histórico de conversas|RF-76]]).
2. O usuário pode excluir conversas individuais ou em lote ([[SRS#RF-77 — Exclusão de conversas|RF-77]]), enviando-as para a lixeira ([[SRS#RF-138 — Lixeira|RF-138]]).

### UC-45 — Tratar falha ou indisponibilidade do provedor de IA
1. Durante qualquer operação de IA, se o provedor falhar ou estiver sem conectividade ([[SRS#RF-78 — Falha do provedor|RF-78]]), o sistema captura a falha sem travar a interface.
2. O sistema informa o motivo ao usuário e, caso exista outro provedor/modelo configurado, permite selecioná-lo e repetir a operação imediatamente.

### UC-46 — Bloquear execução de Skill ou ferramenta não autorizada
1. Se uma Skill apresentar corrupção de manifesto ou tentar invocar uma ferramenta não declarada em seu manifesto / não aprovada pelo usuário, o `ToolExecutionGuard` aborta a chamada, registra log diagnóstico local e, em caso de violação estrutural, altera o estado da Skill para `blocked` ([[SRS#RF-66 — Bloqueio|RF-66]]).
~~~~

- [ ] **Step 2: Verificar os 10 casos de uso (`UC-37` a `UC-46`)**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\usecases\ia-agentes-skills.md" -Pattern "^### UC-(3[7-9]|4[0-6]) — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `10`

- [ ] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/usecases/ia-agentes-skills.md
git commit -m "docs: add use cases UC-37 to UC-46 for AI agents and skills"
```

---

### Task 3: Criar a Especificação de Arquitetura e Modelo Tático de IA e Skills

**Files:**
- Create: `docs/StudyApp/architecture/arquitetura-ia-skills.md`

**Interfaces:**
- Consumes: `SRS.md`, `decisoes-ia-agentes-skills.md`, `ia-agentes-skills.md`, `context-map.md`.
- Produces:
  - Arquivo `arquitetura-ia-skills`;
  - Agregados `Skill` e `Conversation`, VOs `SkillManifest`, `CapabilityId`, `RequestedContextKind`, `AllowedToolId`, `ContextBundle`;
  - Invariantes `AI-01` a `AI-12`;
  - Portas `AIProvider`, `ToolExecutionGuard`, `ContextComposerService`.

- [ ] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Arquitetura e Modelo de Domínio Tático: IA, Agentes e Skills (BC-05)

## 1. Objetivo e escopo

Este documento especifica a arquitetura de agentes, o formato normativo do manifesto de Skills e o modelo de domínio tático do Bounded Context **Orquestração de IA e Skills (`BC-05`)**, aplicando [[decisoes-ia-agentes-skills]] e cobrindo os casos de uso de [[ia-agentes-skills]].

## 2. Diagrama de Classes e Componentes do Domínio de IA

```mermaid
classDiagram
    class Skill {
        <<Aggregate Root>>
        +SkillId id
        +Int versionNumber
        +SkillManifest manifest
        +String instructions
        +SkillStatus status
        +PermissionGrant approvedPermissions
        +SkillSnapshot previousVersionSnapshot
        +LifecycleState lifecycle
    }

    class SkillManifest {
        <<Value Object>>
        +String schemaVersion
        +String slug
        +String name
        +String description
        +String semver
        +SpecialistAgentRole targetAgent
        +Set~CapabilityId~ capabilities
        +Set~RequestedContextKind~ requestedContexts
        +Set~AllowedToolId~ requiredTools
    }

    class Conversation {
        <<Aggregate Root>>
        +ConversationId id
        +String title
        +ConversationScope scope
        +List~ConversationMessage~ messages
        +DateTime createdAt
        +DateTime updatedAt
        +LifecycleState lifecycle
    }

    class OrchestratorAgent {
        <<Domain / Application Service>>
        +dispatch(request: AIRequest) AIResponse
    }

    class ContextComposerService {
        <<Domain Service>>
        +compose(request: AIRequest, allowedContexts: Set~RequestedContextKind~) ContextBundle
    }

    Skill *-- SkillManifest
    OrchestratorAgent --> ContextComposerService : compõe contexto mínimo (RN-11)
    OrchestratorAgent --> Skill : aplica se active e autorizada
```

## 3. Fluxo de Orquestração Hub-and-Spoke e Guarda de Ferramentas

```mermaid
sequenceDiagram
    participant U as Usuário / App Service
    participant O as OrchestratorAgent (Hub)
    participant C as ContextComposerService
    participant S as SpecialistAgent (Spoke)
    participant G as ToolExecutionGuard
    participant P as AIProvider (GeminiProvider)

    U->>O: AIRequest (operação, escopo, skillId opcional)
    O->>O: Valida Skill (active + permissões concedidas - RN-14)
    O->>C: compose(escopo, contextos permitidos, maxTokenBudget)
    C-->>O: ContextBundle mínimo (RN-11)
    O->>S: invoke(ContextBundle, SkillInstructions)
    S->>P: generate / chat (com declaração apenas das AllowedToolId autorizadas)
    opt Modelo solicita chamada de ferramenta
        P-->>S: ToolCall(toolId, args)
        S->>G: executeTool(toolId, args, grant)
        G->>G: Verifica se toolId in Catálogo Fechado AND in grant (RN-13, RN-14)
        G-->>S: ToolResult
        S->>P: Continua com ToolResult
    end
    P-->>S: Saída estruturada + aiModel
    S-->>O: Resultado validado
    O-->>U: AIResponse (ex.: rascunho de questão RN-06 ou avaliação RN-05)
```

## 4. Especificação Formal do Manifesto de Skill (`SkillManifest`)

Atendendo à seção 27 do [[SRS]] ("formato concreto do manifesto de Skill compatível com o padrão escolhido") e [[SRS#RF-60 — Manifesto|RF-60]] a [[SRS#RF-64 — Criação de ferramentas|RF-64]]:

```json
{
  "schemaVersion": "1.0",
  "slug": "banca-cebraspe-certo-errado",
  "name": "Gerador Estilo Cebraspe (Certo/Errado)",
  "description": "Formula assertivas de julgamento Certo/Errado com base nos materiais associados.",
  "semver": "1.0.0",
  "targetAgent": "question_generator",
  "capabilities": ["generate_questions", "use_rag_context"],
  "requestedContexts": ["question", "rag_chunks", "performance_summary"],
  "requiredTools": ["search_documents", "read_pdf"]
}
```

### Enumerações Fechadas do Manifesto

- **`SpecialistAgentRole`** ([[SRS#RF-68 — Agentes especializados|RF-68]]):
  - `'question_generator'` | `'open_answer_grader'` | `'tutor'` | `'performance_analyst'` | `'rag_researcher'`
- **`CapabilityId`** ([[SRS#RF-61 — Capacidades|RF-61]]):
  - `'generate_questions'` | `'grade_open_answers'` | `'explain_content'` | `'analyze_performance'` | `'use_rag_context'`
- **`RequestedContextKind`** ([[SRS#RF-62 — Contexto solicitado|RF-62]]):
  - `'question'` | `'user_answer'` | `'attempt_history'` | `'performance_summary'` | `'rag_chunks'` | `'conversation_window'`
- **`AllowedToolId`** ([[SRS#RF-63 — Ferramentas existentes|RF-63]], [[SRS#RN-13 — Ferramentas|RN-13]], [[SRS]] §20):
  - `'read_pdf'` | `'search_documents'` | `'get_question'` | `'search_questions'` | `'get_performance'`

## 5. Invariantes de IA, Agentes e Skills (`AI-01` a `AI-12`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `AI-01` | Nenhum `SpecialistAgent` pode ser invocado diretamente pela UI ou por outro `SpecialistAgent`; toda chamada passa pelo `OrchestratorAgent`. | `OrchestratorAgent` | [[SRS#RF-69 — Orquestração\|RF-69]], [[SRS#RF-70 — Comunicação entre agentes\|RF-70]], [[SRS#RN-12 — Agente principal\|RN-12]] |
| `AI-02` | Toda questão retornada pelo `QuestionGeneratorAgent` é instanciada via `Question.createFromAI()`, nascendo obrigatoriamente como `Draft`. | `QuestionGeneratorAgent` + `BC-01` | [[SRS#RF-73 — Questões geradas como rascunho\|RF-73]], [[SRS#RN-06 — Questões geradas\|RN-06]] |
| `AI-03` | Toda correção retornada pelo `OpenAnswerGraderAgent` registra o identificador `aiModel` utilizado e nasce com `reviewStatus = 'pending_review'`. | `OpenAnswerGraderAgent` + `BC-02` | [[SRS#RF-75 — Revisão de correção\|RF-75]], [[SRS#RN-05 — Resposta aberta\|RN-05]] |
| `AI-04` | Uma `Skill` só pode ser ativada (`status = 'active'`) se passar pela validação de `SkillValidatorService` e se `approvedPermissions` cobrir 100% de `capabilities`, `requestedContexts` e `requiredTools` do seu manifesto vigente. | `Skill.activate` | [[SRS#RF-65 — Validação de Skills\|RF-65]], [[SRS#RF-67 — Visualização de permissões\|RF-67]], [[SRS#RN-14 — Permissões\|RN-14]] |
| `AI-05` | `SkillManifest.requiredTools` só pode conter valores da enumeração fechada `AllowedToolId`; qualquer ferramenta desconhecida ou tentativa de definir ferramenta nova invalida e bloqueia a Skill. | `SkillValidatorService` | [[SRS#RF-63 — Ferramentas existentes\|RF-63]], [[SRS#RF-64 — Criação de ferramentas\|RF-64]], [[SRS#RF-66 — Bloqueio\|RF-66]], [[SRS#RN-13 — Ferramentas\|RN-13]] |
| `AI-06` | Pacotes de Skill contêm exclusivamente metadados JSON/YAML e instruções textuais declarativas, sendo rejeitado qualquer código executável. | `SkillValidatorService` | [[SRS]] §20, §25 (item 7), [[decisoes-ia-agentes-skills#DA-02 — Formato concreto do Manifesto de Skill e proibição de código arbitrário\|DA-02]] |
| `AI-07` | Editar ou substituir uma `Skill` preserva a versão anterior em `previousVersionSnapshot`, incrementa `versionNumber` e revoga a ativação caso novas permissões sejam requeridas. | `Skill.replaceOrEdit` | [[SRS#RF-58 — Skills\|RF-58]], [[decisoes-ia-agentes-skills#DA-04 — Armazenamento, versionamento e ciclo de vida de Skills\|DA-04]] |
| `AI-08` | O `ContextComposerService` inclui no `ContextBundle` apenas as fatias de contexto exigidas pela operação e autorizadas no manifesto, respeitando `maxTokenBudget`. | `ContextComposerService` | [[SRS#RF-71 — Contexto automático\|RF-71]], [[SRS#RF-92 — Contexto adaptativo\|RF-92]], [[SRS#RN-11 — Contexto mínimo\|RN-11]], [[SRS#RNF-01 — Baixo consumo de tokens\|RNF-01]] |
| `AI-09` | Em tempo de execução, o `ToolExecutionGuard` bloqueia qualquer chamada de ferramenta que não esteja no `PermissionGrant` da operação atual. | `ToolExecutionGuard` | [[SRS#RN-13 — Ferramentas\|RN-13]], [[SRS#RN-14 — Permissões\|RN-14]], [[SRS]] §20 |
| `AI-10` | Credenciais de IA são lidas exclusivamente do `SecureStoragePort` local em tempo de chamada pelo adaptador de infraestrutura e jamais entram em entidades de domínio, logs, backups ou sincronização. | `SecureStoragePort` / `BC-08` | [[SRS#RF-57 — Credenciais locais\|RF-57]], [[SRS#RF-123 — Credenciais não sincronizadas\|RF-123]], [[SRS#RN-07 — Credenciais\|RN-07]] |
| `AI-11` | Falhas em `AIProvider` nunca corrompem o estado local e permitem selecionar outro provedor configurado ou prosseguir offline. | `OrchestratorAgent` + `AIProvider` | [[SRS#RF-78 — Falha do provedor\|RF-78]], [[SRS#RF-145 — Operação offline\|RF-145]], [[SRS#RNF-09 — Disponibilidade da IA\|RNF-09]] |
| `AI-12` | Conversas (`Conversation`) e `Skill`s excluídas vão para a lixeira (`LifecycleState = Trashed`) antes da exclusão permanente. | `Conversation`, `Skill` | [[SRS#RF-77 — Exclusão de conversas\|RF-77]], [[SRS#RF-138 — Lixeira\|RF-138]] |

## 6. Contratos de Portas (`AIProvider` e `ToolExecutionGuard`)

```typescript
interface AIProvider {
  readonly providerId: string; // ex.: 'gemini'
  generateStructured<T>(request: StructuredGenerationRequest<T>): Promise<{
    data: T;
    modelUsed: string;
    tokenUsage: { inputTokens: number; outputTokens: number };
  }>;
  chat(request: AIChatRequest): Promise<AIChatResponse>;
}

interface ToolExecutionGuard {
  executeAllowedTool(
    toolId: AllowedToolId,
    args: Record<string, unknown>,
    grant: PermissionGrant
  ): Promise<unknown>;
}
```
~~~~

- [ ] **Step 2: Verificar as 12 invariantes (`AI-01` a `AI-12`) e validar todos os wikilinks**

Run:
```powershell
Select-String -Path "docs\StudyApp\architecture\arquitetura-ia-skills.md" -Pattern "\| `AI-(0[1-9]|1[0-2])` \|" -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
$targets = @{
  'SRS' = 'docs\StudyApp\requirements\SRS.md'
  'decisoes-ia-agentes-skills' = 'docs\StudyApp\decisions\decisoes-ia-agentes-skills.md'
  'ia-agentes-skills' = 'docs\StudyApp\modeling\usecases\ia-agentes-skills.md'
  'arquitetura-ia-skills' = 'docs\StudyApp\architecture\arquitetura-ia-skills.md'
}
$headings = @{}
foreach ($k in $targets.Keys) {
  $headings[$k] = Get-Content $targets[$k] -Encoding UTF8 | Where-Object { $_ -match '^#{1,6} ' } | ForEach-Object { ($_ -replace '^#{1,6} ', '').Trim() }
}
$files = 'docs\StudyApp\decisions\decisoes-ia-agentes-skills.md', 'docs\StudyApp\modeling\usecases\ia-agentes-skills.md', 'docs\StudyApp\architecture\arquitetura-ia-skills.md'
$broken = 0
foreach ($f in $files) {
  $text = Get-Content $f -Raw -Encoding UTF8
  foreach ($m in [regex]::Matches($text, '\[\[([^#\]|\\]+)#([^|\]\\]+)')) {
    $file = $m.Groups[1].Value; $h = $m.Groups[2].Value.Trim()
    if ($headings.ContainsKey($file) -and ($headings[$file] -notcontains $h)) { "QUEBRADO em ${f}: [[$file#$h]]"; $broken++ }
  }
}
"links quebrados: $broken"
```
Expected: `12` na primeira linha e `links quebrados: 0` na última.

- [ ] **Step 3: Commit**

```powershell
git add docs/StudyApp/architecture/arquitetura-ia-skills.md
git commit -m "docs: add AI agents, skills manifest, and orchestration architecture (BC-05)"
```

