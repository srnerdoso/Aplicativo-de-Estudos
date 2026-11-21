import { describe, expect, it, vi } from 'vitest';
import { Skill } from '../AiDomainModels';
import { SyncMetadata } from '../../shared/SyncMetadata';
import { SqliteSkillRepository } from '../../../infrastructure/repositories/ai/SqliteAiRepositories';
import { ISqliteConnection } from '../../../infrastructure/sqlite/ISqliteConnection';

describe('Skill enabled state & SqliteSkillRepository persistence (#17)', () => {
  const baseInput = () => ({
    id: 'skill-1',
    slug: 'tutor-socratico',
    name: 'Tutor Socrático',
    description: 'Guia o aluno com perguntas direcionadas.',
    manifest: {
      version: '1.0.0',
      targetAgent: 'tutor' as const,
      systemPromptTemplate: 'Use o método socrático sem revelar o gabarito.',
      allowedTools: ['search_documents', 'get_question'],
    },
    isBuiltin: true,
    syncMetadata: new SyncMetadata({
      syncRevision: '1',
      syncBaseRevision: '0',
      syncContentHash: 'hash',
      updatedAt: '2026-11-21T12:00:00.000Z',
    }),
  });

  it('defaults enabled to true on Skill.create and preserves explicit enabled: false', () => {
    const defaultSkill = Skill.create(baseInput());
    expect(defaultSkill.enabled).toBe(true);

    const disabledSkill = Skill.create({
      ...baseInput(),
      id: 'skill-2',
      enabled: false,
    });
    expect(disabledSkill.enabled).toBe(false);
  });

  it('toggles enabled via setEnabled and preserves it on clone()', () => {
    const skill = Skill.create(baseInput());
    expect(skill.enabled).toBe(true);

    skill.setEnabled(false);
    expect(skill.enabled).toBe(false);
    expect(skill.clone().enabled).toBe(false);

    skill.setEnabled(true);
    expect(skill.enabled).toBe(true);
    expect(skill.clone().enabled).toBe(true);
  });

  it('persists enabled as 0/1 in SqliteSkillRepository.save and reconstitutes Boolean(row.enabled)', async () => {
    const executedParams: unknown[][] = [];
    const mockConnection: ISqliteConnection = {
      execute: vi.fn(async (_sql: string, params?: unknown[]) => {
        if (params) executedParams.push(params);
        return { changes: 1, lastInsertRowid: 1 };
      }),
      query: vi.fn(async () => [
        {
          id: 'skill-1',
          slug: 'tutor-socratico',
          name: 'Tutor Socrático',
          description: 'Guia o aluno.',
          manifest_json: JSON.stringify(baseInput().manifest),
          enabled: 0,
          is_builtin: 1,
          lifecycle_status: 'active',
          deleted_at: null,
          trash_batch_id: null,
          sync_revision: '1',
          sync_base_revision: '0',
          sync_content_hash: 'hash',
          created_at: '2026-11-21T12:00:00.000Z',
          updated_at: '2026-11-21T12:00:00.000Z',
        },
      ]),
      beginTransaction: vi.fn(async () => 'tx-1'),
      commitTransaction: vi.fn(async () => {}),
      rollbackTransaction: vi.fn(async () => {}),
    };

    const repo = new SqliteSkillRepository(mockConnection);
    const disabledSkill = Skill.create({ ...baseInput(), enabled: false });
    await repo.save(disabledSkill);

    // Parameter index 5 is `enabled` in INSERT INTO skills (...) VALUES (...)
    expect(executedParams[0]?.[5]).toBe(0);

    const loaded = await repo.findById('skill-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.enabled).toBe(false);

    disabledSkill.setEnabled(true);
    await repo.save(disabledSkill);
    expect(executedParams[1]?.[5]).toBe(1);
  });
});
