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

Antes de abrir a issue, o agente DEVE consultar o template correspondente em `.github/ISSUE_TEMPLATE/`:
* Falhas: `.github/ISSUE_TEMPLATE/01_bug_report.yml`
* Funcionalidades: `.github/ISSUE_TEMPLATE/02_feature_request.yml`
* Débito Técnico: `.github/ISSUE_TEMPLATE/03_tech_debt.yml`

O corpo (`body`) da issue DEVE conter os cabeçalhos Markdown exigidos pelo template:

### Estrutura para `[BUG]`
```markdown
### Descrição do Problema
[Explicação concisa do comportamento anômalo]

### Passos para Reproduzir
1. [Passo 1]
2. [Passo 2]
3. [Passo 3]

### Comportamento Esperado
[Comportamento correto de acordo com as especificações]

### Evidências e Logs
```shell
[Stack traces, mensagens de erro do SQLite/Tauri ou logs]
```

### Módulo Afetado
[BC-01 a BC-08, UI ou Core Nativo]

### Severidade
[Crítica | Alta | Média | Baixa]
```

### Estrutura para `[FEATURE]`
```markdown
### Contexto e Necessidade
[Necessidade ou problema do usuário/negócio a ser resolvido]

### Proposta de Solução
[Como a solução operará na perspectiva do usuário e do sistema]

### Critérios de Aceitação (Definition of Done)
- [ ] Regras de domínio validadas com testes unitários puros
- [ ] Interface com suporte aos requisitos de UI/WCAG
- [ ] Persistência transacional com controle via UnitOfWork
- [ ] Tratamento de erros e estados vazios

### Módulo Relacionado
[BC-01 a BC-08, UI ou Infraestrutura]
```

### Estrutura para `[TECH DEBT]`
```markdown
### Diagnóstico Atual
[Gargalo, violação de arquitetura ou deficiência técnica existente]

### Impacto e Riscos do Débito
[O que esse débito acarreta no sistema]

### Plano de Refatoração
[Estratégia de resolução técnica]

### Critérios de Aceitação
- [ ] Testes de regressão cobrindo o comportamento existente
- [ ] Novos testes cobrindo a refatoração
- [ ] Guardrails de arquitetura preservados

### Módulo
[Módulo ou camada técnica afetada]
```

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

Caso o MCP não esteja autenticado ou disponível, informe o usuário ou utilize a CLI `gh` conforme permitido pelo ambiente.
