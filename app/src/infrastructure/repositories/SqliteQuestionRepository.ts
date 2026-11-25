import { DifficultyLevelVo } from '../../domain/shared/DifficultyLevel';
import { LifecycleState } from '../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';
import {
  IQuestionRepository,
  QuestionThematicFilter,
} from '../../domain/question/IQuestionRepository';
import {
  Question,
  QuestionOriginKind,
  QuestionStatus,
} from '../../domain/question/Question';
import {
  AssertionReasonRelation,
  AssertionReasoningContent,
  MultipleChoiceContent,
  OpenEndedContent,
  QuestionContent,
  QuestionOption,
  SingleChoiceContent,
  TrueFalseContent,
  TrueFalseItem,
} from '../../domain/question/QuestionContent';
import {
  QuestionSnapshot,
  QuestionType,
  StatementFormat,
} from '../../domain/question/QuestionSnapshot';
import { ThematicClassification } from '../../domain/question/ThematicClassification';
import { ISqliteConnection } from './ISqliteConnection';

interface QuestionRow {
  id: string;
  version: number;
  question_type: string;
  prompt?: string;
  statement_format?: StatementFormat;
  difficulty: string;
  difficulty_source?: string | null;
  publication_status: 'draft' | 'published';
  origin_kind: string;
  content_json: string;
  explanation?: string;
  tags_json?: string;
  bibliography_reference?: string | null;
  bibliography_page?: string | null;
  exact_fingerprint: string;
  lifecycle_status: 'active' | 'trashed';
  deleted_at: string | null;
  trash_batch_id: string | null;
  sync_revision: string;
  sync_base_revision: string | null;
  sync_content_hash: string;
  created_at: string;
  updated_at: string;
}

interface StoredContentJson {
  statement: string;
  statementFormat: StatementFormat;
  explanation?: string;
  tags?: string[];
  subtype?: string;
  status?: QuestionStatus;
  classifications?: Array<{
    disciplineId: string;
    subjectId: string | null;
    subtopicId: string | null;
    isPrimary: boolean;
  }>;
  options?: QuestionOption[];
  shuffleLocked?: boolean;
  correctOptionId?: string;
  correctOptionIds?: string[];
  items?: TrueFalseItem[];
  assertion?: string;
  reason?: string;
  relationType?: AssertionReasonRelation;
  referenceAnswer?: string;
  gradingRubric?: {
    expectedKeywords: string[];
    maxScore: number;
  };
}

export class SqliteQuestionRepository implements IQuestionRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  public async save(question: Question, txId?: string | null): Promise<void> {
    const content = question.content;
    const contentData = content.toSnapshotData();

    const storedJson: StoredContentJson = {
      statement: question.statement,
      statementFormat: question.statementFormat,
      explanation: question.explanation,
      tags: [...question.tags],
      status: question.status,
      subtype: content.questionType === 'assertion_reasoning' ? 'assertion_reasoning' : undefined,
      classifications: question.classifications.map((c) => ({
        disciplineId: c.disciplineId,
        subjectId: c.subjectId,
        subtopicId: c.subtopicId,
        isPrimary: c.isPrimary,
      })),
      ...contentData,
    };

    const dbQuestionType: QuestionType = content.questionType;

    const sqlQuestion = `
      INSERT INTO questions (
        id, version, question_type, prompt, statement_format, difficulty, publication_status,
        origin_kind, content_json, explanation, tags_json, exact_fingerprint, lifecycle_status,
        deleted_at, trash_batch_id, sync_revision, sync_base_revision,
        sync_content_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        version = excluded.version,
        question_type = excluded.question_type,
        prompt = excluded.prompt,
        statement_format = excluded.statement_format,
        difficulty = excluded.difficulty,
        publication_status = excluded.publication_status,
        origin_kind = excluded.origin_kind,
        content_json = excluded.content_json,
        explanation = excluded.explanation,
        tags_json = excluded.tags_json,
        exact_fingerprint = excluded.exact_fingerprint,
        lifecycle_status = excluded.lifecycle_status,
        deleted_at = excluded.deleted_at,
        trash_batch_id = excluded.trash_batch_id,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        sync_content_hash = excluded.sync_content_hash,
        updated_at = excluded.updated_at;
    `;

    const lifecycleStatus = question.lifecycle.isActive() ? 'active' : 'trashed';
    const paramsQuestion = [
      question.id,
      question.version,
      dbQuestionType,
      question.statement,
      question.statementFormat,
      question.difficultyLevel.toLowerCase(),
      question.publicationStatus,
      question.originKind,
      JSON.stringify(storedJson),
      question.explanation,
      JSON.stringify([...question.tags]),
      content.computeExactFingerprint(),
      lifecycleStatus,
      question.lifecycle.deletedAt,
      question.lifecycle.trashBatchId,
      question.syncMetadata.syncRevision,
      question.syncMetadata.syncBaseRevision,
      question.syncMetadata.syncContentHash,
      question.createdAt,
      question.syncMetadata.updatedAt,
    ];

    await this.connection.execute(sqlQuestion, paramsQuestion, txId);

    // Save classifications
    await this.connection.execute(
      'DELETE FROM question_classifications WHERE question_id = ?',
      [question.id],
      txId
    );

    for (const c of question.classifications) {
      if (c.subtopicId) {
        await this.connection.execute(
          `INSERT OR IGNORE INTO question_classifications (
            question_id, node_kind, node_id, created_at, sync_revision, sync_base_revision, sync_content_hash, updated_at
          ) VALUES (?, 'subtopic', ?, ?, ?, ?, ?, ?)`,
          [
            question.id,
            c.subtopicId,
            question.createdAt,
            question.syncMetadata.syncRevision,
            question.syncMetadata.syncBaseRevision,
            question.syncMetadata.syncContentHash,
            question.syncMetadata.updatedAt,
          ],
          txId
        );
      }
      if (c.subjectId) {
        await this.connection.execute(
          `INSERT OR IGNORE INTO question_classifications (
            question_id, node_kind, node_id, created_at, sync_revision, sync_base_revision, sync_content_hash, updated_at
          ) VALUES (?, 'subject', ?, ?, ?, ?, ?, ?)`,
          [
            question.id,
            c.subjectId,
            question.createdAt,
            question.syncMetadata.syncRevision,
            question.syncMetadata.syncBaseRevision,
            question.syncMetadata.syncContentHash,
            question.syncMetadata.updatedAt,
          ],
          txId
        );
      }
      await this.connection.execute(
        `INSERT OR IGNORE INTO question_classifications (
          question_id, node_kind, node_id, created_at, sync_revision, sync_base_revision, sync_content_hash, updated_at
        ) VALUES (?, 'discipline', ?, ?, ?, ?, ?, ?)`,
        [
          question.id,
          c.disciplineId,
          question.createdAt,
          question.syncMetadata.syncRevision,
          question.syncMetadata.syncBaseRevision,
          question.syncMetadata.syncContentHash,
          question.syncMetadata.updatedAt,
        ],
        txId
      );
    }
  }

  public async findById(id: string, txId?: string | null): Promise<Question | null> {
    const rows = await this.connection.query<QuestionRow>(
      'SELECT * FROM questions WHERE id = ? LIMIT 1',
      [id],
      txId
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async findByFilter(filter?: QuestionThematicFilter): Promise<Question[]> {
    let sql = 'SELECT DISTINCT q.* FROM questions q';
    const conditions: string[] = [];
    const params: unknown[] = [];

    // Classification filtering via correlated EXISTS subqueries (guarantees AND across dimensions, OR within dimensions)
    if (filter?.disciplineIds && filter.disciplineIds.length > 0) {
      const placeholders = filter.disciplineIds.map(() => '?').join(',');
      conditions.push(
        `EXISTS (SELECT 1 FROM question_classifications qc WHERE qc.question_id = q.id AND qc.node_kind = 'discipline' AND qc.node_id IN (${placeholders}))`
      );
      params.push(...filter.disciplineIds);
    }

    if (filter?.subjectIds && filter.subjectIds.length > 0) {
      const placeholders = filter.subjectIds.map(() => '?').join(',');
      conditions.push(
        `EXISTS (SELECT 1 FROM question_classifications qc WHERE qc.question_id = q.id AND qc.node_kind = 'subject' AND qc.node_id IN (${placeholders}))`
      );
      params.push(...filter.subjectIds);
    }

    if (filter?.subtopicIds && filter.subtopicIds.length > 0) {
      const placeholders = filter.subtopicIds.map(() => '?').join(',');
      conditions.push(
        `EXISTS (SELECT 1 FROM question_classifications qc WHERE qc.question_id = q.id AND qc.node_kind = 'subtopic' AND qc.node_id IN (${placeholders}))`
      );
      params.push(...filter.subtopicIds);
    }

    if (filter?.nodeRefs && filter.nodeRefs.length > 0) {
      const refClauses = filter.nodeRefs.map(() => '(qc.node_kind = ? AND qc.node_id = ?)');
      conditions.push(
        `EXISTS (SELECT 1 FROM question_classifications qc WHERE qc.question_id = q.id AND (${refClauses.join(' OR ')}))`
      );
      for (const ref of filter.nodeRefs) {
        params.push(ref.kind, ref.id);
      }
    }

    if (!filter?.includeTrashed) {
      conditions.push('q.lifecycle_status = "active"');
    }

    if (filter?.onlyEligibleForSimulation) {
      conditions.push('q.lifecycle_status = "active" AND q.publication_status = "published"');
    }

    if (filter?.publicationStatuses && filter.publicationStatuses.length > 0) {
      const placeholders = filter.publicationStatuses.map(() => '?').join(',');
      conditions.push(`q.publication_status IN (${placeholders})`);
      params.push(...filter.publicationStatuses);
    }

    if (filter?.difficulties && filter.difficulties.length > 0) {
      const placeholders = filter.difficulties.map(() => '?').join(',');
      conditions.push(`LOWER(q.difficulty) IN (${placeholders})`);
      params.push(...filter.difficulties.map((d) => d.toLowerCase()));
    }

    if (filter?.questionTypes && filter.questionTypes.length > 0) {
      const includesAssertionReasoning = filter.questionTypes.includes('assertion_reasoning');
      const includesSingleChoice = filter.questionTypes.includes('single_choice');
      const standardTypes = filter.questionTypes.filter(
        (t) => t !== 'assertion_reasoning' && t !== 'single_choice'
      );

      const typeConditions: string[] = [];

      if (includesAssertionReasoning && includesSingleChoice) {
        typeConditions.push("q.question_type IN ('single_choice', 'assertion_reasoning')");
      } else if (includesAssertionReasoning) {
        typeConditions.push(
          "(q.question_type = 'assertion_reasoning' OR (q.question_type = 'single_choice' AND q.content_json LIKE '%\"subtype\":\"assertion_reasoning\"%'))"
        );
      } else if (includesSingleChoice) {
        typeConditions.push(
          "(q.question_type = 'single_choice' AND (q.content_json NOT LIKE '%\"subtype\":\"assertion_reasoning\"%' OR q.content_json IS NULL))"
        );
      }

      if (standardTypes.length > 0) {
        const placeholders = standardTypes.map(() => '?').join(',');
        typeConditions.push(`q.question_type IN (${placeholders})`);
        params.push(...standardTypes);
      }

      if (typeConditions.length === 1) {
        conditions.push(typeConditions[0]);
      } else if (typeConditions.length > 1) {
        conditions.push(`(${typeConditions.join(' OR ')})`);
      }
    }

    if (conditions.length > 0) {
      sql += ` WHERE ${conditions.join(' AND ')}`;
    }

    sql += ' ORDER BY q.rowid ASC';

    if (filter?.limit !== undefined && filter.limit > 0) {
      sql += ` LIMIT ${filter.limit}`;
      if (filter?.offset !== undefined && filter.offset > 0) {
        sql += ` OFFSET ${filter.offset}`;
      }
    }

    const rows = await this.connection.query<QuestionRow>(sql, params);
    return rows.map((r) => this.mapRowToEntity(r));
  }

  public async countByFilter(filter?: QuestionThematicFilter): Promise<number> {
    const list = await this.findByFilter({
      ...filter,
      limit: undefined,
      offset: undefined,
    });
    return list.length;
  }

  public async delete(id: string, txId?: string | null): Promise<void> {
    await this.connection.execute('DELETE FROM questions WHERE id = ?', [id], txId);
  }

  public async findSnapshotByIdAndVersion(
    id: string,
    version?: number
  ): Promise<QuestionSnapshot | null> {
    const question = await this.findById(id);
    if (!question) return null;
    if (version !== undefined && question.version !== version) {
      return null;
    }
    return question.toSnapshot();
  }

  public async saveSnapshot(_snapshot: QuestionSnapshot, _txId?: string | null): Promise<void> {
    // Snapshots are stored with attempts in BC-02; here we accept saveSnapshot for interface compliance
  }

  private mapRowToEntity(row: QuestionRow): Question {
    const json: StoredContentJson = JSON.parse(row.content_json);

    let content: QuestionContent;
    if (row.question_type === 'assertion_reasoning' || json.subtype === 'assertion_reasoning') {
      content = new AssertionReasoningContent(
        json.assertion ?? '',
        json.reason ?? '',
        json.relationType ?? 'BOTH_TRUE_REASON_EXPLAINS'
      );
    } else if (row.question_type === 'single_choice') {
      content = new SingleChoiceContent(
        json.options ?? [],
        json.correctOptionId ?? '',
        Boolean(json.shuffleLocked)
      );
    } else if (row.question_type === 'multiple_choice') {
      content = new MultipleChoiceContent(
        json.options ?? [],
        json.correctOptionIds ?? [],
        Boolean(json.shuffleLocked)
      );
    } else if (row.question_type === 'true_false') {
      content = new TrueFalseContent(json.items ?? []);
    } else if (row.question_type === 'open_ended') {
      content = new OpenEndedContent(json.referenceAnswer ?? '', {
        expectedKeywords: json.gradingRubric?.expectedKeywords ?? [],
        maxScore: json.gradingRubric?.maxScore ?? 10,
      });
    } else {
      content = new SingleChoiceContent(json.options ?? [], json.correctOptionId ?? '');
    }

    const difficultyVo = DifficultyLevelVo.from(row.difficulty);

    const lifecycle =
      row.lifecycle_status === 'trashed'
        ? LifecycleState.trashed(
            row.deleted_at ?? new Date().toISOString(),
            row.trash_batch_id ?? 'unknown-batch'
          )
        : LifecycleState.active();

    const syncMetadata = new SyncMetadata({
      syncRevision: row.sync_revision,
      syncBaseRevision: row.sync_base_revision ?? '0',
      syncContentHash: row.sync_content_hash,
      updatedAt: row.updated_at,
    });

    const classifications = (json.classifications ?? []).map(
      (c) =>
        new ThematicClassification({
          disciplineId: c.disciplineId,
          subjectId: c.subjectId,
          subtopicId: c.subtopicId,
          isPrimary: c.isPrimary,
        })
    );

    const status: QuestionStatus =
      json.status ?? (row.publication_status === 'published' ? 'ACTIVE' : 'DRAFT');

    const parsedTags: string[] = row.tags_json ? (JSON.parse(row.tags_json) as string[]) : (json.tags ?? []);

    return Question.reconstitute({
      id: row.id,
      version: row.version,
      statement: row.prompt && row.prompt.length > 0 ? row.prompt : json.statement,
      statementFormat: row.statement_format ?? json.statementFormat ?? 'PLAIN_TEXT',
      content,
      difficulty: difficultyVo,
      classifications,
      status,
      originKind: (row.origin_kind as QuestionOriginKind) ?? 'manual',
      explanation: row.explanation !== undefined && row.explanation !== '' ? row.explanation : (json.explanation ?? ''),
      tags: parsedTags,
      lifecycle,
      syncMetadata,
      createdAt: row.created_at,
    });
  }
}
