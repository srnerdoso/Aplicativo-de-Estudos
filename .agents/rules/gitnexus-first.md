---
trigger: model_decision
description: "Aplicar antes de explorar, depurar, refatorar ou ler múltiplos arquivos de código em app/src/ ou app/src-tauri/: priorizar o MCP gitnexus e as skills gitnexus-* em vez de leituras amplas de arquivos."
---

# GitNexus-First (Delta do StudyApp)

Siga a regra global `gitnexus-global.md` (MCP-first, `list_repos`, `GITNEXUS_MCP_READ_ONLY=1` e uso restrito do CLI), com as definições específicas deste repositório:

* **Repositório registrado:** informe `repo: "studyapp"` em toda chamada MCP (`app/src/` e `app/src-tauri/`).
* **Exceções:** documentação/specs (`docs/StudyApp/**` → use `studyapp-spec-navigator`), `.agents/**`, configs (`package.json`, YAML/TOML/JSON) e edições pontuais em que o usuário já informou o `@arquivo`.
* **Swarm worktrees:** worktrees criados fora de `C:/Users/vfval/Projetos` não estão montados em `/workspace`; use `detect_changes` apenas em checkouts dentro de `/workspace` ou faça fallback com `git diff`.
