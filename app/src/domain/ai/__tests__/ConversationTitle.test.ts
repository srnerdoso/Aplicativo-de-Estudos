import { describe, expect, it } from 'vitest';
import {
  Conversation,
  ConversationRenamedEvent,
  DEFAULT_CONVERSATION_TITLES,
} from '../AiDomainModels';
import {
  deriveProvisionalTitle,
  sanitizeAiGeneratedTitle,
} from '../ConversationTitleGenerator';
import { InvariantViolationException } from '../../shared/DomainException';
import { SyncMetadata } from '../../shared/SyncMetadata';

describe('Task 1 — Conversation.rename, titleSource & ConversationTitleGenerator', () => {
  const initialMeta = SyncMetadata.createInitial(
    'rev-1',
    'hash-1',
    '2026-11-22T10:00:00.000Z',
  );
  const nextMeta = initialMeta.advance(
    'rev-2',
    'hash-2',
    '2026-11-22T10:05:00.000Z',
  );

  describe('Conversation.titleSource & rename()', () => {
    it('classifies default titles as "default" and custom titles as "user"', () => {
      for (const defaultTitle of DEFAULT_CONVERSATION_TITLES) {
        const conv = Conversation.create('c-def', defaultTitle, initialMeta);
        expect(conv.titleSource).toBe('default');
      }

      const custom = Conversation.create('c-usr', 'Direito Penal', initialMeta);
      expect(custom.titleSource).toBe('user');
    });

    it('validates AI-01 (throws on empty or whitespace-only title)', () => {
      const conv = Conversation.create('c1', 'Nova conversa', initialMeta);
      expect(() => conv.rename('', 'user')).toThrow(InvariantViolationException);
      expect(() => conv.rename('   \n\t  ', 'auto')).toThrow(InvariantViolationException);
    });

    it('truncates titles longer than 60 chars preserving word boundary with ellipsis and updates syncMetadata', () => {
      const conv = Conversation.create('c1', 'Nova conversa', initialMeta);
      const longTitle =
        'Controle difuso e concentrado de constitucionalidade no Supremo Tribunal Federal brasileiro';

      const changed = conv.rename(longTitle, 'auto', nextMeta);

      expect(changed).toBe(true);
      expect(conv.titleSource).toBe('auto');
      expect(conv.title.length).toBeLessThanOrEqual(60);
      expect(conv.title.endsWith('…')).toBe(true);
      expect(conv.syncMetadata.updatedAt).toBe('2026-11-22T10:05:00.000Z');

      const events = conv.pullDomainEvents();
      expect(events).toHaveLength(1);
      expect(events[0].eventName).toBe('ConversationRenamed');
      expect(events[0].aggregateId).toBe('c1');
      expect(events[0].payload).toMatchObject({
        previousTitle: 'Nova conversa',
        newTitle: conv.title,
        titleSource: 'auto',
      });
      const directEvent = new ConversationRenamedEvent({
        conversationId: 'c1',
        previousTitle: 'Nova conversa',
        newTitle: conv.title,
        titleSource: 'auto',
      });
      expect(directEvent.eventName).toBe('ConversationRenamed');
    });

    it('protects user-defined titles from automatic overwrite while allowing manual rename', () => {
      const conv = Conversation.create('c1', 'Direito Penal', initialMeta);
      expect(conv.titleSource).toBe('user');

      const autoChanged = conv.rename('Novo Auto', 'auto', nextMeta);
      expect(autoChanged).toBe(false);
      expect(conv.title).toBe('Direito Penal');
      expect(conv.titleSource).toBe('user');
      expect(conv.syncMetadata.updatedAt).toBe('2026-11-22T10:00:00.000Z');
      expect(conv.pullDomainEvents()).toHaveLength(0);

      const userChanged = conv.rename('Meu Título', 'user', nextMeta);
      expect(userChanged).toBe(true);
      expect(conv.title).toBe('Meu Título');
      expect(conv.titleSource).toBe('user');
      expect(conv.syncMetadata.updatedAt).toBe('2026-11-22T10:05:00.000Z');
      expect(conv.pullDomainEvents()).toHaveLength(1);
    });
  });

  describe('deriveProvisionalTitle()', () => {
    it('strips greetings, newlines, markdown and trailing emojis', () => {
      const title1 = deriveProvisionalTitle(
        'Olá!\n\n**Pode explicar** controle difuso? 📚',
      );
      expect(title1.length).toBeGreaterThan(0);
      expect(title1.length).toBeLessThanOrEqual(60);
      expect(title1).not.toContain('**');
      expect(title1).not.toContain('\n');
      expect(title1.toLowerCase()).toContain('controle difuso');

      const title2 = deriveProvisionalTitle(
        'Olá, tudo bem? Me ajude com `artigo 5º` da # Constituição',
      );
      expect(title2).not.toContain('`');
      expect(title2).not.toContain('#');
      expect(title2.toLowerCase()).not.toMatch(/^ol[aá]/);
      expect(title2.toLowerCase()).toContain('artigo 5º');
    });

    it('falls back to "Nova conversa" for empty or emoji-only messages', () => {
      expect(deriveProvisionalTitle('')).toBe('Nova conversa');
      expect(deriveProvisionalTitle('   \n  ')).toBe('Nova conversa');
      expect(deriveProvisionalTitle('📚✨🔥')).toBe('Nova conversa');
    });

    it('truncates cleanly without splitting surrogate pairs / emojis', () => {
      const msg =
        'Explicação detalhada sobre jurisprudência consolidada em direito administrativo 🚀📘🎯';
      const title = deriveProvisionalTitle(msg, { maxLength: 40 });
      expect(title.length).toBeLessThanOrEqual(40);
      expect(title.endsWith('…')).toBe(true);
      // Verify no lone surrogate code units
      for (let i = 0; i < title.length; i++) {
        const code = title.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff) {
          const next = title.charCodeAt(i + 1);
          expect(next).toBeGreaterThanOrEqual(0xdc00);
          expect(next).toBeLessThanOrEqual(0xdfff);
          i++;
        } else {
          expect(code < 0xdc00 || code > 0xdfff).toBe(true);
        }
      }
    });

    it('neutralizes spoiler content when spoilerProtectionActive is true', () => {
      const title = deriveProvisionalTitle(
        'Qual é o gabarito B da questão de controle difuso?',
        { spoilerProtectionActive: true },
      );
      expect(title).toBe('Dúvida sobre questão');
    });
  });

  describe('sanitizeAiGeneratedTitle()', () => {
    it('strips quotes, markdown, newlines and enforces maxLength', () => {
      expect(sanitizeAiGeneratedTitle('  "**Controle Difuso no STF**" \n')).toBe(
        'Controle Difuso no STF',
      );
      const longRaw =
        'Análise aprofundada dos princípios constitucionais da administração pública no Brasil';
      const sanitized = sanitizeAiGeneratedTitle(longRaw, { maxLength: 50 });
      expect(sanitized.length).toBeLessThanOrEqual(50);
      expect(sanitized.endsWith('…')).toBe(true);
    });

    it('neutralizes spoiler patterns when spoilerProtectionActive is true', () => {
      expect(
        sanitizeAiGeneratedTitle('Gabarito C — Controle Difuso', {
          spoilerProtectionActive: true,
        }),
      ).toBe('Dúvida sobre questão');

      expect(
        sanitizeAiGeneratedTitle('Resposta correta sobre atos administrativos', {
          spoilerProtectionActive: true,
          fallbackTitle: 'Atos administrativos',
        }),
      ).toBe('Atos administrativos');

      expect(
        sanitizeAiGeneratedTitle('Alternativa A é verdadeira', {
          spoilerProtectionActive: true,
        }),
      ).toBe('Dúvida sobre questão');
    });
  });
});
