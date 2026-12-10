import { describe, expect, it } from 'vitest';
import {
  AiRequestCancelledError,
  Conversation,
  isAiRequestCancelledError,
} from '../AiDomainModels';
import { InvariantViolationException } from '../../shared/DomainException';
import { LifecycleState } from '../../shared/LifecycleState';
import { SyncMetadata } from '../../shared/SyncMetadata';

describe('Conversation.editUserMessageAndTruncate (Issue #70)', () => {
  it('edits user message, truncates subsequent turns, removes only pending staged ops from removed turns, and preserves approved/rejected and earlier pending ops', () => {
    const initialMeta = SyncMetadata.createInitial('1-0-dev', 'hash-1', '2026-12-10T10:00:00.000Z');
    const conv = Conversation.reconstitute({
      id: 'conv-1',
      title: 'Direito Constitucional',
      titleSource: 'auto',
      syncMetadata: initialMeta,
      lifecycle: LifecycleState.active(),
      messages: [
        { id: 'u1', role: 'user', content: 'Pergunta 1', timestamp: '2026-12-10T10:00:00.000Z' },
        { id: 'a1', role: 'assistant', content: 'Resposta 1', timestamp: '2026-12-10T10:00:05.000Z' },
        { id: 'u2', role: 'user', content: 'Pergunta 2', timestamp: '2026-12-10T10:01:00.000Z' },
        { id: 'a2', role: 'assistant', content: 'Resposta 2', timestamp: '2026-12-10T10:01:05.000Z' },
        { id: 'u3', role: 'user', content: 'Pergunta 3', timestamp: '2026-12-10T10:02:00.000Z' },
        { id: 'a3', role: 'assistant', content: 'Resposta 3', timestamp: '2026-12-10T10:02:05.000Z' },
      ],
      stagedOperations: [
        { operationId: 'op-early-pending', kind: 'create_draft_question', summary: 'Early', payloadJson: '{}', status: 'pending_review', createdAt: '2026-12-10T10:00:04.000Z', resolvedAt: null, messageId: 'a1' },
        { operationId: 'op-removed-pending', kind: 'create_draft_question', summary: 'Removed', payloadJson: '{}', status: 'pending_review', createdAt: '2026-12-10T10:01:04.000Z', resolvedAt: null, messageId: 'a2' },
        { operationId: 'op-legacy-removed', kind: 'create_draft_question', summary: 'Legacy', payloadJson: '{}', status: 'pending_review', createdAt: '2026-12-10T10:02:03.000Z', resolvedAt: null },
        { operationId: 'op-removed-approved', kind: 'create_draft_question', summary: 'Approved', payloadJson: '{}', status: 'approved', createdAt: '2026-12-10T10:01:04.000Z', resolvedAt: '2026-12-10T10:01:30.000Z', messageId: 'a2' },
        { operationId: 'op-removed-rejected', kind: 'create_draft_simulation', summary: 'Rejected', payloadJson: '{}', status: 'rejected', createdAt: '2026-12-10T10:02:04.000Z', resolvedAt: '2026-12-10T10:02:30.000Z', messageId: 'a3' },
      ],
    });

    const nextMeta = initialMeta.advance('2-0-dev', 'hash-edit-2', '2026-12-10T10:05:00.000Z');
    const res = conv.editUserMessageAndTruncate('u2', '  Pergunta 2 revisada  ', nextMeta);

    expect(res.editedMessage).toEqual({
      id: 'u2',
      role: 'user',
      content: 'Pergunta 2 revisada',
      timestamp: '2026-12-10T10:05:00.000Z',
    });
    expect(res.removedMessagesCount).toBe(3);
    expect(res.removedPendingStagedCount).toBe(2);
    expect(res.editedFirstUserMessage).toBe(false);
    expect(conv.messages.map((m) => m.id)).toEqual(['u1', 'a1', 'u2']);
    expect(conv.stagedOperations.map((op) => op.operationId)).toEqual([
      'op-early-pending',
      'op-removed-approved',
      'op-removed-rejected',
    ]);
    expect(conv.syncMetadata.syncRevision).toBe('2-0-dev');
  });

  it('flags editedFirstUserMessage=true and rejects empty content, missing id, assistant role, and trashed conversation', () => {
    const meta = SyncMetadata.createInitial('1-0-dev', 'h1', '2026-12-10T10:00:00.000Z');
    const conv = Conversation.create('conv-2', 'Nova conversa', meta);
    conv.addMessage({ id: 'u1', role: 'user', content: 'Oi', timestamp: '2026-12-10T10:00:00.000Z' });
    conv.addMessage({ id: 'a1', role: 'assistant', content: 'Olá', timestamp: '2026-12-10T10:00:01.000Z' });

    const nextMeta = meta.advance('2-0-dev', 'h2', '2026-12-10T10:01:00.000Z');
    expect(() => conv.editUserMessageAndTruncate('u1', '   ', nextMeta)).toThrow(InvariantViolationException);
    expect(() => conv.editUserMessageAndTruncate('missing', 'novo', nextMeta)).toThrow(InvariantViolationException);
    expect(() => conv.editUserMessageAndTruncate('a1', 'novo', nextMeta)).toThrow(InvariantViolationException);

    const res = conv.editUserMessageAndTruncate('u1', 'Nova primeira pergunta', nextMeta);
    expect(res.editedFirstUserMessage).toBe(true);

    const trashed = Conversation.reconstitute({
      id: 'conv-t',
      title: 'Lixeira',
      messages: [{ id: 'u1', role: 'user', content: 'Oi', timestamp: '2026-12-10T10:00:00.000Z' }],
      stagedOperations: [],
      syncMetadata: meta,
      lifecycle: LifecycleState.trashed('2026-12-10T10:02:00.000Z', 'batch-1'),
    });
    expect(() => trashed.editUserMessageAndTruncate('u1', 'Edit', nextMeta)).toThrow(InvariantViolationException);
  });

  it('identifies AiRequestCancelledError, DOM AbortError, and serialized Rust Cancelled errors', () => {
    expect(isAiRequestCancelledError(new AiRequestCancelledError())).toBe(true);
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    expect(isAiRequestCancelledError(abortErr)).toBe(true);
    expect(isAiRequestCancelledError({ code: 'Cancelled', message: 'Geração cancelada.' })).toBe(true);
    expect(isAiRequestCancelledError(new Error('{"code":"Cancelled","message":"Cancelado"}'))).toBe(true);
    expect(isAiRequestCancelledError({ code: 'RateLimited', message: '429' })).toBe(false);
  });
});
