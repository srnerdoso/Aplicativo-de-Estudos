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
    OrchestratorAgent --> Skill : compõe múltiplas Skills ativas via SkillCompositionPolicy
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
  - `'list_materials'` | `'read_pdf'` | `'search_documents'` | `'get_question'` | `'search_questions'` | `'get_performance'` | `'create_draft_question'` | `'create_draft_simulation'`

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
