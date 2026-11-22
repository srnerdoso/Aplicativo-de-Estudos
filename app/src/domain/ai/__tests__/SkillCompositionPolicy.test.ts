import { describe, expect, it } from 'vitest';
import { InvariantViolationException } from '../../shared/DomainException';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { Skill, SkillCompositionPolicy } from '../AiDomainModels';

function makeSkill(input: {
  id: string;
  slug: string;
  name: string;
  prompt: string;
  allowedTools: string[];
  enabled?: boolean;
}): Skill {
  return Skill.create({
    id: input.id,
    slug: input.slug,
    name: input.name,
    description: `${input.name} description`,
    manifest: {
      version: '1.0.0',
      targetAgent: 'tutor',
      systemPromptTemplate: input.prompt,
      allowedTools: input.allowedTools,
    },
    isBuiltin: true,
    syncMetadata: SyncMetadata.createInitial('2026-11-22T12:00:00.000Z#0001#dev', 'hash'),
    enabled: input.enabled ?? true,
  });
}

describe('SkillCompositionPolicy', () => {
  const simSkill = makeSkill({
    id: 'skill-sim',
    slug: 'gerador-simulados',
    name: 'Gerador de Simulados',
    prompt: 'Monte simulados equilibrados.',
    allowedTools: ['search_questions', 'get_performance', 'create_draft_simulation'],
    enabled: true,
  });

  const qSkill = makeSkill({
    id: 'skill-q',
    slug: 'gerador-questoes',
    name: 'Gerador de Questões',
    prompt: 'Crie questões inéditas com justificativa.',
    allowedTools: ['search_documents', 'search_questions', 'create_draft_question'],
    enabled: true,
  });

  it('composes two active skills with deduplicated tool union and headers', () => {
    const result = SkillCompositionPolicy.compose({
      baseSystemInstruction: 'Base Tutor Instruction',
      skills: [simSkill, qSkill],
      spoilerProtectionActive: false,
      spoilerRestrictedTools: new Set(['search_questions', 'get_question']),
    });

    expect(result.activeSkills).toEqual([
      { id: 'skill-sim', slug: 'gerador-simulados', name: 'Gerador de Simulados' },
      { id: 'skill-q', slug: 'gerador-questoes', name: 'Gerador de Questões' },
    ]);
    expect(result.effectiveAllowedTools).toEqual([
      'search_questions',
      'get_performance',
      'create_draft_simulation',
      'search_documents',
      'create_draft_question',
    ]);
    expect(result.composedSystemInstruction).toContain('Base Tutor Instruction');
    expect(result.composedSystemInstruction).toContain('Gerador de Simulados');
    expect(result.composedSystemInstruction).toContain('gerador-simulados');
    expect(result.composedSystemInstruction).toContain('Monte simulados equilibrados.');
    expect(result.composedSystemInstruction).toContain('Gerador de Questões');
    expect(result.composedSystemInstruction).toContain('gerador-questoes');
    expect(result.composedSystemInstruction).toContain('Crie questões inéditas com justificativa.');
  });

  it('ignores skills with enabled: false', () => {
    const disabledQSkill = makeSkill({
      id: 'skill-q',
      slug: 'gerador-questoes',
      name: 'Gerador de Questões',
      prompt: 'Crie questões inéditas.',
      allowedTools: ['search_documents', 'create_draft_question'],
      enabled: false,
    });

    const result = SkillCompositionPolicy.compose({
      baseSystemInstruction: 'Base Tutor Instruction',
      skills: [simSkill, disabledQSkill],
      spoilerProtectionActive: false,
      spoilerRestrictedTools: new Set(['search_questions', 'get_question']),
    });

    expect(result.activeSkills).toEqual([
      { id: 'skill-sim', slug: 'gerador-simulados', name: 'Gerador de Simulados' },
    ]);
    expect(result.effectiveAllowedTools).toEqual([
      'search_questions',
      'get_performance',
      'create_draft_simulation',
    ]);
    expect(result.composedSystemInstruction).not.toContain('Crie questões inéditas.');
    expect(result.composedSystemInstruction).not.toContain('gerador-questoes');
  });

  it('throws AI-07 when requestedSkillIds contains a disabled or nonexistent skill', () => {
    const disabledQSkill = makeSkill({
      id: 'skill-q',
      slug: 'gerador-questoes',
      name: 'Gerador de Questões',
      prompt: 'Crie questões inéditas.',
      allowedTools: ['create_draft_question'],
      enabled: false,
    });

    expect(() =>
      SkillCompositionPolicy.compose({
        baseSystemInstruction: 'Base',
        skills: [simSkill, disabledQSkill],
        requestedSkillIds: ['skill-q'],
        spoilerProtectionActive: false,
        spoilerRestrictedTools: new Set(),
      }),
    ).toThrowError(InvariantViolationException);

    try {
      SkillCompositionPolicy.compose({
        baseSystemInstruction: 'Base',
        skills: [simSkill],
        requestedSkillIds: ['nonexistent-skill'],
        spoilerProtectionActive: false,
        spoilerRestrictedTools: new Set(),
      });
      expect.fail('Expected AI-07 exception');
    } catch (err) {
      expect(err).toBeInstanceOf(InvariantViolationException);
      expect((err as InvariantViolationException).code).toBe('INVARIANT_AI-07_VIOLATION');
    }
  });

  it('returns empty effectiveAllowedTools when all registered skills are disabled', () => {
    const disabledSim = makeSkill({
      id: 'skill-sim',
      slug: 'gerador-simulados',
      name: 'Gerador de Simulados',
      prompt: 'Prompt sim',
      allowedTools: ['create_draft_simulation'],
      enabled: false,
    });

    const result = SkillCompositionPolicy.compose({
      baseSystemInstruction: 'Base Tutor',
      skills: [disabledSim],
      spoilerProtectionActive: false,
      spoilerRestrictedTools: new Set(),
    });

    expect(result.activeSkills).toEqual([]);
    expect(result.effectiveAllowedTools).toEqual([]);
    expect(result.composedSystemInstruction).toContain('Base Tutor');
  });

  it('enforces AntiSpoilerPolicy precedence and strips spoilerRestrictedTools when active (AI-03)', () => {
    const antiSpoiler = 'PROIBIDO revelar o gabarito ou alternativa correta.';
    const result = SkillCompositionPolicy.compose({
      baseSystemInstruction: 'Base Tutor',
      skills: [simSkill, qSkill],
      spoilerProtectionActive: true,
      spoilerRestrictedTools: new Set(['search_questions', 'get_question']),
      antiSpoilerInstruction: antiSpoiler,
    });

    expect(result.effectiveAllowedTools).not.toContain('search_questions');
    expect(result.effectiveAllowedTools).not.toContain('get_question');
    expect(result.effectiveAllowedTools).toEqual([
      'get_performance',
      'create_draft_simulation',
      'search_documents',
      'create_draft_question',
    ]);

    const antiSpoilerIdx = result.composedSystemInstruction.indexOf(antiSpoiler);
    const skillIdx = result.composedSystemInstruction.indexOf('Monte simulados equilibrados.');
    expect(antiSpoilerIdx).toBeGreaterThanOrEqual(0);
    expect(skillIdx).toBeGreaterThan(antiSpoilerIdx);
  });

  it('assertSimulationPayloadAllowed rejects newQuestions when create_draft_question is not allowed (AI-06)', () => {
    const allowedWithoutQuestionGen = new Set([
      'search_questions',
      'get_performance',
      'create_draft_simulation',
    ]);

    expect(() =>
      SkillCompositionPolicy.assertSimulationPayloadAllowed(
        {
          title: 'Simulado Misto',
          newQuestions: [{ statement: 'Q1' }],
        },
        allowedWithoutQuestionGen,
      ),
    ).toThrowError(InvariantViolationException);

    try {
      SkillCompositionPolicy.assertSimulationPayloadAllowed(
        { title: 'Simulado Misto', newQuestions: [{ statement: 'Q1' }] },
        allowedWithoutQuestionGen,
      );
      expect.fail('Expected AI-06 exception');
    } catch (err) {
      expect(err).toBeInstanceOf(InvariantViolationException);
      expect((err as InvariantViolationException).code).toBe('INVARIANT_AI-06_VIOLATION');
    }

    // Allowed when create_draft_question is present
    expect(() =>
      SkillCompositionPolicy.assertSimulationPayloadAllowed(
        { title: 'Simulado Misto', newQuestions: [{ statement: 'Q1' }] },
        new Set([...allowedWithoutQuestionGen, 'create_draft_question']),
      ),
    ).not.toThrow();

    // Allowed when newQuestions is absent or empty
    expect(() =>
      SkillCompositionPolicy.assertSimulationPayloadAllowed(
        { title: 'Simulado Banco', questionIds: ['q-1'] },
        allowedWithoutQuestionGen,
      ),
    ).not.toThrow();
  });
});
