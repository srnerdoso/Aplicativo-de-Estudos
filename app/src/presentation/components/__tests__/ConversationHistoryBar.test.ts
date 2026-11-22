import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Conversation } from '../../../domain/ai/AiDomainModels';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import {
  ConversationHistoryBar,
  formatRelativeConversationDate,
  truncateConversationOptionTitle,
} from '../ConversationHistoryBar';

describe('Task 4 — ConversationHistoryBar', () => {
  const fixedNow = new Date('2026-11-22T18:00:00.000Z');

  it('formatRelativeConversationDate returns "hoje", "ontem" and "DD/MM" deterministically', () => {
    expect(formatRelativeConversationDate('2026-11-22T12:30:00.000Z', fixedNow)).toBe('hoje');
    expect(formatRelativeConversationDate('2026-11-21T20:00:00.000Z', fixedNow)).toBe('ontem');
    expect(formatRelativeConversationDate('2026-11-12T10:00:00.000Z', fixedNow)).toBe('12/11');
  });

  it('truncateConversationOptionTitle preserves short titles and truncates long ones cleanly', () => {
    expect(truncateConversationOptionTitle('Controle difuso', 40)).toBe('Controle difuso');
    const longTitle = 'Controle difuso e concentrado de constitucionalidade no STF brasileiro';
    const truncated = truncateConversationOptionTitle(longTitle, 35);
    expect(truncated.length).toBeLessThanOrEqual(35);
    expect(truncated.endsWith('…')).toBe(true);
  });

  it('renders empty option as "Nova conversa" without legacy labels or message counts', () => {
    const html = renderToStaticMarkup(
      React.createElement(ConversationHistoryBar, {
        conversations: [],
        activeConversationId: null,
        isLoadingConversations: false,
        isAiProcessing: false,
        now: fixedNow,
        onSelectConversation: vi.fn(),
        onStartNewConversation: vi.fn(),
        onRenameConversation: vi.fn(),
      }),
    );

    expect(html).toContain('id="tutor-conversation-select"');
    expect(html).toContain('aria-label="Selecionar conversa salva"');
    expect(html).toMatch(/<option value=""[^>]*>Nova conversa<\/option>/);
    expect(html).not.toContain('Assistência Pedagógica');
    expect(html).not.toContain('msg)');
    expect(html).not.toContain('aria-label="Renomear conversa"');
  });

  it('renders options sorted by updatedAt DESC with "{title} · {relativeDate}" and rename button when active', () => {
    const older = Conversation.create(
      'c-old',
      'Atos Administrativos',
      SyncMetadata.createInitial('rev-1', 'h1', '2026-11-12T10:00:00.000Z'),
    );
    const yesterday = Conversation.create(
      'c-yest',
      'Dolo Eventual',
      SyncMetadata.createInitial('rev-2', 'h2', '2026-11-21T15:00:00.000Z'),
    );
    const today = Conversation.create(
      'c-today',
      'Controle Difuso no STF',
      SyncMetadata.createInitial('rev-3', 'h3', '2026-11-22T14:00:00.000Z'),
    );
    today.addMessage({
      id: 'm1',
      role: 'user',
      content: 'Pergunta',
      timestamp: '2026-11-22T14:00:00.000Z',
    });

    const html = renderToStaticMarkup(
      React.createElement(ConversationHistoryBar, {
        conversations: [older, today, yesterday],
        activeConversationId: 'c-today',
        isLoadingConversations: false,
        isAiProcessing: false,
        now: fixedNow,
        onSelectConversation: vi.fn(),
        onStartNewConversation: vi.fn(),
        onRenameConversation: vi.fn(),
      }),
    );

    const idxToday = html.indexOf('Controle Difuso no STF · hoje');
    const idxYesterday = html.indexOf('Dolo Eventual · ontem');
    const idxOlder = html.indexOf('Atos Administrativos · 12/11');

    expect(idxToday).toBeGreaterThan(-1);
    expect(idxYesterday).toBeGreaterThan(idxToday);
    expect(idxOlder).toBeGreaterThan(idxYesterday);
    expect(html).not.toContain('(1 msg)');
    expect(html).toContain('aria-label="Controle Difuso no STF · hoje"');
    expect(html).toContain('aria-label="Renomear conversa"');
  });
});
