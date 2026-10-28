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
