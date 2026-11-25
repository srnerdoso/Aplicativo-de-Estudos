import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';

export type NodeKind = 'discipline' | 'subject' | 'subtopic';

export interface KnowledgeNodeRef {
  readonly kind: NodeKind;
  readonly id: string;
}

export interface KnowledgeNodeView {
  readonly ref: KnowledgeNodeRef;
  readonly parent: KnowledgeNodeRef | null;
  readonly name: string;
  readonly lifecycle: LifecycleState;
}

export interface KnowledgeNodeReader {
  find(ref: KnowledgeNodeRef): KnowledgeNodeView | null;
  childrenOf(ref: KnowledgeNodeRef): KnowledgeNodeView[];
  siblingsOf(parent: KnowledgeNodeRef | null, kind: NodeKind): KnowledgeNodeView[];
}

function refKey(ref: KnowledgeNodeRef): string {
  return `${ref.kind}:${ref.id}`;
}

/**
 * Pure Domain Service enforcing Q-07, Q-08, Q-09 and D-04 for ThematicClassification.
 */
export class ClassificationPolicy {
  constructor(private readonly reader: KnowledgeNodeReader) {}

  /**
   * Q-07: Classification cannot contain a node and an ancestor of it.
   * Q-08: Every referenced node must exist and be Active.
   */
  public validate(nodes: ReadonlyArray<KnowledgeNodeRef>): KnowledgeNodeRef[] {
    const uniqueRefs: KnowledgeNodeRef[] = [];
    const seenKeys = new Set<string>();

    for (const ref of nodes) {
      const key = refKey(ref);
      if (seenKeys.has(key)) continue;

      const view = this.reader.find(ref);
      if (!view || !view.lifecycle.isActive()) {
        throw new InvariantViolationException(
          'Q-08',
          `Referenced knowledge node ${ref.kind}:${ref.id} does not exist or is not Active.`
        );
      }

      seenKeys.add(key);
      uniqueRefs.push(ref);
    }

    for (const ref of uniqueRefs) {
      const ancestors = this.ancestorsOf(ref);
      for (const ancestor of ancestors) {
        if (seenKeys.has(refKey(ancestor))) {
          throw new InvariantViolationException(
            'Q-07',
            `Redundant thematic classification: node ${ref.kind}:${ref.id} cannot coexist with its ancestor ${ancestor.kind}:${ancestor.id}.`
          );
        }
      }
    }

    return uniqueRefs;
  }

  /**
   * D-04: Derived ancestors of a node (for analytics / rollups).
   */
  public ancestorsOf(node: KnowledgeNodeRef): KnowledgeNodeRef[] {
    const ancestors: KnowledgeNodeRef[] = [];
    const visited = new Set<string>([refKey(node)]);
    let current = this.reader.find(node);

    while (current && current.parent) {
      const parentKey = refKey(current.parent);
      if (visited.has(parentKey)) break;
      visited.add(parentKey);
      ancestors.push(current.parent);
      current = this.reader.find(current.parent);
    }

    return ancestors;
  }

  /**
   * Q-09: Effective classification ignores Trashed (or missing) nodes.
   */
  public effectiveNodes(nodes: ReadonlyArray<KnowledgeNodeRef>): KnowledgeNodeRef[] {
    return nodes.filter((ref) => {
      const view = this.reader.find(ref);
      return view !== null && view.lifecycle.isActive();
    });
  }
}
