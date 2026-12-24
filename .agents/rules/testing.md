---
trigger: glob
globs: "app/src/**, app/src-tauri/**"
description: "Regras de estratégia de testes, dono único por camada, anti-redundância (anti-slop), organização/nomenclatura desacoplada de specs, TDD e regressões em app/src/ e app/src-tauri/."
---

# Regras de Testes do StudyApp

Diretrizes obrigatórias para criar, manter e revisar testes em `app/src/` (Vitest) e `app/src-tauri/` (`cargo test`).

---

## 1. Dono Único por Camada

Cada comportamento tem **um único dono** na pirâmide de testes. Não re-teste em camadas superiores o que já está garantido em camadas inferiores:

1. **`app/src/domain/` (Domínio Puro):**
   * Testa regras de negócio, transições de estado, invariantes e eventos acumulados em memória.
   * **Zero mocks e zero I/O** (sem SQLite, Tauri, rede ou relógio externo não injetado).
2. **`app/src/application/` (Aplicação / Casos de Uso):**
   * Testa orquestração do caso de uso, atomicidade de `TransactionRunner` (`commit`/`rollback`) e publicação de eventos **apenas após** `commit()`.
   * Usa **fakes em memória** para portas/repositórios; não re-testa individualmente cada invariante já coberto no domínio.
3. **`app/src/infrastructure/` e `app/src-tauri/` (Persistência & Nativo):**
   * Testa contratos reais contra **SQLite real exclusivamente em arquivo temporário** (`tempfile::tempdir()` no `cargo test`): migrações, pragmas (`WAL`, `foreign_keys`, `trusted_schema`), queries, transações, serialização IPC e keyring.
   * **Proibido usar banco SQLite em memória** (`:memory:` ou `Connection::open_in_memory()`): não reproduz comportamento real de `PRAGMA journal_mode = WAL`, fsync nem locks.
   * **Proibido mockar SQLite** para testar repositórios ou queries SQL.
4. **`app/src/presentation/` (Apresentação / UI):**
   * Com Vitest, testa apenas lógica pura de **stores, hooks e helpers** de estado.
   * Layout, responsividade (**Desktop + Mobile**) e fluxos visuais são validados via revisão manual e `ui-evidence-v<n>` nos PR Artifacts — **sem testes frágeis de DOM/markup ou snapshots**.

---

## 2. Guardrails Anti-Redundância ("Anti-Slop de Testes")

* **Checar antes de criar:** antes de criar qualquer arquivo ou bloco de teste, verifique os testes existentes do módulo para evitar duplicação.
* **Proibido múltiplos donos:** não criar dois arquivos de teste cobrindo o mesmo módulo, regra ou comportamento.
* **Proibido boilerplate trivial:** não escrever testes para getters/setters triviais, propriedades já garantidas por TypeScript/Zod ou renderização estática sem lógica.
* **Proibido "testes de mock":** não escrever testes cujas asserções apenas conferem chamadas a mocks (`toHaveBeenCalledWith`) sem validar mudança de estado ou resultado observável. Prefira fakes em memória ou SQLite real.
* **Proibido duplicação TS ↔ Rust:** cada regra de negócio pertence a um único lado; não duplique a mesma bateria de testes em TypeScript e Rust, exceto para validar explicitamente o contrato da fronteira IPC.
* **Sem meta artificial de 100% de cobertura:** proibido inflar cobertura de linhas com testes sem valor. O objetivo é cobrir invariantes, transições de estado e cenários de risco real.

---

## 3. Organização e Nomenclatura

* **1 arquivo dono por módulo/agregado ou caso de uso coeso**, espelhando exatamente o nome e casing do arquivo alvo (ex.: `__tests__/Discipline.spec.ts`, `__tests__/create-attempt.spec.ts`).
* **Proibido criar arquivos por issue ou bugfix** (ex.: `issue-42.spec.ts`, `discipline-bugfix.spec.ts`): novos cenários e regressões entram sempre no arquivo dono existente.
* **Nomes descritivos e desacoplados de documentos/specs:** nomes de arquivos e descrições de teste (`describe`/`it`) devem expressar o comportamento do domínio em linguagem clara e estável. **Proibido** acoplar nomes de arquivos ou testes a identificadores voláteis de especificações, requisitos, casos de uso, decisões ou issues (ex.: não usar `RF-01`, `UC-03`, `K-04`, `BC-01`, `D-02` ou `issue-96` nos nomes).

---

## 4. Ciclo TDD e Regressões

* **TDD estrito (`RED → GREEN → REFACTOR`):**
  * Obrigatório em `app/src/domain/` e `app/src/application/`.
  * Obrigatório em **toda correção de bug (`fix/*`)**: reproduza a falha com **1 teste de regressão** (falhando primeiro) dentro do arquivo dono do módulo antes de aplicar a correção.
* **Testes pragmáticos:**
  * Em `app/src/infrastructure/`, `app/src-tauri/` (IPC) e `app/src/presentation/` (stores/hooks), os testes devem acompanhar a implementação no mesmo PR, sem obrigatoriedade de *test-first*.

---

## 5. Execução e Evidências

* **Durante o desenvolvimento:** execute apenas os testes filtrados do módulo/fatia alterada (filtrando saídas longas conforme `token-efficiency.md`).
* **Antes de abrir o PR:** execute a suíte completa aplicável (`pnpm test`, `pnpm build` e/ou `cargo test`) e registre o resumo em `verification-v<n>` (conforme `git-workflow.md`).
