## Resumo
<!-- Descreva de forma objetiva o que este PR implementa ou corrige e o porquê da mudança. -->


<!-- Vincule a issue relacionada (ex.: Refs #42). Use Closes #42 apenas após marcar checklists e confirmar fechamento com o usuário. -->
Refs #

---

## Fora de Escopo
<!-- Liste explicitamente o que NÃO faz parte deste PR para facilitar a revisão. -->
- 

---

## Tipo de Mudança
<!-- Marque com [x] o tipo correspondente (alinhado ao Conventional Commits). -->
- [ ] `feat`: Nova funcionalidade
- [ ] `fix`: Correção de bug
- [ ] `hotfix`: Correção urgente em produção (`main`)
- [ ] `refactor`: Refatoração sem alteração de comportamento externo
- [ ] `docs`: Alterações apenas em documentação / especificações (`docs/StudyApp/`)
- [ ] `test`: Adição ou correção de testes
- [ ] `chore` / `ci`: Build, dependências, regras de agentes ou workflows

---

## Módulo / Escopo Afetado
<!-- Marque os contextos ou camadas impactadas. -->
- [ ] `BC-01` (Conhecimento e Questões)
- [ ] `BC-02` (Simulados e Tentativas)
- [ ] `BC-03` (Desempenho e Pontos Fracos)
- [ ] `BC-04` (Materiais de Estudo e RAG)
- [ ] `BC-05` (IA e Assistência Pedagógica)
- [ ] `BC-06` (Ciclo de Vida e Backup)
- [ ] `BC-07` (Sincronização Nuvem)
- [ ] `BC-08` (Segurança, Keyring e Privacidade)
- [ ] `UI / Presentation` (React / Zustand / Tailwind)
- [ ] `Core Nativo` (Tauri / Rust / SQLite)
- [ ] `Infra / Docs / CI`

---

## PR Artifacts (Aba Artifacts)
<!-- Obrigatório em PRs de código, UI ou comportamento (feat, fix, refactor, perf). -->
- [ ] `manual-review-v<n>` — guia de revisão manual (o que testar na UI/fluxo, cenários esperados e edge cases)
- [ ] `verification-v<n>` — evidências de verificação automatizada (resumo de testes, build/typecheck, `verify-docs`)
- [ ] `ui-evidence-v<n>` — evidências visuais **Desktop + Mobile** (obrigatório quando houver alteração de UI)

<!-- Fallback: se a tool pull_request_artifact_write não estiver ativa no MCP e o uso de gh pr-artifact não for autorizado/possível, registre o resumo de forma enxuta aqui na descrição. -->

---

## Checklist de Qualidade (StudyApp)
- [ ] Branch atualizada com a branch alvo (`dev` ou `main`) e sem conflitos
- [ ] Escopo único, sem *spec drift* e dentro do *soft cap* (~10–15 arquivos / ~400–500 LOC de produção) ou com justificativa explícita
- [ ] Domínio puro (`app/src/domain/`) sem imports de infraestrutura/UI e invariantes validados
- [ ] Escritas em banco encapsuladas em `TransactionRunner` (eventos publicados apenas após `commit()`)
- [ ] Aderência às dependências da stack oficial (sem fallback silencioso; dependências ausentes escaladas e aprovadas)
- [ ] Testes seguem `.agents/rules/testing.md` (dono único, sem redundância, nomes desacoplados de specs)
- [ ] Testes e build verificados (`pnpm test`, `pnpm build` e/ou `cargo test`)
- [ ] Auditoria de docs executada se houve mudança em `docs/StudyApp/` (`verify-docs.ps1`)
- [ ] Código revisado (sem `console.log` temporário, segredos ou arquivos fora do escopo)
