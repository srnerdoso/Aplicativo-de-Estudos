---
name: studyapp-docs-auditor
description: Automated audit tool and execution guidelines for verifying the integrity of the 27 specification documents in docs/StudyApp/. Use when validating Obsidian wikilinks, verifying table pipe escaping, checking formal counts of decisions (40), use cases (62), invariants (91), and DDL tables (17), or running pre-commit and CI/CD documentation checks.
---

# StudyApp Documentation Auditor

Esta skill fornece o utilitário executável e o protocolo de validação contínua para auditar a integridade estrutural e referencial de todos os **27 documentos formais de especificação e modelagem DDD** do StudyApp em `docs/StudyApp/`.

---

## 1. Escopo das Verificações

O script auditor executa 6 verificações estritas:

| # | Verificação | Regra Auditada | Critério de Sucesso |
|---|---|---|---|
| **1** | **Integridade de Wikilinks** | Todo link no formato `[[Arquivo#Seção\|Rótulo]]` ou `[[Arquivo]]` deve apontar para um arquivo `.md` existente em `docs/StudyApp/`. | 0 links quebrados (atualmente ~1079 wikilinks verificados). |
| **2** | **Escape de Pipes em Tabelas** | Em células de tabelas Markdown (`\| ... \|`), pipes dentro de links Obsidian devem ser escapados como `\|` para não corromper o layout tabular. | 0 pipes desescapados dentro de `[[...]]` em tabelas. |
| **3** | **Decisões Formais (40)** | Todas as 40 decisões formais devem estar documentadas nos arquivos em `decisions/`: `D-01..D-06` (6), `DS-01..DS-06` (6), `DD-01..DD-06` (6), `DM-01..DM-05` (5), `DA-01..DA-06` (6), `DL-01..DL-05` (5), `DY-01..DY-06` (6). | Exatamente 40 decisões únicas presentes. |
| **4** | **Casos de Uso (62)** | Todos os 62 casos de uso formais (`UC-01` a `UC-62`) devem estar definidos nos arquivos em `modeling/usecases/`. | Exatamente 62 Casos de Uso únicos presentes. |
| **5** | **Invariantes de Domínio (91)** | Todos os 91 invariantes devem estar declarados: `K-01..K-07` (7), `Q-01..Q-11` (11), `S-01..S-06` (6), `A-01..A-12` (12), `P-01..P-10` (10), `M-01..M-10` (10), `AI-01..AI-12` (12), `L-01..L-11` (11), `Y-01..Y-12` (12). | Todos os 91 invariantes identificados. |
| **6** | **Tabelas DDL no SQLite (17)** | O arquivo `architecture/persistencia-sqlite.md` deve conter as declarações DDL de exatamente 14 tabelas primárias sincronizáveis e 3 tabelas derivadas locais. | Todas as 17 tabelas encontradas no DDL. |

---

## 2. Como Executar a Auditoria

O script executável PowerShell está localizado em [verify-docs.ps1](./scripts/verify-docs.ps1).

### Execução via Terminal (PowerShell):
```powershell
powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1
```

### Códigos de Saída (Exit Codes):
* `0`: Todas as 6 verificações passaram com 100% de conformidade.
* `1`: Foram detectados erros ou inconsistências (com lista detalhada de arquivos e números de linha).

---

## 3. Guia de Correção de Problemas Comuns

### 1. Wikilink Quebrado
* **Mensagem:** `[FALHA] wikilink(s) quebrado(s) encontrado(s): arquivo.md:42 -> '[[doc-inexistente#Secao\|Label]]' (Alvo nao encontrado)`
* **Solução:** Verifique a ortografia do arquivo-alvo em `docs/StudyApp/`. Se o arquivo foi renomeado ou movido, atualize o wikilink para o nome base exato do arquivo destino (sem a extensão `.md` necessária).

### 2. Pipe Desescapado em Célula de Tabela
* **Mensagem:** `[FALHA] pipe(s) desescapado(s) em tabelas: arquivo.md:55 -> '[[SRS#RF-01 - Descrição|RF-01]]'`
* **Solução:** Adicione uma barra invertida antes do pipe dentro do wikilink:
  * **Incorreto:** `| Coluna 1 | [[SRS#RF-01 - Descrição|RF-01]] |`
  * **Correto:** `| Coluna 1 | [[SRS#RF-01 - Descrição\|RF-01]] |`

### 3. Divergência na Contagem de Decisões, UCs ou Invariantes
* **Mensagem:** `[FALHA] Esperadas 40 decisoes unicas, encontradas X.`
* **Solução:**
  * Use a skill `studyapp-spec-navigator` para consultar a lista mestre.
  * Certifique-se de não duplicar IDs existentes nem pular sequências.
  * Títulos de decisões devem iniciar com `### DX-xx - Título`.
  * Casos de uso devem seguir o padrão `### UC-xx: Título`.
  * Invariantes devem constar em tabelas (`| K-01 |` ou `| `K-01` |`) ou cabeçalhos.
