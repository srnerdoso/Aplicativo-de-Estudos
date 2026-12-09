# Modelo de Domínio Tático: Materiais de Estudo e RAG Local (BC-04)

## 1. Objetivo e escopo

Este documento especifica o modelo de domínio tático do contexto **Materiais de Estudo e RAG Local (`BC-04`)**, implementando os casos de uso de [[materiais-rag]] e as decisões de [[decisoes-materiais-rag]].

## 2. Diagrama de Classes do Domínio e Índice RAG

```mermaid
classDiagram
    class StudyMaterial {
        <<Aggregate Root>>
        +MaterialId id
        +String title
        +MaterialVersion currentVersion
        +Set~MaterialAssociation~ associations
        +IndexingStatus indexingStatus
        +LifecycleState lifecycle
    }

    class MaterialVersion {
        <<Value Object>>
        +Int versionNumber
        +String contentSha256
        +MaterialFormat format
        +Int byteSize
        +String storageUri
        +DateTime updatedAt
    }

    class MaterialAssociation {
        <<Value Object>>
        +AssociationTargetKind targetKind
        +String targetId
    }

    class RAGIndexHeader {
        <<Derived Entity>>
        +MaterialId materialId
        +Int versionNumber
        +String contentSha256
        +String embeddingModelId
        +Int chunkCount
        +DateTime indexedAt
    }

    class DocumentChunk {
        <<Derived Value Object>>
        +ChunkId id
        +Int chunkIndex
        +String textContent
        +Int tokenEstimate
        +RAGReference reference
    }

    class RAGReference {
        <<Value Object>>
        +MaterialId materialId
        +String materialTitle
        +Int versionNumber
        +Int pageStart
        +Int pageEnd
        +String sectionHeading
    }

    StudyMaterial *-- MaterialVersion
    StudyMaterial *-- "0..*" MaterialAssociation
    RAGIndexHeader --> StudyMaterial : materialId + versionNumber
    RAGIndexHeader *-- "1..*" DocumentChunk
    DocumentChunk *-- RAGReference
```

## 3. Máquina de Estados de Indexação (`IndexingStatus`)

```mermaid
stateDiagram-v2
    [*] --> Pending : create / replaceConfirmed / restore
    Pending --> Indexing : startJob (progresso 0..100%)
    Indexing --> Indexed : completeJob (versionNumber == currentVersion)
    Indexing --> Failed : failJob (erro de extração/IO)
    Failed --> Pending : retry / manualReindex
    Indexed --> Pending : manualReindex / replaceConfirmed
    Pending --> Removed : moveToTrash
    Indexing --> Removed : moveToTrash (cancela job e apaga índice)
    Indexed --> Removed : moveToTrash (apaga índice - RN-10)
    Removed --> Pending : restore
```

## 4. Invariantes de Materiais e RAG (`M-01` a `M-10`)

| ID | Invariante | Garantida por | Origem |
|---|---|---|---|
| `M-01` | Não podem existir dois `StudyMaterial` `Active` com o mesmo `currentVersion.contentSha256`. | `MaterialDeduplicationPolicy` | [[SRS#RF-82 — Reutilização\|RF-82]], [[SRS#RN-08 — Material único\|RN-08]], [[decisoes-materiais-rag#DM-01 — Identidade única do material, deduplicação física e associações (RN-08)\|DM-01]] |
| `M-02` | `MaterialFormat` deve pertencer aos formatos suportados (`pdf`, `md`, `txt`, `epub`, `docx`, `webpage`) e `title` não pode ser vazio. | `StudyMaterial` | [[SRS#RF-80 — Formatos\|RF-80]] |
| `M-03` | Um `StudyMaterial` pode ter `0..*` `MaterialAssociation`s (para `Discipline`, `Subject`, `Subtopic` ou `Question`) sem duplicar a entidade nem o índice. | `StudyMaterial` | [[SRS#RF-81 — Associação de materiais\|RF-81]], [[SRS#RN-08 — Material único\|RN-08]] |
| `M-04` | A substituição do arquivo de um material já `Indexed` exige confirmação explícita prévia, incrementa `versionNumber` em `+1` e invalida imediatamente o índice da versão anterior. | `StudyMaterial.replaceContent` | [[SRS#RF-87 — Substituição de material\|RF-87]], [[SRS#RN-09 — Índice por versão\|RN-09]], [[decisoes-materiais-rag#DM-02 — Modelo de versões do material e vínculo estrito do índice RAG (RN-09 e RN-10)\|DM-02]] |
| `M-05` | Todo `RAGIndexHeader` e `DocumentChunk` está estritamente vinculado ao par `(materialId, versionNumber)`. Chunks de versões antigas jamais são retornados em buscas. | `RAGRetrievalService` | [[SRS#RN-09 — Índice por versão\|RN-09]] |
| `M-06` | Mover um `StudyMaterial` para a lixeira (`Trashed`) ou excluí-lo permanentemente remove imediatamente o seu `RAGIndexHeader`, chunks e vetores. | `MaterialLifecycleService` | [[SRS#RF-88 — Exclusão de material\|RF-88]], [[SRS#RN-10 — Exclusão de material\|RN-10]], [[decisoes-materiais-rag#DM-05 — Ciclo de vida de indexação em segundo plano e lixeira\|DM-05]] |
| `M-07` | Todo `DocumentChunk` possui um `RAGReference` válido com `materialId`, `materialTitle`, `versionNumber` e, quando presentes na fonte, `pageStart`/`pageEnd` e `sectionHeading`. | `DocumentChunkerService` | [[SRS#RF-91 — Referências RAG\|RF-91]], [[decisoes-materiais-rag#DM-03 — Estrutura de chunking, referências de página/seção e busca híbrida\|DM-03]] |
| `M-08` | O progresso de um `IndexingJob` em andamento pertence sempre ao intervalo $[0, 100]$ e é monotônico por tentativa de job. | `IndexingJob` | [[SRS#RF-84 — Indexação em segundo plano\|RF-84]], [[SRS#RF-85 — Progresso\|RF-85]] |
| `M-09` | A recuperação contextual para IA (`RAGRetrievalPort.retrieveForContext`) respeita o orçamento máximo de tokens (`maxTokenBudget`) e filtra apenas materiais `Active` relevantes ao escopo solicitado. | `RAGRetrievalService` | [[SRS#RF-90 — Recuperação contextual\|RF-90]], [[SRS#RF-92 — Contexto adaptativo\|RF-92]], [[SRS#RN-11 — Contexto mínimo\|RN-11]] |
| `M-10` | O índice RAG é integralmente reconstruível a partir dos arquivos locais de `StudyMaterial` e não é incluído nos pacotes de sincronização em nuvem. | Arquitetura de `BC-04` / `BC-07` | [[SRS#RN-21 — Dados derivados\|RN-21]], [[decisoes-materiais-rag#DM-04 — Estratégia de embeddings locais e reconstrução do índice (RN-21)\|DM-04]] |

## 5. Portas e Serviços de Domínio

```typescript
interface DocumentExtractorPort {
  extract(storageUri: string, format: MaterialFormat): Promise<ExtractedDocumentSection[]>;
}

interface EmbeddingProviderPort {
  readonly modelId: string;
  readonly dimension: number;
  embedBatch(texts: string[]): Promise<Float32Array[]>;
}

interface RAGRetrievalPort {
  // RF-89: busca textual exata manual
  searchExactText(query: string, scope?: RetrievalScope): ExactMatchResult[];
  // RF-90, RF-91, RF-92: busca híbrida + reranking limitada por orçamento de tokens
  retrieveForContext(request: ContextualRAGRequest): RetrievedChunkWithReference[];
}

type ContextualRAGRequest = {
  query: string;
  targetNodes?: KnowledgeNodeRef[];
  questionIds?: QuestionId[];
  materialIds?: MaterialId[];
  maxTokenBudget: number;
  topK?: number;
};

type RetrievedChunkWithReference = {
  chunkId: ChunkId;
  textContent: string;
  tokenEstimate: number;
  relevanceScore: number;
  reference: RAGReference;
};
```

## 6. Eventos de Domínio

| Evento | Emitido quando | Consumidores |
|---|---|---|
| `StudyMaterialCreated` | Novo material cadastrado. | Indexador em 2º plano (`BC-04`), Sincronização (`BC-07`) |
| `StudyMaterialVersionReplaced` | Substituição confirmada (`versionNumber` incrementado). | Indexador em 2º plano (`BC-04`), Sincronização (`BC-07`) |
| `StudyMaterialIndexingProgress` | Atualização de progresso (`0..100%`). | Interface (`presentation/`) |
| `StudyMaterialIndexed` | Conclusão do índice para `(materialId, versionNumber)`. | Interface, Orquestrador de IA (`BC-05`) |
| `StudyMaterialTrashed` / `StudyMaterialRestored` | Envio à lixeira (com remoção do índice `RN-10`) ou restauração. | Indexador (`BC-04`), Lixeira (`BC-06`), Sincronização (`BC-07`) |
