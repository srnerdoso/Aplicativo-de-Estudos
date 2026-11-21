# Issue #23 — Persistir e Reidratar Histórico Local de Conversas do Tutor IA

**Objetivo:** Garantir que as conversas do Tutor Pedagógico IA persistidas em `ai_conversations` sejam listadas, reidratadas ao abrir o app e selecionáveis na interface, além de permitir iniciar novas conversas.

## Escopo de Alterações
1. **`app/src/application/ai/AiUseCases.ts`**:
   - Adicionar `listConversations(): Promise<Conversation[]>` e `getConversation(conversationId: string): Promise<Conversation | null>` no `AiApplicationService` usando o `conversationRepo` existente.
2. **`app/src/presentation/stores/createSupportingFlowsStore.ts`**:
   - Adicionar estado `conversations: Conversation[]`, `isLoadingConversations: boolean` e ações `loadConversations()`, `selectConversation(conversationId: string)`, `startNewConversation()`.
   - Ao enviar mensagem com sucesso, atualizar a lista `conversations` para refletir a conversa ativa/mais recente.
3. **`app/src/App.tsx`**:
   - Chamar `loadConversations()` na inicialização (junto com `loadSkills()`).
   - Na aba **Chat com Tutor**, exibir seletor/barra de histórico de conversas salvas + botão **"Nova conversa"** mantendo o layout limpo e acessível.
4. **Testes**:
   - Testes unitários em `AiUseCases.test.ts` e `SupportingFlowsStore.test.ts` verificando persistência, listagem, reidratação e troca de conversa.

## Critérios de Aceitação
- Conversas salvas em `ai_conversations` reaparecem após recarregar a store/app.
- Usuário pode alternar entre conversas salvas ou iniciar uma nova conversa.
- `cd app; pnpm test` passa 100%.
