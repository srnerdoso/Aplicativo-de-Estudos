---
name: studyapp-flow-visualizer
description: Gera e atualiza visualizações HTML standalone de fluxos de módulos em docs/flows/ usando o código real via GitNexus como fonte da verdade. Use ao finalizar um módulo ou quando o usuário pedir para documentar/visualizar o fluxo de casos de uso em HTML.
---

# StudyApp Flow Visualizer (`docs/flows/`)

Esta skill gera visualizações HTML interativas e standalone (sem servidor, abre via `file://`) com **1 aba por Use Case de aplicação** e **4 estágios clicáveis** (`Entrada` → `Processamento` → `Saída` → `Exceções`).

## Princípios

1. **Código via GitNexus é a fonte da verdade:** extraia o fluxo real do código em `app/src/` (e `app/src-tauri/` se houver IPC), sem copiar textos longos de `docs/StudyApp/`.
2. **Arquivo único de dados por módulo:** edite apenas `docs/flows/data/<modulo>.json` seguindo `docs/flows/schema.json`.
3. **Progressive Disclosure:** mantenha `summary` e `steps` curtos e diretos (uma informação por vez); coloque `arquivo:linha`, payloads, invariantes e detalhes de UI/IPC em `details[]` (recolhidos por padrão).
4. **Isolamento:** nunca altere `docs/StudyApp/` ao gerar fluxos HTML.

## Fluxo de Execução

1. **Descubra o módulo via GitNexus (MCP):**
   - Chame `list_repos` para obter o nome exato do repositório.
   - Use `query` / `context` / `trace` para localizar os Use Cases de aplicação do módulo, suas entradas, chamadas de domínio/repositório, eventos pós-commit e exceções/erros lançados.
2. **Escreva ou atualize `docs/flows/data/<modulo>.json`:**
   - Respeite `docs/flows/schema.json`:
     - `module`: `slug` (kebab-case), `name`, `summary`, `sourceRef` (branch ou commit curto), `updatedAt` (`YYYY-MM-DD`).
     - `useCases[]`: 1 item por Use Case de aplicação, com `stages.input`, `stages.processing`, `stages.output` e `stages.exceptions`.
     - Em cada `detail`: `kind` ∈ `code` | `payload` | `rule` | `ui_ipc`, com `location` (`caminho/arquivo.ts:linha`) quando aplicável.
3. **Gere o HTML standalone:**
   ```powershell
   node docs/flows/build-flow.mjs <modulo>
   ```
   Isso valida o JSON e gera `docs/flows/<modulo>.html`.
4. **Verifique:**
   - Confirme saída `[build-flow] Gerado: ...` sem erros.
   - Se o módulo acabou de ser alterado, garanta que `docs/flows/data/<modulo>.json` e `docs/flows/<modulo>.html` estão sincronizados antes do commit.
