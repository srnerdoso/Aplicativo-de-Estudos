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
2. O `OrchestratorAgent` identifica o `SpecialistAgent` adequado (`question_generator`, `open_answer_grader`, `tutor`, `performance_analyst`, `rag_researcher`) e compõe dinamicamente todas as Skills habilitadas via `SkillCompositionPolicy` (unindo seus templates de prompt e o conjunto efetivo de `allowedTools` sob precedência da `AntiSpoilerPolicy`).
3. O `ContextComposerService` monta apenas os dados estritamente necessários para a operação ([[SRS#RF-71 — Contexto automático|RF-71]], [[SRS#RN-11 — Contexto mínimo|RN-11]]), acionando `RAGRetrievalPort` quando houver materiais relevantes ([[SRS#RF-72 — RAG contextual|RF-72]]).
4. Quando o modelo propõe um simulado acompanhado de questões inéditas (`create_draft_simulation` com `newQuestions`), o resultado entra em `StagedOperation` única (`AI-05`), permitindo revisão/remoção das questões propostas antes da aprovação atômica em um único `UnitOfWork` (`BC-01` + `BC-02`).
5. O `OrchestratorAgent` despacha a tarefa ao especialista e retorna o resultado estruturado ao contexto chamador.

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
1. Se uma Skill apresentar corrupção de manifesto ou tentar invocar uma ferramenta não declarada em seu manifesto / não aprovada pelo usuário, ou se o modelo enviar `newQuestions` em `create_draft_simulation` quando `create_draft_question` não estiver habilitada no conjunto efetivo de Skills ativas (`AI-06`), o `ToolExecutionGuard` / `SkillCompositionPolicy` aborta a chamada, registra log diagnóstico local e, em caso de violação estrutural, altera o estado da Skill para `blocked` ([[SRS#RF-66 — Bloqueio|RF-66]]).
