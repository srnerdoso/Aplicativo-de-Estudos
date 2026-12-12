---
trigger: model_decision
description: "Aplicar antes de explorar, depurar, refatorar ou ler múltiplos arquivos de código em app/src/ ou app/src-tauri/: priorizar o MCP gitnexus e as skills gitnexus-* em vez de leituras amplas de arquivos."
---

# GitNexus-First (Política de Exploração de Código)

Para qualquer tarefa em `app/src/` ou `app/src-tauri/` que exija entender fluxos, rastrear chamadores ou avaliar impacto, **não leia múltiplos arquivos em cascata** nem faça varreduras amplas no repositório para descobrir dependências.

1. **Preferência absoluta pelo MCP e seleção de repo:** Priorize **sempre** o MCP `gitnexus` em vez do CLI ou leituras amplas de arquivos. Execute `list_repos` primeiro (paginando com `offset` se `hasMore: true`) para confirmar o `repo` registrado (`"studyapp"` via `.gitnexusrc`), ative a skill adequada (`gitnexus-exploring`, `gitnexus-impact-analysis`, `gitnexus-debugging`, `gitnexus-refactoring` ou `gitnexus-guide`) e informe `repo: "studyapp"` explicitamente em toda chamada MCP.
2. **Leitura cirúrgica:** use `read_file` apenas nos arquivos e intervalos de linhas (`StartLine`/`EndLine`) necessários para editar ou verificar invariantes após o mapeamento pelo grafo.
3. **Exceções:**
   * Documentação/specs (`docs/StudyApp/**` → use `studyapp-spec-navigator`), `.agents/**`, configs (`package.json`, YAML/TOML/JSON) e edições pontuais onde o usuário já informou o `@arquivo`.
4. **Sobrescritas do ambiente local (prevalecem sobre `node .gitnexus/run.cjs` ou `docker exec` nas skills `gitnexus-*`):**
   * **MCP somente leitura (`GITNEXUS_MCP_READ_ONLY=1`):** O servidor MCP global não expõe `cypher`, `rename`, `read_file`, `grep`, `group_list`, `group_sync` nem `refresh_index`. Para leitura/busca textual use `read_file`, `git grep -n` ou `Select-String`, e para refatorações aplique edições manuais verificadas.
   * **Uso restrito do CLI do GitNexus (apenas com permissão ou pedido direto do usuário):** Nunca execute o CLI por iniciativa própria; o MCP já resolve os casos normais. O uso principal do CLI é reindexar quando `staleness.status` indicar `behind` ou `diverged` — peça confirmação ao usuário para rodar `docker compose -f "C:/Users/vfval/Projetos/docker-services/gitnexus/compose.yaml" exec -T gitnexus-server gitnexus analyze "/workspace/Aplicativo de Estudos"`.
   * **Swarm worktrees:** Worktrees criados fora de `C:/Users/vfval/Projetos` (ex.: `~/.gemini/antigravity/worktrees`) não estão montados em `/workspace`; use `detect_changes` apenas em checkouts dentro de `/workspace` ou faça fallback com `git diff`.
   * **Fallback se o MCP estiver indisponível:** Faça busca pontual com `git grep -n` ou `Select-String` + `read_file` por trecho de linhas.
