# Modelagem de Materiais de Estudo e RAG Local (BC-04) - Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Registrar as decisões arquiteturais e de domínio (`DM-01` a `DM-05`), especificar os casos de uso (`UC-29` a `UC-36`) e construir o Modelo de Domínio Tático e Pipeline de RAG Local (`BC-04`), cobrindo `RF-79` a `RF-92`, `RN-08` a `RN-10` e a seção 19 do SRS.

**Architecture:** Três artefatos novos no vault Obsidian `docs/StudyApp/`: (1) `docs/StudyApp/decisions/decisoes-materiais-rag.md` resolvendo os itens da seção 27 do SRS ("modelo de material e suas versões", "estrutura do índice RAG", "estratégia de embeddings", "representação de referências de página/seção"); (2) `docs/StudyApp/modeling/usecases/materiais-rag.md` com os casos de uso `UC-29` a `UC-36`; (3) `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md` com o agregado `StudyMaterial`, entidades e objetos de valor do índice RAG, portas e invariantes `M-01` a `M-10`.

**Tech Stack:** Markdown, wikilinks do Obsidian (`[[Arquivo#Heading|Rótulo]]`), Mermaid (`flowchart`, `classDiagram`, `stateDiagram-v2`), PowerShell para verificações.

## Global Constraints

- Fonte normativa: `docs/StudyApp/requirements/SRS.md` — não modificar.
- Padrão de link: `[[SRS#<Heading exato>|<ID>]]` com travessão `—` (U+2014).
- **Dentro de tabelas Markdown**, escapar o pipe do alias: `[[SRS#RF-79 — Materiais\|RF-79]]`.
- Diagramas em Mermaid (`DR-02` do SRS). Modelagem formal seletiva (`DR-03`).
- RAG é local sempre que tecnicamente possível (`SRS §25`, item 9) e índices RAG são dados derivados reconstruíveis que não precisam ser sincronizados (`RN-21`), enquanto os arquivos de materiais/PDFs são sincronizados (`RF-93`).
- Arquivos novos em UTF-8 com fim de linha LF.

---

### Task 1: Registro de Decisões de Materiais e RAG Local (DM-01 a DM-05)

**Files:**
- Create: `docs/StudyApp/decisions/decisoes-materiais-rag.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-79` a `RF-92`, `RN-08` a `RN-10`, `RN-21`, §19, §25, §27).
- Produces:
  - Arquivo `decisoes-materiais-rag` com 5 headings exatos:
    - `DM-01 — Identidade única do material, deduplicação física e associações (RN-08)`
    - `DM-02 — Modelo de versões do material e vínculo estrito do índice RAG (RN-09 e RN-10)`
    - `DM-03 — Estrutura de chunking, referências de página/seção e busca híbrida`
    - `DM-04 — Estratégia de embeddings locais e reconstrução do índice (RN-21)`
    - `DM-05 — Ciclo de vida de indexação em segundo plano e lixeira`

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Registro de Decisões: Materiais de Estudo e RAG Local (BC-04)

**Status:** Aceitas
**Data:** 2026-10-28
**Origem:** seção 9 (`RF-79` a `RF-92`), seção 16 (`RN-08` a `RN-10`, `RN-21`), seção 19 e seção 27 ("modelo de material e suas versões", "estrutura do índice RAG", "estratégia de embeddings", "representação de referências de página/seção") do [[SRS]].

---

### DM-01 — Identidade única do material, deduplicação física e associações (RN-08)

**Contexto:** [[SRS#RF-81 — Associação de materiais|RF-81]], [[SRS#RF-82 — Reutilização|RF-82]] e [[SRS#RN-08 — Material único|RN-08]] exigem que um material associado a múltiplas disciplinas, assuntos ou questões exista como entidade única e não seja duplicado fisicamente nem no índice RAG.

**Decisão:**
- `StudyMaterial` é a raiz de agregado que representa o material lógico (`MaterialId`), contendo metadados, versão atual (`MaterialVersion`) e o conjunto de vínculos `MaterialAssociation` (que pode referenciar `KnowledgeNodeRef` de Disciplina/Assunto/Subassunto e/ou `QuestionId`).
- O arquivo binário/textual da versão atual é identificado pelo hash criptográfico `contentSha256`. Se o usuário tentar cadastrar um novo material cujo `contentSha256` já exista em um `StudyMaterial` ativo, o sistema reutiliza a entidade existente (ou oferece associá-la aos novos alvos), evitando duplicação de arquivo e de índice.

---

### DM-02 — Modelo de versões do material e vínculo estrito do índice RAG (RN-09 e RN-10)

**Contexto:** [[SRS#RF-87 — Substituição de material|RF-87]] exige confirmação antes de reindexar um material substituído; [[SRS#RN-09 — Índice por versão|RN-09]] determina que o índice RAG esteja vinculado à versão do material indexado; [[SRS#RN-10 — Exclusão de material|RN-10]] e [[SRS#RF-88 — Exclusão de material|RF-88]] exigem que excluir o material remova seu índice RAG.

**Decisão:**
- Cada `StudyMaterial` possui um contador monotônico `versionNumber` ($1, 2, \dots$) representado no value object `MaterialVersion { versionNumber, contentSha256, format, byteSize, updatedAt }`.
- Quando o usuário substitui o arquivo de um material já indexado ([[SRS#RF-87 — Substituição de material|RF-87]]), após confirmação explícita, `versionNumber` é incrementado, o índice da versão anterior é invalidado/removido e um novo job de indexação é disparado para `(materialId, versionNumber)`.
- Cada `DocumentChunk` e `RAGIndexHeader` carrega `(materialId, versionNumber, contentSha256)`. Consultas RAG só retornam chunks cuja `versionNumber` coincida com a versão ativa do `StudyMaterial`.

---

### DM-03 — Estrutura de chunking, referências de página/seção e busca híbrida

**Contexto:** [[SRS#RF-89 — Busca textual|RF-89]], [[SRS#RF-90 — Recuperação contextual|RF-90]] e [[SRS#RF-91 — Referências RAG|RF-91]] exigem busca manual por texto exato, recuperação semântica automática pela IA e preservação de referências (documento, página e capítulo/seção quando disponível).

**Decisão:**
- Na extração textual de PDF, Markdown, TXT ou página web capturada ([[SRS#RF-80 — Formatos|RF-80]]), o extrator preserva os limites estruturais (`pageNumber` para PDF; trilha de headings `sectionPath` para Markdown/HTML/PDF com sumário).
- O chunking divide o texto em blocos semânticos de tamanho alvo configurável (ex.: ~400–600 tokens com sobreposição de 15%), sem cruzar limites de seção principal, produzindo para cada chunk um value object `RAGReference`:
  - `materialId: MaterialId` e `materialTitle: string` (documento);
  - `versionNumber: number`;
  - `pageStart: number | null` e `pageEnd: number | null` (página);
  - `sectionHeading: string | null` (capítulo/seção);
  - `charOffsetStart: number` e `charOffsetEnd: number`.
- A busca combina **busca textual exata/léxica** (SQLite FTS5 para [[SRS#RF-89 — Busca textual|RF-89]]) e **busca vetorial semântica** (para [[SRS#RF-90 — Recuperação contextual|RF-90]]) com fusão de ranking (*Reciprocal Rank Fusion* — RRF) restrita aos materiais associados ao escopo temático/questão da operação atual ([[SRS#RF-92 — Contexto adaptativo|RF-92]], [[SRS#RN-11 — Contexto mínimo|RN-11]]).

---

### DM-04 — Estratégia de embeddings locais e reconstrução do índice (RN-21)

**Contexto:** a restrição 9 da seção 25 do [[SRS]] estabelece que "RAG é local sempre que tecnicamente possível", e [[SRS#RN-21 — Dados derivados|RN-21]] define que índices RAG são dados derivados reconstruíveis e não sincronizados.

**Decisão:**
- O domínio define a porta `EmbeddingProviderPort` com implementação primária **local** executada no processo nativo Rust/Tauri (ex.: modelo de embeddings multilíngue leve via ONNX Runtime / Candle local), garantindo indexação e busca semântica 100% offline e custo zero de tokens ([[SRS#RNF-01 — Baixo consumo de tokens|RNF-01]], [[SRS#RNF-02 — Offline-first|RNF-02]]).
- Cada índice armazena o `embeddingModelId` e a `dimension` utilizados. Se o modelo de embeddings for atualizado ou quando o arquivo do material chegar a outro dispositivo via sincronização ([[SRS#RF-93 — Dados sincronizados|RF-93]]), o índice local é reconstruído automaticamente em segundo plano ([[SRS#RF-83 — Indexação automática|RF-83]], [[SRS#RF-84 — Indexação em segundo plano|RF-84]]).

---

### DM-05 — Ciclo de vida de indexação em segundo plano e lixeira

**Contexto:** [[SRS#RF-83 — Indexação automática|RF-83]] a [[SRS#RF-86 — Reindexação manual|RF-86]] exigem indexação automática em segundo plano com progresso e reindexação manual; [[SRS#RF-88 — Exclusão de material|RF-88]] e [[SRS#RN-10 — Exclusão de material|RN-10]] exigem que excluir um material remova seu índice RAG.

**Decisão:**
- Ao mover um `StudyMaterial` para a lixeira (`moveToTrash`), qualquer `IndexingJob` em andamento para ele é cancelado e o seu índice RAG local (`RAGIndex`) é **removido imediatamente** (atendendo [[SRS#RN-10 — Exclusão de material|RN-10]] e liberando espaço local, já que o índice é derivado — [[SRS#RN-21 — Dados derivados|RN-21]]).
- Se o `StudyMaterial` for restaurado da lixeira (`restore`), o sistema dispara automaticamente um novo job de indexação em segundo plano ([[SRS#RF-83 — Indexação automática|RF-83]]).
~~~~

- [x] **Step 2: Verificar os 5 headings de decisão**

Run:
```powershell
Select-String -Path "docs\StudyApp\decisions\decisoes-materiais-rag.md" -Pattern "^### DM-0[1-5] — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `5`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/decisions/decisoes-materiais-rag.md
git commit -m "docs: record modeling decisions DM-01 to DM-05 for study materials and RAG"
```

---

### Task 2: Especificar os Casos de Uso de Materiais e RAG Local (UC-29 a UC-36)

**Files:**
- Create: `docs/StudyApp/modeling/usecases/materiais-rag.md`

**Interfaces:**
- Consumes: `SRS.md` (`RF-79` a `RF-92`, `RN-08` a `RN-10`), `decisoes-materiais-rag.md`.
- Produces: casos de uso `UC-29` a `UC-36` no arquivo `materiais-rag`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
# Casos de Uso: Materiais de Estudo e RAG Local (BC-04)

## 1. Objetivo e escopo

Este documento modela os casos de uso do Bounded Context **Materiais de Estudo e RAG Local (`BC-04`)**, cobrindo [[SRS#RF-79 — Materiais|RF-79]] a [[SRS#RF-92 — Contexto adaptativo|RF-92]] e [[SRS#RN-08 — Material único|RN-08]] a [[SRS#RN-10 — Exclusão de material|RN-10]].

## 2. Catálogo de Casos de Uso

| ID | Caso de uso | Requisitos | Objetivo |
|---|---|---|---|
| `UC-29` | Cadastrar material de estudo com deduplicação | [[SRS#RF-79 — Materiais\|RF-79]], [[SRS#RF-80 — Formatos\|RF-80]], [[SRS#RF-82 — Reutilização\|RF-82]], [[SRS#RN-08 — Material único\|RN-08]] | Adicionar um material (PDF, TXT, Markdown ou página web) garantindo unicidade física e de índice. |
| `UC-30` | Associar material a disciplinas, assuntos e questões | [[SRS#RF-81 — Associação de materiais\|RF-81]], [[SRS#RF-82 — Reutilização\|RF-82]], [[SRS#RN-08 — Material único\|RN-08]] | Vincular um mesmo material a múltiplos nós de conhecimento e/ou questões sem duplicá-lo. |
| `UC-31` | Indexar material automaticamente em segundo plano | [[SRS#RF-83 — Indexação automática\|RF-83]] a [[SRS#RF-85 — Progresso\|RF-85]], [[SRS#RN-09 — Índice por versão\|RN-09]] | Extrair texto, gerar chunks com referências e calcular embeddings em segundo plano exibindo progresso. |
| `UC-32` | Reindexar material manualmente | [[SRS#RF-86 — Reindexação manual\|RF-86]], [[SRS#RN-09 — Índice por versão\|RN-09]] | Reconstruir sob demanda o índice RAG da versão atual de um material. |
| `UC-33` | Substituir arquivo de material com confirmação | [[SRS#RF-87 — Substituição de material\|RF-87]], [[SRS#RN-09 — Índice por versão\|RN-09]] | Solicitar confirmação ao usuário, incrementar a versão do material e reindexar a nova versão. |
| `UC-34` | Excluir material e remover índice RAG | [[SRS#RF-88 — Exclusão de material\|RF-88]], [[SRS#RF-138 — Lixeira\|RF-138]], [[SRS#RN-10 — Exclusão de material\|RN-10]] | Mover o material para a lixeira e remover imediatamente o seu índice RAG associado. |
| `UC-35` | Pesquisar texto exato nos materiais | [[SRS#RF-89 — Busca textual\|RF-89]], [[SRS#RF-91 — Referências RAG\|RF-91]] | Realizar busca manual por termos exatos retornando trechos com documento, página e seção. |
| `UC-36` | Recuperar contexto relevante para IA (RAG adaptativo) | [[SRS#RF-72 — RAG contextual\|RF-72]], [[SRS#RF-90 — Recuperação contextual\|RF-90]] a [[SRS#RF-92 — Contexto adaptativo\|RF-92]], [[SRS#RN-11 — Contexto mínimo\|RN-11]] | Selecionar automaticamente os chunks mais relevantes e suas referências para alimentar operações de IA. |

## 3. Detalhamento dos Casos de Uso

### UC-29 — Cadastrar material de estudo com deduplicação
1. O usuário seleciona um arquivo local (`PDF`, `TXT`, `Markdown`) ou informa o conteúdo/captura de página web ([[SRS#RF-80 — Formatos|RF-80]]).
2. O sistema calcula o `contentSha256` do conteúdo.
3. Se já existir um `StudyMaterial` ativo com o mesmo `contentSha256`, o sistema informa o usuário e reutiliza a entidade existente ([[SRS#RF-82 — Reutilização|RF-82]], [[SRS#RN-08 — Material único|RN-08]]).
4. Caso contrário, cria o agregado `StudyMaterial` na versão `1` e enfileira a indexação automática (`UC-31`).

### UC-30 — Associar material a disciplinas, assuntos e questões
1. O usuário seleciona um `StudyMaterial` ativo e adiciona ou remove vínculos para disciplinas, assuntos, subassuntos e/ou questões específicas ([[SRS#RF-81 — Associação de materiais|RF-81]]).
2. O sistema valida que os alvos existem e estão ativos, e atualiza o conjunto de `MaterialAssociation` sem duplicar o arquivo nem o índice ([[SRS#RN-08 — Material único|RN-08]]).

### UC-31 — Indexar material automaticamente em segundo plano
1. Quando um material é criado, restaurado ou recebido via sincronização sem índice local, o sistema inicia um `IndexingJob` em segundo plano ([[SRS#RF-83 — Indexação automática|RF-83]], [[SRS#RF-84 — Indexação em segundo plano|RF-84]]).
2. O pipeline executa: extração → chunking com captura de página/seção → geração de embeddings locais → gravação no índice FTS e vetorial vinculado à `versionNumber` atual ([[SRS#RN-09 — Índice por versão|RN-09]]).
3. Durante o processamento, o sistema publica eventos de progresso percentual (`0%` a `100%`) para a interface ([[SRS#RF-85 — Progresso|RF-85]]).

### UC-32 — Reindexar material manualmente
1. O usuário solicita a reindexação manual de um material ([[SRS#RF-86 — Reindexação manual|RF-86]]).
2. O sistema descarta os chunks anteriores daquela versão e executa um novo `IndexingJob` em segundo plano mantendo o `versionNumber`.

### UC-33 — Substituir arquivo de material com confirmação
1. O usuário seleciona um novo arquivo para substituir um `StudyMaterial` existente.
2. Se o material já estiver indexado, o sistema solicita confirmação explícita antes de substituir e reindexar ([[SRS#RF-87 — Substituição de material|RF-87]]).
3. Após confirmação, o sistema incrementa `versionNumber`, remove o índice da versão anterior ([[SRS#RN-09 — Índice por versão|RN-09]]) e inicia o `IndexingJob` da nova versão.

### UC-34 — Excluir material e remover índice RAG
1. O usuário solicita excluir um `StudyMaterial` ([[SRS#RF-88 — Exclusão de material|RF-88]]).
2. O sistema cancela eventual indexação em curso, remove imediatamente todo o índice RAG associado ao material ([[SRS#RN-10 — Exclusão de material|RN-10]]) e move o `StudyMaterial` para a lixeira ([[SRS#RF-138 — Lixeira|RF-138]]).

### UC-35 — Pesquisar texto exato nos materiais
1. O usuário digita uma expressão de busca textual manual e filtros opcionais de disciplina/assunto/material ([[SRS#RF-89 — Busca textual|RF-89]]).
2. O sistema consulta o índice textual e retorna os trechos encontrados acompanhados de `RAGReference` (documento, página e capítulo/seção — [[SRS#RF-91 — Referências RAG|RF-91]]).

### UC-36 — Recuperar contexto relevante para IA (RAG adaptativo)
1. Quando o Agente Orquestrador (`BC-05`) precisa de base documental para gerar questões, corrigir respostas abertas ou explicar conteúdos ([[SRS#RF-72 — RAG contextual|RF-72]], [[SRS#RF-90 — Recuperação contextual|RF-90]]), ele invoca a porta `RAGRetrievalPort` passando a consulta, o escopo temático/questão e o orçamento máximo de tokens.
2. O sistema filtra apenas materiais ativos e indexados na sua versão vigente (`RN-09`) que estejam associados ao escopo da operação, executa busca híbrida + reranking e devolve apenas os chunks mais relevantes dentro do limite de tokens ([[SRS#RF-92 — Contexto adaptativo|RF-92]], [[SRS#RN-11 — Contexto mínimo|RN-11]]) com suas respectivas `RAGReference`s ([[SRS#RF-91 — Referências RAG|RF-91]]).
~~~~

- [x] **Step 2: Verificar os 8 casos de uso (`UC-29` a `UC-36`)**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\usecases\materiais-rag.md" -Pattern "^### UC-(29|3[0-6]) — " -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
```
Expected: `8`

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/usecases/materiais-rag.md
git commit -m "docs: add use cases UC-29 to UC-36 for study materials and RAG"
```

---

### Task 3: Criar o Modelo de Domínio Tático de Materiais e RAG Local

**Files:**
- Create: `docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md`

**Interfaces:**
- Consumes: `SRS.md`, `decisoes-materiais-rag.md`, `materiais-rag.md`, `context-map.md`.
- Produces:
  - Arquivo `modelo-dominio-materiais-rag`;
  - Agregado `StudyMaterial`, entidades/VOs `MaterialVersion`, `MaterialAssociation`, `RAGIndexHeader`, `DocumentChunk`, `RAGReference`, `IndexingJob`;
  - Invariantes `M-01` a `M-10`;
  - Portas `DocumentExtractorPort`, `EmbeddingProviderPort`, `RAGIndexRepositoryPort`, `RAGRetrievalPort`.

- [x] **Step 1: Criar o arquivo com o conteúdo abaixo (integral)**

~~~~markdown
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
| `M-02` | `MaterialFormat` deve pertencer aos formatos suportados (`pdf`, `txt`, `markdown`, `webpage`) e `title` não pode ser vazio. | `StudyMaterial` | [[SRS#RF-80 — Formatos\|RF-80]] |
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
~~~~

- [x] **Step 2: Verificar as 10 invariantes (`M-01` a `M-10`) e validar todos os wikilinks**

Run:
```powershell
Select-String -Path "docs\StudyApp\modeling\domain\modelo-dominio-materiais-rag.md" -Pattern "\| `M-(0[1-9]|10)` \|" -Encoding UTF8 | Measure-Object | Select-Object -ExpandProperty Count
$targets = @{
  'SRS' = 'docs\StudyApp\requirements\SRS.md'
  'decisoes-materiais-rag' = 'docs\StudyApp\decisions\decisoes-materiais-rag.md'
  'materiais-rag' = 'docs\StudyApp\modeling\usecases\materiais-rag.md'
  'modelo-dominio-materiais-rag' = 'docs\StudyApp\modeling\domain\modelo-dominio-materiais-rag.md'
}
$headings = @{}
foreach ($k in $targets.Keys) {
  $headings[$k] = Get-Content $targets[$k] -Encoding UTF8 | Where-Object { $_ -match '^#{1,6} ' } | ForEach-Object { ($_ -replace '^#{1,6} ', '').Trim() }
}
$files = 'docs\StudyApp\decisions\decisoes-materiais-rag.md', 'docs\StudyApp\modeling\usecases\materiais-rag.md', 'docs\StudyApp\modeling\domain\modelo-dominio-materiais-rag.md'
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
Expected: `10` na primeira linha e `links quebrados: 0` na última.

- [x] **Step 3: Commit**

```powershell
git add docs/StudyApp/modeling/domain/modelo-dominio-materiais-rag.md
git commit -m "docs: add tactical domain model for study materials and local RAG (BC-04)"
```

