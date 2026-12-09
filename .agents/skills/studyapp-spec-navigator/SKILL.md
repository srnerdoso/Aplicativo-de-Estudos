---
name: studyapp-spec-navigator
description: Guides agents and developers through navigating, searching, and cross-referencing the 27 specification and DDD modeling documents of StudyApp across bounded contexts BC-01 to BC-08, decisions D-01..DY-06, use cases UC-01..UC-62, and invariants K-01..Y-12. Use when planning features, researching requirements, verifying domain rules, or locating architecture contracts.
---

# StudyApp Specification Navigator

Guia de roteamento rápido para os **27 documentos formais de especificação e modelagem DDD** em `docs/StudyApp/`.

> [!IMPORTANT]
> **Spec-First:** Nunca adivinhe contratos de dados, regras de negócio, nomes de campos SQLite ou fluxos de caso de uso. Consulte sempre os documentos originais antes de planejar ou codificar.

---

## 1. Roteamento Rápido: Tarefa → Especificação (`docs/StudyApp/`)

| Se a sua tarefa envolve... | Leia estes arquivos em `docs/StudyApp/` |
|---|---|
| **Árvore de Conhecimento, Disciplinas, Assuntos, DAG (`BC-01`)** | `modeling/domain/modelo-dominio-questoes.md` (seções 4–5), `decisions/decisoes-organizacao-conhecimento.md` (`D-01, D-02, D-06`), `modeling/usecases/organizacao-conhecimento.md` (`UC-01..03`) |
| **Banco de Questões, Enunciados, Gabaritos, Rascunhos (`BC-01`)** | `modeling/domain/modelo-dominio-questoes.md` (seções 6–7), `decisions/decisoes-organizacao-conhecimento.md` (`D-03..D-05`), `modeling/usecases/organizacao-conhecimento.md` (`UC-04..10`) |
| **Simulados, Critérios Dinâmicos, Tentativas, Snapshots (`BC-02`)** | `modeling/domain/modelo-dominio-simulados.md`, `decisions/decisoes-simulados-tentativas.md` (`DS-01..DS-06`), `modeling/usecases/simulados-tentativas.md` (`UC-11..20`) |
| **Desempenho, Pontos Fracos, Simulado de Recuperação (`BC-03`)** | `modeling/domain/modelo-dominio-desempenho.md`, `decisions/decisoes-desempenho-pontos-fracos.md` (`DD-01..DD-06`), `modeling/usecases/desempenho-pontos-fracos.md` (`UC-21..28`) |
| **Materiais (PDF/MD/EPUB), Chunking, Embeddings, RAG (`BC-04`)** | `modeling/domain/modelo-dominio-materiais-rag.md`, `decisions/decisoes-materiais-rag.md` (`DM-01..DM-05`), `modeling/usecases/materiais-rag.md` (`UC-29..36`) |
| **Agentes IA, Gemini, Anti-Spoiler, Staging, Skills (`BC-05`)** | `architecture/arquitetura-ia-skills.md`, `decisions/decisoes-ia-agentes-skills.md` (`DA-01..DA-06`), `modeling/usecases/ia-agentes-skills.md` (`UC-37..46`) |
| **Lixeira (`TrashBatchId`), Backup ZIP, Importação (`BC-06`)** | `modeling/domain/modelo-ciclo-vida-importacao-backup.md`, `decisions/decisoes-ciclo-vida-importacao-backup.md` (`DL-01..DL-05`), `modeling/usecases/ciclo-vida-importacao-backup.md` (`UC-47..54`) |
| **Sync Google Drive, HLC, Conflitos, Tombstones (`BC-07`)** | `architecture/arquitetura-sincronizacao.md`, `decisions/decisoes-sincronizacao.md` (`DY-01..DY-06`), `modeling/usecases/sincronizacao.md` (`UC-55..62`) |
| **Schema DDL SQLite, Migrações, WAL, `UnitOfWork` (`BC-08`)** | `architecture/persistencia-sqlite.md`, `architecture/arquitetura-sistema.md` |
| **Keyring OS, Logs, Telemetria, UI, WCAG, Testes (`BC-08`)** | `architecture/seguranca-observabilidade-ui.md` (seções 2–5), `architecture/arquitetura-sistema.md` |

---

## 2. Referências Detalhadas (Carregamento Sob Demanda)

Consulte os arquivos abaixo apenas quando precisar do catálogo completo ou das matrizes consolidadas:

* **Inventário dos 27 Documentos e Catálogo Detalhado `BC-01`..`BC-08` (diretórios, agregados, decisões, UCs e exemplos de invariantes):**
  [references/documents-and-bcs.md](./references/documents-and-bcs.md)
* **Matrizes Formais (40 Decisões, 91 Invariantes e Schema das 17 Tabelas SQLite com estratégia de merge):**
  [references/matrices.md](./references/matrices.md)

---

## 3. Comandos Rápidos de Busca (PowerShell)

```powershell
# Localizar um Invariante (ex: AI-03), Decisão (ex: DS-02), UC (ex: UC-14) ou RN (ex: RN-21)
Get-ChildItem -Recurse docs/StudyApp -Filter *.md | Select-String -Pattern "\bAI-03\b"
Get-ChildItem -Recurse docs/StudyApp -Filter *.md | Select-String -Pattern "\bDS-02\b"
Get-ChildItem -Recurse docs/StudyApp -Filter *.md | Select-String -Pattern "\bUC-14\b"
Get-ChildItem -Recurse docs/StudyApp -Filter *.md | Select-String -Pattern "\bRN-21\b"
```
