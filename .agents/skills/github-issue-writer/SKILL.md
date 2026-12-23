---
name: github-issue-writer
description: Guide agents to formulate, validate, and write GitHub Issues following Jira-style conventional titles and project templates via the GitHub MCP server or gh CLI. Use when reporting bugs, proposing features, documenting technical debt, or creating issues in GitHub.
---

# GitHub Issue Writer Skill

Esta skill orienta os agentes a criar issues no GitHub seguindo rigorosamente o padrão **Jira-Style** (`[TIPO]: Descrição`) e a estrutura de campos definida nos templates em `.github/ISSUE_TEMPLATE/`.

---

## 1. Regra de Nomenclatura de Títulos (Conventional Titles)

O título de toda issue DEVE iniciar com um dos prefixos padronizados em maiúsculas:

* **`[BUG]: <descrição concisa>`** — Para falhas, comportamentos anômalos, quebras de contrato ou erros de execução.
* **`[FEATURE]: <descrição concisa>`** — Para novas capacidades funcionais, telas, fluxos ou requisitos de negócio.
* **`[TECH DEBT]: <descrição concisa>`** — Para refatoração, desacoplamento, performance, conformidade arquitetural ou testes faltantes.

---

## 2. Consulta aos Templates do Projeto

Antes de abrir a issue, leia **apenas** o `.yml` correspondente em `.github/ISSUE_TEMPLATE/` e siga os cabeçalhos Markdown exigidos por ele:
* Falhas: `.github/ISSUE_TEMPLATE/01_bug_report.yml`
* Funcionalidades: `.github/ISSUE_TEMPLATE/02_feature_request.yml`
* Débito Técnico: `.github/ISSUE_TEMPLATE/03_tech_debt.yml`

---

## 3. Criação da Issue via Ferramenta MCP (`issue_write`)

Quando a ferramenta MCP do GitHub estiver disponível (`github-mcp-server` ou `docker-github`), utilize a tool lazy `issue_write` através de `call_mcp_tool`:

```json
{
  "ServerName": "github-mcp-server",
  "ToolName": "issue_write",
  "Arguments": {
    "method": "create",
    "owner": "<OWNER>",
    "repo": "<REPO>",
    "title": "[TIPO]: Descrição objetiva",
    "labels": ["type: <bug|feature|tech-debt>", "triage"],
    "body": "### Cabeçalho 1\n...\n### Cabeçalho 2\n..."
  }
}
```

Caso o MCP não esteja autenticado ou disponível, informe o usuário e **peça permissão explícita** antes de utilizar a CLI `gh`.
