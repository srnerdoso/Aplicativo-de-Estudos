# Issue #22 — Barra de Progresso na Indexação RAG e Toast Flutuante em Segundo Plano

**Objetivo:** Confirmar e expor o progresso da indexação RAG em segundo plano com barra de progresso na tela de Materiais e toast flutuante no canto inferior direito quando o usuário navegar para outra tela.

## Escopo de Alterações
1. **`app/src/presentation/stores/createSupportingFlowsStore.ts`**:
   - Adicionar estado `ragIndexingProgress: { active: boolean; stage: 'idle' | 'extracting' | 'chunking' | 'saving' | 'done' | 'error'; percent: number; materialTitle: string; message: string } | null` e ação `dismissRagIndexingToast()`.
   - Atualizar `indexStudyMaterialFile` e `indexStudyMaterial` para reportar etapas reais (`extracting` 25%, `chunking` 55%, `saving` 85%, `done` 100% ou `error`).
2. **`app/src/presentation/components/RagIndexingToast.tsx`** (novo):
   - Componente acessível (`role="status"`, `aria-live="polite"`) fixado em `fixed bottom-4 right-4 z-50` com barra de progresso (`role="progressbar"`, `aria-valuenow`), título do material, etapa atual e botão de fechar quando concluído/erro.
3. **`app/src/App.tsx`**:
   - Exibir barra de progresso inline no card de indexação em `materials_rag` enquanto `ragIndexingProgress?.active` for `true`.
   - Renderizar `<RagIndexingToast />` no `AppShell` sempre que `activeRoute !== 'materials_rag'` e `ragIndexingProgress !== null`.
4. **Testes**:
   - Testes unitários para transições de `ragIndexingProgress` na store e renderização SSR (`renderToStaticMarkup`) de `RagIndexingToast.tsx`.

## Critérios de Aceitação
- Indexação continua em segundo plano ao trocar de aba no `AppShell`.
- Barra de progresso visível na aba `materials_rag` e toast flutuante no canto inferior direito nas demais abas.
- `cd app; pnpm test` passa 100%.
