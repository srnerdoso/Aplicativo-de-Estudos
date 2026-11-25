import { describe, it, expect } from 'vitest';
import { Skill, SkillValidatorService } from '../AiDomainModels';
import { SyncMetadata } from '../../shared/SyncMetadata';

describe('Skill Lifecycle (DA-02, DA-04, AI-04, AI-06, AI-07, AI-12)', () => {
  const initialMeta = () =>
    SyncMetadata.createInitial('hlc-1', 'hash-1', '2026-11-25T10:00:00.000Z');

  it('requires 100% approvedPermissions to activate an inactive skill (AI-04)', () => {
    const skill = Skill.create({
      id: 'sk-1',
      slug: 'cebraspe',
      name: 'Cebraspe',
      description: 'Estilo Cebraspe',
      isBuiltin: false,
      enabled: false,
      status: 'inactive',
      syncMetadata: initialMeta(),
      manifest: {
        version: '1.0.0',
        targetAgent: 'question_generator',
        systemPromptTemplate: 'Crie assertivas Certo/Errado.',
        capabilities: ['generate_questions', 'use_rag_context'],
        requestedContexts: ['question', 'rag_chunks'],
        allowedTools: ['search_documents', 'create_draft_question'],
      },
    });

    expect(skill.versionNumber).toBe(1);
    expect(skill.status).toBe('inactive');
    expect(() => skill.activate()).toThrow(/AI-04/);

    skill.approvePermissions({
      capabilities: ['generate_questions', 'use_rag_context'],
      requestedContexts: ['question', 'rag_chunks'],
      requiredTools: ['search_documents', 'create_draft_question'],
    });
    skill.activate();

    expect(skill.status).toBe('active');
    expect(skill.enabled).toBe(true);
  });

  it('rejects executable code in skill instructions (AI-06, DA-02)', () => {
    expect(() =>
      SkillValidatorService.validate({
        version: '1.0.0',
        targetAgent: 'tutor',
        systemPromptTemplate: '<script>alert(1)</script>',
        allowedTools: ['search_documents'],
      }),
    ).toThrow(/AI-06/);
  });

  it('preserves previousVersionSnapshot, increments versionNumber, revokes activation on new permissions, and restores previous version (AI-07, DA-04)', () => {
    const skill = Skill.create({
      id: 'sk-2',
      slug: 'tutor-custom',
      name: 'Tutor Custom',
      description: 'v1',
      isBuiltin: false,
      syncMetadata: initialMeta(),
      manifest: {
        version: '1.0.0',
        targetAgent: 'tutor',
        systemPromptTemplate: 'Explique com clareza.',
        allowedTools: ['search_documents'],
      },
    });

    expect(skill.status).toBe('active');
    expect(skill.versionNumber).toBe(1);

    skill.replaceOrEdit({
      name: 'Tutor Custom v2',
      manifest: {
        version: '1.1.0',
        targetAgent: 'tutor',
        systemPromptTemplate: 'Explique com clareza e consulte PDFs.',
        allowedTools: ['search_documents', 'read_pdf'],
      },
      nextRevision: 'hlc-2',
      contentHash: 'hash-2',
      nowIso: '2026-11-25T11:00:00.000Z',
    });

    expect(skill.versionNumber).toBe(2);
    expect(skill.status).toBe('inactive');
    expect(skill.enabled).toBe(false);
    expect(skill.previousVersionSnapshot?.versionNumber).toBe(1);
    expect(skill.previousVersionSnapshot?.manifest.allowedTools).toEqual(['search_documents']);

    skill.restorePreviousVersion('hlc-3', 'hash-3', '2026-11-25T12:00:00.000Z');
    expect(skill.versionNumber).toBe(3);
    expect(skill.name).toBe('Tutor Custom');
    expect(skill.manifest.allowedTools).toEqual(['search_documents']);
  });
});
