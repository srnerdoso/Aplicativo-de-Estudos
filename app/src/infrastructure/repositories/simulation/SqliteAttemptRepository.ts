import {
  AttemptFilter,
  IAttemptRepository,
} from '../../../domain/simulation/IAttemptRepository';
import { Attempt, AttemptStatus } from '../../../domain/simulation/Attempt';
import { AnswerRevision } from '../../../domain/simulation/AnswerRevision';
import {
  QuestionResponse,
  SubmittedAnswer,
} from '../../../domain/simulation/QuestionResponse';
import {
  QuestionSnapshot,
  QuestionSnapshotProps,
} from '../../../domain/question/QuestionSnapshot';
import { LifecycleState } from '../../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { ISqliteConnection } from '../ISqliteConnection';

interface AttemptRow {
  id: string;
  simulation_id: string;
  status: AttemptStatus;
  current_question_index?: number;
  started_at: string;
  paused_at?: string | null;
  finished_at: string | null;
  elapsed_seconds: number;
  score_percentage: number | null;
  correct_count: number;
  total_questions: number;
  result_json?: string | null;
  lifecycle_status: 'active' | 'trashed';
  deleted_at: string | null;
  trash_batch_id: string | null;
  sync_revision: string;
  sync_base_revision: string | null;
  sync_content_hash: string;
  created_at: string;
  updated_at: string;
}

interface AttemptResponseRow {
  attempt_id: string;
  question_id: string;
  position_index: number;
  question_snapshot_json: string;
  submitted_answer_json: string | null;
  evaluation_json?: string | null;
  is_correct: number | null;
  score_awarded: number;
  time_spent_seconds: number;
  flagged_for_review: number;
  answered_at: string | null;
}

interface AnswerRevisionRow {
  id: string;
  attempt_id: string;
  question_id: string;
  previous_answer_json?: string | null;
  new_answer_json?: string | null;
  previous_is_correct: number;
  new_is_correct: number;
  previous_score: number;
  new_score: number;
  reason: string;
  amended_at: string;
}

export class SqliteAttemptRepository implements IAttemptRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  private async loadResponses(attemptId: string, txId?: string | null): Promise<QuestionResponse[]> {
    const sql = `
      SELECT * FROM attempt_responses
      WHERE attempt_id = ?
      ORDER BY position_index ASC;
    `;
    const rows = await this.connection.query<AttemptResponseRow>(sql, [attemptId], txId);
    if (!rows || rows.length === 0) return [];

    return rows.map((r) => {
      const snapProps = JSON.parse(r.question_snapshot_json) as QuestionSnapshotProps;
      const snapshot = new QuestionSnapshot(snapProps);
      const submittedAnswer = r.submitted_answer_json
        ? (JSON.parse(r.submitted_answer_json) as SubmittedAnswer)
        : null;

      let isCorrect: boolean | null = null;
      if (r.is_correct !== null && r.is_correct !== undefined) {
        isCorrect = r.is_correct === 1;
      }

      return new QuestionResponse({
        questionId: r.question_id,
        positionIndex: r.position_index,
        snapshot,
        submittedAnswer,
        isCorrect,
        scoreAwarded: r.score_awarded,
        timeSpentSeconds: r.time_spent_seconds,
        flaggedForReview: r.flagged_for_review === 1,
        answeredAt: r.answered_at,
      });
    });
  }

  private async loadRevisions(attemptId: string, txId?: string | null): Promise<AnswerRevision[]> {
    const sql = `
      SELECT * FROM answer_revisions
      WHERE attempt_id = ?
      ORDER BY amended_at ASC;
    `;
    const rows = await this.connection.query<AnswerRevisionRow>(sql, [attemptId], txId);
    if (!rows || rows.length === 0) return [];

    return rows.map(
      (r) =>
        new AnswerRevision({
          id: r.id,
          attemptId: r.attempt_id,
          questionId: r.question_id,
          previousIsCorrect: r.previous_is_correct === 1,
          newIsCorrect: r.new_is_correct === 1,
          previousScore: r.previous_score,
          newScore: r.new_score,
          reason: r.reason,
          amendedAt: r.amended_at,
        })
    );
  }

  private async mapRowToEntity(row: AttemptRow, txId?: string | null): Promise<Attempt> {
    const responses = await this.loadResponses(row.id, txId);
    const revisions = await this.loadRevisions(row.id, txId);

    const lifecycle =
      row.lifecycle_status === 'trashed' && row.deleted_at && row.trash_batch_id
        ? LifecycleState.trashed(row.deleted_at, row.trash_batch_id)
        : LifecycleState.active();

    const syncMetadata = new SyncMetadata({
      syncRevision: row.sync_revision,
      syncBaseRevision: row.sync_base_revision,
      syncContentHash: row.sync_content_hash,
      updatedAt: row.updated_at,
    });

    return Attempt.reconstitute({
      id: row.id,
      simulationId: row.simulation_id,
      status: row.status,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      elapsedSeconds: row.elapsed_seconds,
      scorePercentage: row.score_percentage,
      correctCount: row.correct_count,
      totalQuestions: row.total_questions,
      responses,
      revisions,
      lifecycle,
      syncMetadata,
    });
  }

  public async save(attempt: Attempt, txId?: string | null): Promise<void> {
    const resultJson =
      attempt.status === 'finished'
        ? JSON.stringify({
            scorePercentage: attempt.scorePercentage,
            correctCount: attempt.correctCount,
            totalQuestions: attempt.totalQuestions,
            elapsedSeconds: attempt.elapsedSeconds,
          })
        : null;

    const attemptSql = `
      INSERT INTO attempts (
        id, simulation_id, status, current_question_index, started_at, paused_at, finished_at,
        elapsed_seconds, score_percentage, correct_count, total_questions, result_json,
        lifecycle_status, deleted_at, trash_batch_id,
        sync_revision, sync_base_revision, sync_content_hash,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        simulation_id = excluded.simulation_id,
        status = excluded.status,
        current_question_index = excluded.current_question_index,
        started_at = excluded.started_at,
        paused_at = excluded.paused_at,
        finished_at = excluded.finished_at,
        elapsed_seconds = excluded.elapsed_seconds,
        score_percentage = excluded.score_percentage,
        correct_count = excluded.correct_count,
        total_questions = excluded.total_questions,
        result_json = excluded.result_json,
        lifecycle_status = excluded.lifecycle_status,
        deleted_at = excluded.deleted_at,
        trash_batch_id = excluded.trash_batch_id,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        sync_content_hash = excluded.sync_content_hash,
        updated_at = excluded.updated_at;
    `;

    const attemptParams = [
      attempt.id,
      attempt.simulationId,
      attempt.status,
      0,
      attempt.startedAt,
      attempt.status === 'paused' ? attempt.syncMetadata.updatedAt : null,
      attempt.finishedAt,
      attempt.elapsedSeconds,
      attempt.scorePercentage,
      attempt.correctCount,
      attempt.totalQuestions,
      resultJson,
      attempt.lifecycle.isActive() ? 'active' : 'trashed',
      attempt.lifecycle.deletedAt,
      attempt.lifecycle.trashBatchId,
      attempt.syncMetadata.syncRevision,
      attempt.syncMetadata.syncBaseRevision,
      attempt.syncMetadata.syncContentHash,
      attempt.startedAt,
      attempt.syncMetadata.updatedAt,
    ];

    await this.connection.execute(attemptSql, attemptParams, txId);

    // Save responses
    const responseSql = `
      INSERT INTO attempt_responses (
        attempt_id, question_id, position_index, question_snapshot_json,
        submitted_answer_json, evaluation_json, is_correct, score_awarded, time_spent_seconds,
        flagged_for_review, answered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(attempt_id, question_id) DO UPDATE SET
        position_index = excluded.position_index,
        question_snapshot_json = excluded.question_snapshot_json,
        submitted_answer_json = excluded.submitted_answer_json,
        evaluation_json = excluded.evaluation_json,
        is_correct = excluded.is_correct,
        score_awarded = excluded.score_awarded,
        time_spent_seconds = excluded.time_spent_seconds,
        flagged_for_review = excluded.flagged_for_review,
        answered_at = excluded.answered_at;
    `;

    for (const r of attempt.responses) {
      const snapProps: QuestionSnapshotProps = {
        questionId: r.snapshot.questionId,
        version: r.snapshot.version,
        questionType: r.snapshot.questionType,
        statement: r.snapshot.statement,
        statementFormat: r.snapshot.statementFormat,
        difficulty: r.snapshot.difficulty,
        explanation: r.snapshot.explanation,
        options: r.snapshot.options,
        optionOrder: r.snapshot.optionOrder,
        shuffleLocked: r.snapshot.shuffleLocked,
        correctOptionId: r.snapshot.correctOptionId,
        correctOptionIds: r.snapshot.correctOptionIds,
        trueFalseValue: r.snapshot.trueFalseValue,
        assertionReasoning: r.snapshot.assertionReasoning,
        openEndedRubric: r.snapshot.openEndedRubric,
        contentData: r.snapshot.contentData,
        classifications: r.snapshot.classifications,
        capturedAt: r.snapshot.capturedAt,
      };

      let isCorrectInt: number | null = null;
      if (r.isCorrect !== null) {
        isCorrectInt = r.isCorrect ? 1 : 0;
      }

      const evaluationJson =
        r.isCorrect !== null
          ? JSON.stringify({
              isCorrect: r.isCorrect,
              scoreAwarded: r.scoreAwarded,
              evaluatedAt: r.answeredAt,
            })
          : null;

      await this.connection.execute(
        responseSql,
        [
          attempt.id,
          r.questionId,
          r.positionIndex,
          JSON.stringify(snapProps),
          r.submittedAnswer ? JSON.stringify(r.submittedAnswer) : null,
          evaluationJson,
          isCorrectInt,
          r.scoreAwarded,
          r.timeSpentSeconds,
          r.flaggedForReview ? 1 : 0,
          r.answeredAt,
        ],
        txId
      );
    }

    // Save revisions
    const revisionSql = `
      INSERT INTO answer_revisions (
        id, attempt_id, question_id, previous_answer_json, new_answer_json,
        previous_is_correct, new_is_correct, previous_score, new_score, reason, amended_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        previous_answer_json = excluded.previous_answer_json,
        new_answer_json = excluded.new_answer_json,
        previous_is_correct = excluded.previous_is_correct,
        new_is_correct = excluded.new_is_correct,
        previous_score = excluded.previous_score,
        new_score = excluded.new_score,
        reason = excluded.reason,
        amended_at = excluded.amended_at;
    `;

    for (const rev of attempt.revisions) {
      await this.connection.execute(
        revisionSql,
        [
          rev.id,
          attempt.id,
          rev.questionId,
          null,
          null,
          rev.previousIsCorrect ? 1 : 0,
          rev.newIsCorrect ? 1 : 0,
          rev.previousScore,
          rev.newScore,
          rev.reason,
          rev.amendedAt,
        ],
        txId
      );
    }
  }

  public async findById(id: string, txId?: string | null): Promise<Attempt | null> {
    const sql = `SELECT * FROM attempts WHERE id = ? LIMIT 1;`;
    const rows = await this.connection.query<AttemptRow>(sql, [id], txId);
    if (!rows || rows.length === 0) {
      return null;
    }
    return this.mapRowToEntity(rows[0], txId);
  }

  public async findActiveInProgressAttempt(txId?: string | null): Promise<Attempt | null> {
    const sql = `
      SELECT * FROM attempts
      WHERE status = 'in_progress' AND lifecycle_status = 'active'
      LIMIT 1;
    `;
    const rows = await this.connection.query<AttemptRow>(sql, [], txId);
    if (!rows || rows.length === 0) {
      return null;
    }
    return this.mapRowToEntity(rows[0], txId);
  }

  public async findActiveAttempt(txId?: string | null): Promise<Attempt | null> {
    const sql = `
      SELECT * FROM attempts
      WHERE status IN ('in_progress', 'paused') AND lifecycle_status = 'active'
      ORDER BY CASE WHEN status = 'in_progress' THEN 0 ELSE 1 END
      LIMIT 1;
    `;
    const rows = await this.connection.query<AttemptRow>(sql, [], txId);
    if (!rows || rows.length === 0) {
      return null;
    }
    return this.mapRowToEntity(rows[0], txId);
  }

  public async findByFilter(
    filter?: AttemptFilter,
    txId?: string | null
  ): Promise<Attempt[]> {
    let sql = `SELECT * FROM attempts WHERE 1=1`;
    const params: unknown[] = [];

    if (!filter?.includeTrashed) {
      sql += ` AND lifecycle_status = 'active'`;
    }

    if (filter?.simulationId) {
      sql += ` AND simulation_id = ?`;
      params.push(filter.simulationId);
    }

    if (filter?.status) {
      sql += ` AND status = ?`;
      params.push(filter.status);
    }

    if (filter?.trashBatchId) {
      sql += ` AND trash_batch_id = ?`;
      params.push(filter.trashBatchId);
    }

    if (filter?.sinceDate) {
      sql += ` AND (finished_at >= ? OR started_at >= ?)`;
      params.push(filter.sinceDate, filter.sinceDate);
    }

    sql += ` ORDER BY started_at DESC`;

    if (filter?.limit !== undefined) {
      sql += ` LIMIT ?`;
      params.push(filter.limit);
      if (filter?.offset !== undefined) {
        sql += ` OFFSET ?`;
        params.push(filter.offset);
      }
    }

    const rows = await this.connection.query<AttemptRow>(sql, params, txId);
    if (!rows || rows.length === 0) return [];

    const attempts: Attempt[] = [];
    for (const r of rows) {
      attempts.push(await this.mapRowToEntity(r, txId));
    }
    return attempts;
  }

  public async findBySimulationId(
    simulationId: string,
    includeTrashed = false,
    txId?: string | null
  ): Promise<Attempt[]> {
    return this.findByFilter({ simulationId, includeTrashed }, txId);
  }

  public async listFinishedAttempts(
    options?: { sinceDate?: string; includeTrashed?: boolean },
    txId?: string | null
  ): Promise<Attempt[]> {
    return this.findByFilter(
      {
        status: 'finished',
        sinceDate: options?.sinceDate,
        includeTrashed: options?.includeTrashed ?? false,
      },
      txId
    );
  }

  public async delete(id: string, txId?: string | null): Promise<void> {
    await this.connection.execute(`DELETE FROM attempts WHERE id = ?;`, [id], txId);
  }
}
