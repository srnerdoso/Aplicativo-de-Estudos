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
