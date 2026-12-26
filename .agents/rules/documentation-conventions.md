---
trigger: model_decision
description: "Aplicar ao criar, editar ou revisar documentação Markdown, wikilinks Obsidian, tabelas, diagramas Mermaid ou identificadores formais do StudyApp."
---

# Convenções e Padrões de Documentação do StudyApp

Regras editoriais para documentação Markdown e artefatos de planejamento. Para auditoria automatizada, use a skill `studyapp-docs-auditor`; para matrizes de IDs formais, consulte `studyapp-spec-navigator`.

---

## 1. Escape de Pipes em Wikilinks Obsidian dentro de Tabelas

Todo pipe (`|`) dentro de links Obsidian em células de tabelas Markdown **DEVE** ser escapado com barra invertida (`\|`) para não quebrar colunas:

* **Incorreto:** `| UC-01 | [[docs/StudyApp/modeling/usecases/organizacao-conhecimento.md#UC-01|UC-01]] |`
* **Correto:** `| UC-01 | [[docs/StudyApp/modeling/usecases/organizacao-conhecimento.md#UC-01\|UC-01]] |`

*(Em texto corrido fora de tabelas, o pipe padrão `[[Arquivo#Seção|Rótulo]]` é permitido.)*

---

## 2. Integridade de Wikilinks e Nomenclatura

* Todo wikilink deve apontar para um arquivo existente e cabeçalho literal válido; prefira caminhos a partir da raiz ou de `docs/StudyApp/`.
* Nomes de arquivos e pastas de documentação devem usar exclusivamente `kebab-case` (letras minúsculas, números e hífens; sem acentos, espaços ou caracteres especiais).

---

## 3. Imutabilidade de Identificadores Formais

* **NUNCA** renomeie, reatribua ou reutilize IDs consolidados (`D`, `DS`, `DD`, `DM`, `DA`, `DL`, `DY`, `UC-01..UC-62`, invariantes `K`, `Q`, `S`, `A`, `P`, `M`, `AI`, `L`, `Y`).
* Itens descontinuados devem ser marcados como `DEPRECATED`, preservando o ID histórico.
* Novos itens entram sempre ao final da sequência do respectivo domínio. (Consulte `studyapp-spec-navigator/references/matrices.md` para faixas exatas.)

---

## 4. Tabelas Markdown e Diagramas Mermaid

* **Tabelas:** Mantenha o mesmo número de colunas/pipes em todas as linhas; preencha células vazias com `-` ou espaço.
* **Mermaid suportados:** `flowchart TD`/`LR`, `sequenceDiagram`, `stateDiagram-v2`, `classDiagram`, `erDiagram`, `xychart-beta`.
* **Rótulos Mermaid:** Envolva rótulos com parênteses, colchetes ou pontuação em aspas duplas (ex: `A["Início (Tentativa)"]`). Evite tags HTML (`<br/>`, `<b>`, `<span>`) em rótulos.

---

## 5. Auditoria Automatizada Obrigatória

Após alterações em `docs/StudyApp/`, execute:

```powershell
powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1
```

Critério: exit code `0` (0 pipes desescapados, 0 wikilinks quebrados, contagens formais íntegras).

*(Nota: `docs/specs/<modulo>/<operacao>.md` segue `kebab-case` e tabelas válidas, mas fica fora de `docs/StudyApp/` e **não** é auditado pelo `verify-docs.ps1`.)*
