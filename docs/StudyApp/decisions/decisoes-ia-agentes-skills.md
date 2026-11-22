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
- Se uma operação exigir múltiplos especialistas (ex.: pesquisar em RAG e depois gerar questão) ou a combinação de múltiplas Skills habilitadas (ex.: `gerador-simulados` + `gerador-questoes`), o `OrchestratorAgent` utiliza a política de domínio `SkillCompositionPolicy` para compor dinamicamente os templates de instrução e a união deduplicada das ferramentas autorizadas a cada turno, mantendo responsabilidade única em cada manifesto de Skill e preservando precedência absoluta da `AntiSpoilerPolicy` (`AI-03`).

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
- O aplicativo expõe um **catálogo fechado e imutável de ferramentas seguras (`AllowedToolId`)**:
  - `list_materials(query?, format?, limit?)` — descobre materiais de estudo ativos (`lifecycle_status = 'active'`), retornando metadados, status de indexação e quantidade de chunks sem expor itens na lixeira;
  - `read_pdf(materialId?, titleQuery?, sectionPath?, chunkOffset?, limit?)` — lê de forma ordenada e paginada os chunks indexados de um material ativo (PDF, Markdown, TXT, EPUB e demais formatos suportados), respeitando o teto de caracteres da janela de contexto e retornando status explícitos (`ok`, `not_found`, `trashed`, `not_indexed`);
  - `search_documents(query, scope)` — pesquisa chunks via `RAGRetrievalPort`;
  - `get_question(questionId)` — lê uma questão ativa;
  - `search_questions(criteria)` — busca questões ativas por filtro temático/dificuldade;
  - `get_performance(criteria)` — lê o resumo de desempenho e pontos fracos (`PerformanceSummary`);
  - `create_draft_question(...)` / `create_draft_simulation(...)` — propõem mutações em rascunho (*staging*, `AI-05`), exigindo aprovação explícita do usuário. Quando ambas as Skills `gerador-simulados` e `gerador-questoes` estiverem habilitadas (expondo simultaneamente `create_draft_simulation` e `create_draft_question`), `create_draft_simulation` aceita `newQuestions` em uma única `StagedOperation`, materializada atomicamente em um único `UnitOfWork` (`BC-01` + `BC-02`) na aprovação; se `create_draft_question` não estiver no conjunto efetivo de ferramentas autorizadas, `SkillCompositionPolicy.assertSimulationPayloadAllowed` rejeita `newQuestions` com violação `AI-06`.
- Em tempo de execução, o `ToolExecutionGuard` e a `SkillCompositionPolicy` interceptam toda chamada de ferramenta feita pelo modelo e verificam se o `AllowedToolId` consta no catálogo fechado, na união efetiva de ferramentas das Skills ativas (subtraídas as ferramentas restritas por `AntiSpoilerPolicy`) e nas permissões aprovadas pelo usuário ([[SRS#RF-67 — Visualização de permissões|RF-67]], [[SRS#RN-14 — Permissões|RN-14]]).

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
