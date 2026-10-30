import { KnowledgeNodeKind } from '../shared/KnowledgeNodeRef';
import {
  WeakPointRecord,
  WeakPointRecoveryStatus,
  WeakPointSeverityLevel,
} from './WeakPointModels';

export interface WeakPointFilter {
  readonly nodeKind?: KnowledgeNodeKind;
  readonly status?: WeakPointRecoveryStatus;
  readonly severityLevel?: WeakPointSeverityLevel;
}

export interface IDerivedWeakPointRepository {
  save(record: WeakPointRecord, txId?: string | null): Promise<void>;
  replaceAll(records: ReadonlyArray<WeakPointRecord>, txId?: string | null): Promise<void>;
  findByNode(
    nodeKind: KnowledgeNodeKind,
    nodeId: string,
    txId?: string | null
  ): Promise<WeakPointRecord | null>;
  findByNodeRefId(nodeRefId: string, txId?: string | null): Promise<WeakPointRecord | null>;
  listAll(filter?: WeakPointFilter, txId?: string | null): Promise<WeakPointRecord[]>;
  clearAll(txId?: string | null): Promise<void>;
}
