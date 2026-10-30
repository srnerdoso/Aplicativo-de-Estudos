import { KnowledgeNodeKind } from '../../../domain/shared/KnowledgeNodeRef';
import {
  IDerivedWeakPointRepository,
  WeakPointFilter,
} from '../../../domain/analytics/IDerivedWeakPointRepository';
import { WeakPointRecord } from '../../../domain/analytics/WeakPointModels';
import { SnapshotableRepository } from '../../db/InMemoryUnitOfWork';

export class InMemoryDerivedWeakPointRepository
  implements IDerivedWeakPointRepository, SnapshotableRepository
{
  private items = new Map<string, WeakPointRecord>();

  private cloneRecord(r: WeakPointRecord): WeakPointRecord {
    return {
      ...r,
      factorsBreakdown: { ...r.factorsBreakdown },
    };
  }

  public createSnapshot(): unknown {
    const snapshotMap = new Map<string, WeakPointRecord>();
    for (const [id, r] of this.items.entries()) {
      snapshotMap.set(id, this.cloneRecord(r));
    }
    return snapshotMap;
  }

  public restoreSnapshot(snapshot: unknown): void {
    const data = snapshot as Map<string, WeakPointRecord>;
    const restoredMap = new Map<string, WeakPointRecord>();
    for (const [id, r] of data.entries()) {
      restoredMap.set(id, this.cloneRecord(r));
    }
    this.items = restoredMap;
  }

  public async save(record: WeakPointRecord, _txId?: string | null): Promise<void> {
    this.items.set(record.id, this.cloneRecord(record));
  }

  public async replaceAll(
    records: ReadonlyArray<WeakPointRecord>,
    _txId?: string | null
  ): Promise<void> {
    this.items.clear();
    for (const r of records) {
      this.items.set(r.id, this.cloneRecord(r));
    }
  }

  public async findByNode(
    nodeKind: KnowledgeNodeKind,
    nodeId: string,
    _txId?: string | null
  ): Promise<WeakPointRecord | null> {
    for (const r of this.items.values()) {
      if (r.nodeRef.kind === nodeKind && r.nodeRef.id === nodeId) {
        return this.cloneRecord(r);
      }
    }
    return null;
  }

  public async findByNodeRefId(
    nodeRefId: string,
    _txId?: string | null
  ): Promise<WeakPointRecord | null> {
    for (const r of this.items.values()) {
      if (r.nodeRefId === nodeRefId || r.nodeRef.id === nodeRefId) {
        return this.cloneRecord(r);
      }
    }
    return null;
  }

  public async listAll(
    filter?: WeakPointFilter,
    _txId?: string | null
  ): Promise<WeakPointRecord[]> {
    let list = Array.from(this.items.values());

    if (filter?.nodeKind) {
      list = list.filter((r) => r.nodeRef.kind === filter.nodeKind);
    }

    if (filter?.status) {
      list = list.filter((r) => r.recoveryStatus === filter.status);
    }

    if (filter?.severityLevel) {
      list = list.filter((r) => r.severityLevel === filter.severityLevel);
    }

    return list.map((r) => this.cloneRecord(r));
  }

  public async clearAll(_txId?: string | null): Promise<void> {
    this.items.clear();
  }
}
