import { KnowledgeNodeKind, KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import {
  IDerivedWeakPointRepository,
  WeakPointFilter,
} from '../../../domain/analytics/IDerivedWeakPointRepository';
import {
  FactorBreakdown,
  WeakPointRecord,
  WeakPointRecoveryStatus,
  WeakPointSeverityLevel,
} from '../../../domain/analytics/WeakPointModels';
import { ISqliteConnection } from '../ISqliteConnection';

interface DerivedWeakPointRow {
  id: string;
  node_kind: KnowledgeNodeKind;
  node_id: string;
  severity_score: number;
  severity_level: WeakPointSeverityLevel;
  recovery_status: WeakPointRecoveryStatus;
  consecutive_correct: number;
  weighted_recovery_points: number;
  factors_breakdown_json: string;
  sample_size: number;
  last_evaluated_at: string;
}

interface StoredFactorsPayload extends FactorBreakdown {
  nodeRefProps?: {
    disciplineId: string;
    subjectId: string | null;
    subtopicId: string | null;
  };
  errorRate?: number;
}

export class SqliteDerivedWeakPointRepository implements IDerivedWeakPointRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  private mapRowToEntity(row: DerivedWeakPointRow): WeakPointRecord {
    const parsed = JSON.parse(row.factors_breakdown_json) as StoredFactorsPayload;

    let nodeRef: KnowledgeNodeRef;
    if (parsed.nodeRefProps) {
      nodeRef = new KnowledgeNodeRef(parsed.nodeRefProps);
    } else {
      if (row.node_kind === 'discipline') {
        nodeRef = KnowledgeNodeRef.forDiscipline(row.node_id);
      } else if (row.node_kind === 'subject') {
        nodeRef = KnowledgeNodeRef.forSubject('disc-unknown', row.node_id);
      } else {
        nodeRef = KnowledgeNodeRef.forSubtopic('disc-unknown', 'subj-unknown', row.node_id);
      }
    }

    const factorsBreakdown: FactorBreakdown = {
      accuracyFactor: parsed.accuracyFactor,
      errorVolumeFactor: parsed.errorVolumeFactor,
      recencyFactor: parsed.recencyFactor,
      difficultyPenaltyFactor: parsed.difficultyPenaltyFactor,
      timePressureFactor: parsed.timePressureFactor,
    };

    return {
      id: row.id,
      nodeRef,
      nodeRefId: row.node_id,
      severityScore: row.severity_score,
      severityLevel: row.severity_level,
      recoveryStatus: row.recovery_status,
      consecutiveCorrect: row.consecutive_correct,
      weightedRecoveryPoints: row.weighted_recovery_points,
      accumulatedPoints: row.weighted_recovery_points,
      factorsBreakdown,
      sampleSize: row.sample_size,
      errorRate: parsed.errorRate ?? parsed.accuracyFactor,
      lastEvaluatedAt: row.last_evaluated_at,
    };
  }

  public async save(record: WeakPointRecord, txId?: string | null): Promise<void> {
    const payload: StoredFactorsPayload = {
      ...record.factorsBreakdown,
      nodeRefProps: {
        disciplineId: record.nodeRef.disciplineId,
        subjectId: record.nodeRef.subjectId,
        subtopicId: record.nodeRef.subtopicId,
      },
      errorRate: record.errorRate,
    };

    const sql = `
      INSERT INTO derived_weak_points (
        id, node_kind, node_id, severity_score, severity_level,
        recovery_status, consecutive_correct, weighted_recovery_points,
        factors_breakdown_json, sample_size, last_evaluated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        node_kind = excluded.node_kind,
        node_id = excluded.node_id,
        severity_score = excluded.severity_score,
        severity_level = excluded.severity_level,
        recovery_status = excluded.recovery_status,
        consecutive_correct = excluded.consecutive_correct,
        weighted_recovery_points = excluded.weighted_recovery_points,
        factors_breakdown_json = excluded.factors_breakdown_json,
        sample_size = excluded.sample_size,
        last_evaluated_at = excluded.last_evaluated_at;
    `;

    const params = [
      record.id,
      record.nodeRef.kind,
      record.nodeRef.id,
      record.severityScore,
      record.severityLevel,
      record.recoveryStatus,
      record.consecutiveCorrect,
      record.weightedRecoveryPoints,
      JSON.stringify(payload),
      record.sampleSize,
      record.lastEvaluatedAt,
    ];

    await this.connection.execute(sql, params, txId);
  }

  public async replaceAll(
    records: ReadonlyArray<WeakPointRecord>,
    txId?: string | null
  ): Promise<void> {
    await this.connection.execute(`DELETE FROM derived_weak_points;`, [], txId);

    const insertSql = `
      INSERT INTO derived_weak_points (
        id, node_kind, node_id, severity_score, severity_level,
        recovery_status, consecutive_correct, weighted_recovery_points,
        factors_breakdown_json, sample_size, last_evaluated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        node_kind = excluded.node_kind,
        node_id = excluded.node_id,
        severity_score = excluded.severity_score,
        severity_level = excluded.severity_level,
        recovery_status = excluded.recovery_status,
        consecutive_correct = excluded.consecutive_correct,
        weighted_recovery_points = excluded.weighted_recovery_points,
        factors_breakdown_json = excluded.factors_breakdown_json,
        sample_size = excluded.sample_size,
        last_evaluated_at = excluded.last_evaluated_at;
    `;

    for (const r of records) {
      const payload: StoredFactorsPayload = {
        ...r.factorsBreakdown,
        nodeRefProps: {
          disciplineId: r.nodeRef.disciplineId,
          subjectId: r.nodeRef.subjectId,
          subtopicId: r.nodeRef.subtopicId,
        },
        errorRate: r.errorRate,
      };

      await this.connection.execute(
        insertSql,
        [
          r.id,
          r.nodeRef.kind,
          r.nodeRef.id,
          r.severityScore,
          r.severityLevel,
          r.recoveryStatus,
          r.consecutiveCorrect,
          r.weightedRecoveryPoints,
          JSON.stringify(payload),
          r.sampleSize,
          r.lastEvaluatedAt,
        ],
        txId
      );
    }
  }

  public async findByNode(
    nodeKind: KnowledgeNodeKind,
    nodeId: string,
    txId?: string | null
  ): Promise<WeakPointRecord | null> {
    const sql = `SELECT * FROM derived_weak_points WHERE node_kind = ? AND node_id = ? LIMIT 1;`;
    const rows = await this.connection.query<DerivedWeakPointRow>(sql, [nodeKind, nodeId], txId);
    if (!rows || rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async findByNodeRefId(
    nodeRefId: string,
    txId?: string | null
  ): Promise<WeakPointRecord | null> {
    const sql = `SELECT * FROM derived_weak_points WHERE node_id = ? LIMIT 1;`;
    const rows = await this.connection.query<DerivedWeakPointRow>(sql, [nodeRefId], txId);
    if (!rows || rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async listAll(
    filter?: WeakPointFilter,
    txId?: string | null
  ): Promise<WeakPointRecord[]> {
    let sql = `SELECT * FROM derived_weak_points WHERE 1=1`;
    const params: unknown[] = [];

    if (filter?.nodeKind) {
      sql += ` AND node_kind = ?`;
      params.push(filter.nodeKind);
    }

    if (filter?.status) {
      sql += ` AND recovery_status = ?`;
      params.push(filter.status);
    }

    if (filter?.severityLevel) {
      sql += ` AND severity_level = ?`;
      params.push(filter.severityLevel);
    }

    sql += ` ORDER BY severity_score DESC`;

    const rows = await this.connection.query<DerivedWeakPointRow>(sql, params, txId);
    if (!rows || rows.length === 0) return [];
    return rows.map((r) => this.mapRowToEntity(r));
  }

  public async clearAll(txId?: string | null): Promise<void> {
    await this.connection.execute(`DELETE FROM derived_weak_points;`, [], txId);
  }
}
