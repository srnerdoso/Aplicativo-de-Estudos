import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Skill, ToolExecutionGuard } from '../../../domain/ai/AiDomainModels';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { TutorSkillsPanel } from '../TutorSkillsPanel';

function makeSkill(overrides: {
  id: string;
  slug: string;
  name: string;
  description: string;
  targetAgent?: 'tutor' | 'performance_analyst' | 'question_generator';
  allowedTools?: string[];
  isBuiltin?: boolean;
  enabled?: boolean;
}) {
  return Skill.create({
    id: overrides.id,
    slug: overrides.slug,
    name: overrides.name,
    description: overrides.description,
    manifest: {
      version: '1.0.0',
      targetAgent: overrides.targetAgent ?? 'tutor',
      systemPromptTemplate: 'Instrução de teste da skill.',
      allowedTools: overrides.allowedTools ?? ['search_documents', 'get_question'],
    },
    isBuiltin: overrides.isBuiltin ?? true,
    enabled: overrides.enabled ?? true,
    syncMetadata: new SyncMetadata({
      syncRevision: '1',
      syncBaseRevision: '0',
      syncContentHash: 'hash',
      updatedAt: '2026-11-21T12:00:00.000Z',
    }),
  });
}

describe('TutorSkillsPanel component (#17)', () => {
  it('renders skill cards with name, slug, description, target agent, tools, builtin/custom badge, and toggle button', () => {
    const builtinSkill = makeSkill({
      id: 's1',
      slug: 'tutor-socratico',
      name: 'Tutor Socrático',
      description: 'Guia o aluno com perguntas.',
      targetAgent: 'tutor',
      allowedTools: ['search_documents', 'get_question'],
      isBuiltin: true,
      enabled: true,
    });
    const customSkill = makeSkill({
      id: 's2',
      slug: 'analista-custom',
      name: 'Analista Custom',
      description: 'Skill customizada de desempenho.',
      targetAgent: 'performance_analyst',
      allowedTools: ['get_performance'],
      isBuiltin: false,
      enabled: false,
    });

    const html = renderToStaticMarkup(
      React.createElement(TutorSkillsPanel, {
        skills: [builtinSkill, customSkill],
        isLoading: false,
        error: null,
        onToggleEnabled: vi.fn(async () => {}),
        onRegisterSkill: vi.fn(async () => {}),
      }),
    );

    expect(html).toContain('Tutor Socrático');
    expect(html).toContain('tutor-socratico');
    expect(html).toContain('Guia o aluno com perguntas.');
    expect(html).toContain('search_documents');
    expect(html).toContain('get_question');
    expect(html).toContain('Builtin');
    expect(html).toContain('Ativa');

    expect(html).toContain('Analista Custom');
    expect(html).toContain('analista-custom');
    expect(html).toContain('Custom');
    expect(html).toContain('Inativa');
    expect(html).toContain('get_performance');
  });

  it('renders empty state when skills list is empty and not loading', () => {
    const html = renderToStaticMarkup(
      React.createElement(TutorSkillsPanel, {
        skills: [],
        isLoading: false,
        error: null,
        onToggleEnabled: vi.fn(async () => {}),
        onRegisterSkill: vi.fn(async () => {}),
      }),
    );

    expect(html).toContain('Nenhuma skill registrada');
  });

  it('renders loading state when isLoading is true and role="alert" when error is non-null', () => {
    const html = renderToStaticMarkup(
      React.createElement(TutorSkillsPanel, {
        skills: [],
        isLoading: true,
        error: 'Slug duplicado detectado.',
        onToggleEnabled: vi.fn(async () => {}),
        onRegisterSkill: vi.fn(async () => {}),
      }),
    );

    expect(html).toContain('Carregando skills');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Slug duplicado detectado.');
  });

  it('renders closed tool catalog checkboxes in the Nova Skill form', () => {
    const html = renderToStaticMarkup(
      React.createElement(TutorSkillsPanel, {
        skills: [],
        isLoading: false,
        error: null,
        onToggleEnabled: vi.fn(async () => {}),
        onRegisterSkill: vi.fn(async () => {}),
      }),
    );

    expect(html).toContain('Nova Skill');
    for (const tool of ToolExecutionGuard.ALLOWED_TOOLS) {
      expect(html).toContain(tool);
    }
  });
});
