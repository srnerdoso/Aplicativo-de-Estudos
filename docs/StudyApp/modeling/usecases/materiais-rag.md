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
