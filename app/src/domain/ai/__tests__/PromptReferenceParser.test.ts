import { describe, expect, it } from 'vitest';
import { PromptReferenceParser } from '../PromptReferenceParser';

describe('PromptReferenceParser (Issue #42)', () => {
  const skills = [
    { id: 'skill-1', slug: 'gerador-questoes' },
    { id: 'skill-2', slug: 'explicador-rag' },
    { id: 'skill-3', slug: 'tutor-socratico' },
  ];

  const materials = [
    { id: 'mat-const', title: 'Direito Constitucional Esquematizado.pdf' },
    { id: 'mat-adm', title: 'Resumo-Atos.md' },
  ];

  it('extracts 1..N /skills and 1..N @materials without duplicates and resolves IDs', () => {
    const parsed = PromptReferenceParser.parse(
      '/gerador-questoes /explicador-rag /gerador-questoes crie 3 questões usando @"Direito Constitucional Esquematizado.pdf" e @Resumo-Atos.md @Resumo-Atos.md',
      { skills, materials },
    );

    expect(parsed.skillSlugs).toEqual(['gerador-questoes', 'explicador-rag']);
    expect(parsed.resolvedSkillIds).toEqual(['skill-1', 'skill-2']);
    expect(parsed.materialTokens).toEqual([
      'Direito Constitucional Esquematizado.pdf',
      'Resumo-Atos.md',
    ]);
    expect(parsed.resolvedMaterialIds).toEqual(['mat-const', 'mat-adm']);
    expect(parsed.cleanedQuery).toBe('crie 3 questões usando e');
  });

  it('ignores URL slashes and returns empty arrays when no mentions exist', () => {
    const parsed = PromptReferenceParser.parse(
      'Explique https://example.com/path/to/doc sobre controle difuso',
      { skills, materials },
    );

    expect(parsed.skillSlugs).toEqual([]);
    expect(parsed.materialTokens).toEqual([]);
    expect(parsed.resolvedSkillIds).toEqual([]);
    expect(parsed.resolvedMaterialIds).toEqual([]);
    expect(parsed.cleanedQuery).toBe(
      'Explique https://example.com/path/to/doc sobre controle difuso',
    );
  });
});
