# AGENTS.md — Protocolo Operacional do StudyApp

Diretrizes essenciais (*always-on*) para agentes de IA e engenheiros no repositório **StudyApp**. Detalhes técnicos, matrizes e catálogos vivem sob demanda em `.agents/rules/`, `.agents/skills/` e `docs/StudyApp/`.

---

## 1. Identidade e Stack

* **Produto:** StudyApp — plataforma **Local-First / Offline-First** de estudos, banco de questões, simulados auditáveis, pontos fracos e IA anti-spoiler.
* **Arquitetura:** Hexagonal (*Ports and Adapters*) + DDD Tático (`app/src/domain/`, `application/`, `infrastructure/`, `presentation/`).
* **Stack:** Tauri 2 (Rust, `rusqlite`/SQLCipher, `keyring`, ONNX local) • React + TypeScript Strict + Zustand + Tailwind + Zod • SQLite (WAL + FTS5) • Sync Google Drive (PKCE, HLC, E2EE) • Gemini API (`BYOK`).

---

## 2. Protocolo Operacional

1. **Spec-First:** Nunca adivinhe regras ou schemas; use `studyapp-spec-navigator` e leia `docs/StudyApp/` antes de planejar ou codificar. Para alinhar uma operação específica (nova, evolução ou memória de módulo existente), use `studyapp-feature-spec` para gerar a spec viva em `docs/specs/<modulo>/<operacao>.md` antes de chamar `writing-plans`.
2. **91 Invariantes:** Valide todos os invariantes aplicáveis (`K..Y`) em qualquer mutação de domínio.
3. **TDD e Evidência:** Escreva testes puros de domínio antes de implementar (`studyapp-domain-builder`) e confirme a saída real dos testes/auditorias antes de concluir.
4. **Fronteira de Artefatos:** `docs/StudyApp/` (base formal/SRS) → `docs/specs/` (contrato vivo por operação, atualizado no mesmo PR se regra mudar) → `writing-plans` (plano TDD temporário, descartado após merge) → `docs/flows/` (mapa visual do código real pós-implementação).

---

## 3. Guardrails Inegociáveis (Resumo)

*(Detalhes completos em `.agents/rules/architecture-and-ddd.md`)*

1. **Domínio Puro (`app/src/domain/`):** zero frameworks, Tauri, React, SQLite ou I/O.
2. **Transações e Eventos:** escritas via `TransactionRunner`; eventos no `InProcessEventBus` só pós-`commit()`.
3. **Segregação SQLite:** 14 tabelas primárias sincronizam; 3 derivadas (`RN-21`) são locais.
4. **Imutabilidade de Simulados:** `QuestionSnapshot` congelado na `Attempt`; revisões append-only em `answer_revisions`.
5. **Segurança e IA:** `AntiSpoilerPolicy` (`AI-03`), `StagedOperation` (`AI-05`) e segredos no OS Keyring (`SEC-01`).
6. **Dependências da Stack:** verifique `app/package.json` e `app/src-tauri/Cargo.toml` antes de codificar; proibido fallback silencioso para dependências oficiais ausentes (pare e peça aprovação ao Coordinator/usuário).

---

## 4. Contexto Sob Demanda

* **Código (`app/src/**`, `app/src-tauri/**`):** `.agents/rules/architecture-and-ddd.md` e `.agents/rules/testing.md` *(carregadas via glob)*.
* **Dependências e Stack / Fallbacks:** `.agents/rules/dependencies-and-stack.md` *(sob demanda)*.
* **Git / Branches / PRs / PR Artifacts / Higiene de Worktrees (`CARGO_TARGET_DIR`):** `.agents/rules/git-workflow.md` *(sob demanda)*.
* **Documentação Markdown / Wikilinks / Mermaid:** `.agents/rules/documentation-conventions.md` *(sob demanda)*.
* **Skills:** `studyapp-spec-navigator` (specs formais/BCs/matrizes) • `studyapp-feature-spec` (specs vivas por operação em `docs/specs/`) • `studyapp-domain-builder` (TDD) • `studyapp-docs-auditor` (auditoria de `docs/StudyApp/`) • `studyapp-flow-visualizer` (mapas HTML em `docs/flows/`).

---

## 5. Comandos Rápidos

```powershell
cd app; pnpm test
cd app/src-tauri; cargo test
powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1
```
