import { InvariantViolationException } from '../shared/DomainException';

export type DuplicateMatchStatus = 'new' | 'exact_duplicate' | 'near_duplicate';

export interface DuplicateCheckResult {
  readonly status: DuplicateMatchStatus;
  readonly matchedQuestionId: string | null;
  readonly similarity: number;
}

export class QuestionDuplicateDetector {
  public static readonly NEAR_DUPLICATE_THRESHOLD = 0.85;

  private static normalize(text: string): string {
    return text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private static extractTrigrams(normalized: string): Set<string> {
    const padded = `  ${normalized}  `;
    const trigrams = new Set<string>();
    for (let i = 0; i <= padded.length - 3; i++) {
      trigrams.add(padded.slice(i, i + 3));
    }
    return trigrams;
  }

  public static computeJaccardSimilarity(a: string, b: string): number {
    const normA = QuestionDuplicateDetector.normalize(a);
    const normB = QuestionDuplicateDetector.normalize(b);
    if (!normA && !normB) return 1.0;
    if (normA === normB) return 1.0;

    const setA = QuestionDuplicateDetector.extractTrigrams(normA);
    const setB = QuestionDuplicateDetector.extractTrigrams(normB);
    let intersection = 0;
    for (const gram of setA) {
      if (setB.has(gram)) intersection += 1;
    }
    const union = setA.size + setB.size - intersection;
    return union === 0 ? 0 : Number((intersection / union).toFixed(4));
  }

  public static inspectCandidate(
    candidateStatement: string,
    existingQuestions: ReadonlyArray<{ id: string; statement: string }>,
  ): DuplicateCheckResult {
    const normCandidate = QuestionDuplicateDetector.normalize(candidateStatement);
    if (!normCandidate) {
      throw new InvariantViolationException('L-06', 'Candidate statement cannot be empty');
    }

    let bestMatchId: string | null = null;
    let bestScore = 0;

    for (const existing of existingQuestions) {
      const normExisting = QuestionDuplicateDetector.normalize(existing.statement);
      if (normCandidate === normExisting) {
        return {
          status: 'exact_duplicate',
          matchedQuestionId: existing.id,
          similarity: 1.0,
        };
      }
      const score = QuestionDuplicateDetector.computeJaccardSimilarity(
        normCandidate,
        normExisting,
      );
      if (score > bestScore) {
        bestScore = score;
        bestMatchId = existing.id;
      }
    }

    if (bestScore >= QuestionDuplicateDetector.NEAR_DUPLICATE_THRESHOLD) {
      return {
        status: 'near_duplicate',
        matchedQuestionId: bestMatchId,
        similarity: bestScore,
      };
    }

    return {
      status: 'new',
      matchedQuestionId: null,
      similarity: bestScore,
    };
  }
}

export class TrashRetentionPolicy {
  public static isExpired(
    deletedAtIso: string,
    nowIso: string,
    retentionDays = 30,
  ): boolean {
    if (retentionDays < 1) {
      throw new InvariantViolationException('L-04', 'retentionDays must be >= 1');
    }
    const deletedMs = Date.parse(deletedAtIso);
    const nowMs = Date.parse(nowIso);
    const elapsedDays = (nowMs - deletedMs) / (1000 * 60 * 60 * 24);
    return elapsedDays >= retentionDays;
  }
}

export type BackupKind = 'auto' | 'manual' | 'pre_restore';

export interface BackupSnapshot {
  readonly id: string;
  readonly kind: BackupKind;
  readonly archivePath: string;
  readonly sha256Checksum: string;
  readonly schemaVersion: number;
  readonly createdAt: string;
}

export class BackupRestorePolicy {
  public static assertSafeToRestore(input: {
    targetBackup: BackupSnapshot;
    computedSha256: string;
    currentAppSchemaVersion: number;
    preRestoreSnapshotCreated: BackupSnapshot | null;
  }): void {
    if (input.targetBackup.sha256Checksum !== input.computedSha256) {
      throw new InvariantViolationException(
        'L-09',
        'Backup SHA-256 checksum mismatch: archive is corrupted',
      );
    }
    if (input.targetBackup.schemaVersion > input.currentAppSchemaVersion) {
      throw new InvariantViolationException(
        'L-11',
        `Backup schema version (${input.targetBackup.schemaVersion}) is newer than app schema (${input.currentAppSchemaVersion})`,
      );
    }
    if (
      !input.preRestoreSnapshotCreated ||
      input.preRestoreSnapshotCreated.kind !== 'pre_restore'
    ) {
      throw new InvariantViolationException(
        'L-10',
        'Mandatory pre_restore safety snapshot must be created before restoring any backup',
      );
    }
  }
}

export interface ImportedQuestionOption {
  readonly id: string;
  readonly text: string;
  readonly explanation?: string;
  readonly pinned?: boolean;
}

export interface ImportedQuestionRecord {
  readonly statement: string;
  readonly kind: string;
  readonly difficulty: string;
  readonly explanation?: string;
  readonly options?: ReadonlyArray<ImportedQuestionOption>;
  readonly shuffleLocked?: boolean;
  readonly correctOptionId?: string;
  readonly correctOptionIds?: ReadonlyArray<string>;
}

export function parseQuestionImportRecord(raw: Record<string, unknown>): ImportedQuestionRecord {
  const statement = typeof raw.statement === 'string' ? raw.statement.trim() : '';
  const kind = typeof raw.kind === 'string' ? raw.kind.trim() : 'single_choice';
  const difficulty = typeof raw.difficulty === 'string' ? raw.difficulty.trim() : 'medium';
  const explanation = typeof raw.explanation === 'string' ? raw.explanation.trim() : undefined;
  const shuffleLocked = raw.shuffleLocked === true ? true : undefined;

  let options: ImportedQuestionOption[] | undefined;
  if (Array.isArray(raw.options)) {
    options = raw.options
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id.trim() : '',
        text: typeof item.text === 'string' ? item.text.trim() : '',
        ...(typeof item.explanation === 'string' ? { explanation: item.explanation.trim() } : {}),
        ...(item.pinned === true ? { pinned: true } : {}),
      }));
  }

  const correctOptionId =
    typeof raw.correctOptionId === 'string' ? raw.correctOptionId.trim() : undefined;
  const correctOptionIds = Array.isArray(raw.correctOptionIds)
    ? raw.correctOptionIds.filter((v): v is string => typeof v === 'string').map((v) => v.trim())
    : undefined;

  return {
    statement,
    kind,
    difficulty,
    ...(explanation ? { explanation } : {}),
    ...(options ? { options } : {}),
    ...(shuffleLocked ? { shuffleLocked } : {}),
    ...(correctOptionId ? { correctOptionId } : {}),
    ...(correctOptionIds ? { correctOptionIds } : {}),
  };
}

export type ImportFormat = 'json' | 'csv';
export type ImportConflictAction = 'skip' | 'replace_existing' | 'keep_both';

export interface ImportPreviewItem {
  readonly index: number;
  readonly record: ImportedQuestionRecord;
  readonly duplicateCheck: DuplicateCheckResult;
}

export interface ExportSelection {
  readonly includeDisciplines?: boolean;
  readonly includeSubjects?: boolean;
  readonly includeSubtopics?: boolean;
  readonly includeQuestions?: boolean;
  readonly includeSimulations?: boolean;
  readonly includeAttempts?: boolean;
  readonly includeStudyMaterials?: boolean;
  readonly includeSkills?: boolean;
  readonly includeConversations?: boolean;
}

export interface BackupConfig {
  readonly autoBackupEnabled: boolean;
  readonly intervalMinutes: number;
  readonly retentionDays: number;
}

export function createBackupConfig(partial?: Partial<BackupConfig>): BackupConfig {
  const intervalMinutes = partial?.intervalMinutes ?? 30;
  const retentionDays = partial?.retentionDays ?? 2;
  const autoBackupEnabled = partial?.autoBackupEnabled ?? true;

  if (intervalMinutes < 5) {
    throw new InvariantViolationException('L-07', 'Backup intervalMinutes must be >= 5');
  }
  if (retentionDays < 1) {
    throw new InvariantViolationException('L-07', 'Backup retentionDays must be >= 1');
  }

  return { autoBackupEnabled, intervalMinutes, retentionDays };
}

export function assertImportConflictsResolved(
  items: ReadonlyArray<ImportPreviewItem>,
  resolutions: Record<number, ImportConflictAction>,
): void {
  for (const item of items) {
    if (item.duplicateCheck.status !== 'new' && !resolutions[item.index]) {
      throw new InvariantViolationException(
        'L-05',
        `Conflict at candidate index ${item.index} requires an explicit ImportConflictAction (skip, replace_existing, or keep_both).`,
      );
    }
  }
}

export function parseJsonQuestionImport(rawJson: string): ImportedQuestionRecord[] {
  const parsed: unknown = JSON.parse(rawJson);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)
      ? (parsed as { questions: unknown[] }).questions
      : [];

  return list
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => parseQuestionImportRecord(entry))
    .filter((rec) => rec.statement.length > 0);
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseCsvQuestionImport(rawCsv: string): ImportedQuestionRecord[] {
  const lines = rawCsv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return [];
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const records: ImportedQuestionRecord[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] ?? '';
    });

    const statement = (row.statement || row.enunciado || '').trim();
    if (!statement) continue;

    const kind = (row.kind || row.tipo || 'single_choice').trim();
    const difficulty = (row.difficulty || row.dificuldade || 'medium').trim();
    const explanation = (row.explanation || row.explicacao || '').trim() || undefined;

    const options: ImportedQuestionOption[] = [];
    const optionKeys = ['a', 'b', 'c', 'd', 'e'];
    for (const key of optionKeys) {
      const text = (row[`option_${key}`] || row[`alt_${key}`] || '').trim();
      if (text) {
        options.push({ id: key, text });
      }
    }

    const correctRaw = (row.correct_option_id || row.gabarito || '').trim().toLowerCase();
    const correctOptionIds = correctRaw.includes(';')
      ? correctRaw.split(';').map((s) => s.trim()).filter(Boolean)
      : undefined;
    const correctOptionId = !correctOptionIds && correctRaw ? correctRaw : undefined;

    records.push({
      statement,
      kind,
      difficulty,
      ...(explanation ? { explanation } : {}),
      ...(options.length > 0 ? { options } : {}),
      ...(correctOptionId ? { correctOptionId } : {}),
      ...(correctOptionIds ? { correctOptionIds } : {}),
    });
  }

  return records;
}

function escapeCsvField(value: string | undefined): string {
  const safe = value ?? '';
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function serializeQuestionsToCsv(records: ReadonlyArray<ImportedQuestionRecord>): string {
  const header = [
    'statement',
    'kind',
    'difficulty',
    'explanation',
    'option_a',
    'option_b',
    'option_c',
    'option_d',
    'option_e',
    'correct_option_id',
  ].join(',');

  const rows = records.map((rec) => {
    const optMap = new Map<string, string>();
    for (const opt of rec.options ?? []) {
      optMap.set(opt.id.toLowerCase(), opt.text);
    }
    const correct = rec.correctOptionIds?.length
      ? rec.correctOptionIds.join(';')
      : rec.correctOptionId ?? '';

    return [
      rec.statement,
      rec.kind,
      rec.difficulty,
      rec.explanation ?? '',
      optMap.get('a') ?? '',
      optMap.get('b') ?? '',
      optMap.get('c') ?? '',
      optMap.get('d') ?? '',
      optMap.get('e') ?? '',
      correct,
    ]
      .map(escapeCsvField)
      .join(',');
  });

  return [header, ...rows].join('\n');
}
