---
trigger: model_decision
description: "Aplicar antes de explorar, depurar, refatorar ou ler múltiplos arquivos de código em app/src/ ou app/src-tauri/: priorizar o MCP gitnexus e as skills gitnexus-* em vez de leituras amplas de arquivos."
---

# GitNexus-First (Política de Exploração de Código)

Para qualquer tarefa em `app/src/` ou `app/src-tauri/` que exija entender fluxos, rastrear chamadores ou avaliar impacto, **não leia múltiplos arquivos em cascata** nem faça varreduras amplas no repositório para descobrir dependências.

1. **Ative a skill adequada** (`gitnexus-exploring`, `gitnexus-impact-analysis`, `gitnexus-debugging`, `gitnexus-refactoring` ou `gitnexus-guide`) e consulte primeiro o MCP `gitnexus` (`repo: "studyapp"`).
2. **Leitura cirúrgica:** use `read_file` apenas nos arquivos e intervalos de linhas (`StartLine`/`EndLine`) necessários para editar ou verificar invariantes após o mapeamento pelo grafo.
3. **Exceções:**
   * Documentação/specs (`docs/StudyApp/**` → use `studyapp-spec-navigator`), `.agents/**`, configs (`package.json`, YAML/TOML/JSON) e edições pontuais onde o usuário já informou o `@arquivo`.
4. **Reindexação no ambiente local (sobrescreve referências a `node .gitnexus/run.cjs` nas skills):**
   * Se `staleness` indicar `behind` ou `diverged`, execute `docker exec -w /workspace/studyapp gitnexus-mcp gitnexus analyze`.
   * Se o container/MCP estiver indisponível, faça fallback com busca pontual (`rg -n`) + leitura por trecho de linhas.
