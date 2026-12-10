## Resumo
<!-- Descreva de forma objetiva o que este PR implementa ou corrige e o porquê da mudança. -->


<!-- Vincule a issue para fechamento automático no merge (ex.: Closes #42) ou remova se não aplicável. -->
Closes #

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

## Como Testar e Evidências
<!-- Liste os comandos executados localmente e, se houver alteração visual, anexe capturas de tela. -->
```powershell
# Exemplos:
# cd app; pnpm test; pnpm build
# cd app/src-tauri; cargo test
# powershell -ExecutionPolicy Bypass -File .agents/skills/studyapp-docs-auditor/scripts/verify-docs.ps1
```

---

## Checklist de Qualidade (StudyApp)
- [ ] Branch atualizada com a branch alvo (`dev` ou `main`) e sem conflitos
- [ ] Domínio puro (`app/src/domain/`) sem imports de infraestrutura/UI e invariantes validados
- [ ] Escritas em banco encapsuladas em `UnitOfWork` (eventos publicados apenas após `commit()`)
- [ ] Testes e build verificados (`pnpm test`, `pnpm build` e/ou `cargo test`)
- [ ] Auditoria de docs executada se houve mudança em `docs/StudyApp/` (`verify-docs.ps1`)
- [ ] Código revisado (sem `console.log` temporário, segredos ou arquivos fora do escopo)
