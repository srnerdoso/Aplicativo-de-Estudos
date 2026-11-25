---
name: studyapp-docs-auditor
description: Automated audit tool and execution guidelines for verifying the integrity of the 27 specification documents in docs/StudyApp/. Use when validating Obsidian wikilinks, verifying table pipe escaping, checking formal counts of decisions (40), use cases (62), invariants (91), and DDL tables (17), or running pre-commit and CI/CD documentation checks.
---

# StudyApp Documentation Auditor

Utilitário executável e protocolo de validação para auditar a integridade estrutural e referencial dos **27 documentos formais** em `docs/StudyApp/`.

---

## 1. Escopo das 6 Verificações

| # | Verificação | Critério de Sucesso |
|---|---|---|
| **1** | **Wikilinks** | 0 links quebrados (`[[Arquivo#Seção\|Rótulo]]` ou `[[Arquivo]]` apontam para `.md` existente em `docs/StudyApp/`). |
| **2** | **Escape de Pipes em Tabelas** | 0 pipes desescapados dentro de `[[...]]` em células de tabelas Markdown (usar `\|`). |
| **3** | **Decisões Formais (40)** | Exatamente 40 decisões únicas em `decisions/` (`D`, `DS`, `DD`, `DM`, `DA`, `DL`, `DY`). |
| **4** | **Casos de Uso (62)** | Exatamente 62 Casos de Uso únicos (`UC-01` a `UC-62`) em `modeling/usecases/`. |
| **5** | **Invariantes (91)** | Todos os 91 invariantes declarados (`K`, `Q`, `S`, `A`, `P`, `M`, `AI`, `L`, `Y`). |
| **6** | **Tabelas DDL SQLite (17)** | Exatamente 14 tabelas primárias + 3 derivadas em `architecture/persistencia-sqlite.md`. |

*(Para o detalhamento completo das faixas de IDs, consulte `studyapp-spec-navigator/references/matrices.md`.)*

---

## 2. Execução

Script: [verify-docs.ps1](./scripts/verify-docs.ps1)

```powershell
powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1
```

* Exit code `0`: 100% conforme.
* Exit code `1`: erros detectados com arquivo e número de linha.

---

## 3. Correção de Problemas Comuns

* **Wikilink Quebrado:** Verifique o nome base exato do arquivo destino em `docs/StudyApp/` (sem `.md` obrigatório).
* **Pipe Desescapado em Tabela:** Troque `[[SRS#RF-01|RF-01]]` por `[[SRS#RF-01\|RF-01]]` dentro de células de tabela.
* **Divergência de Contagem:** Consulte `studyapp-spec-navigator/references/matrices.md`. Formatos esperados: decisões `### DX-xx - Título`, UCs `### UC-xx: Título`, invariantes em tabelas (`| K-01 |` ou `| \`K-01\` |`) ou cabeçalhos.
