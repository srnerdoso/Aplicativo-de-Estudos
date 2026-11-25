import { InvariantViolationException } from '../shared/DomainException';
import { LifecycleState } from '../shared/LifecycleState';
import { SyncMetadata } from '../shared/SyncMetadata';

export type KnowledgeNodeType = 'discipline' | 'subject' | 'subtopic';

export interface NamedKnowledgeNode {
  readonly id: string;
  readonly nodeType: KnowledgeNodeType;
  readonly name: string;
  readonly code: string;
  readonly orderIndex: number;
  readonly prerequisiteIds: ReadonlyArray<string>;
  readonly lifecycle: LifecycleState;
  readonly syncMetadata: SyncMetadata;
  readonly isActive: boolean;
}

export interface CascadeCollectionResult {
  readonly disciplineIds: string[];
  readonly subjectIds: string[];
  readonly subtopicIds: string[];
}

export interface TopologicalNodeDto {
  readonly id: string;
  readonly name: string;
  readonly prerequisiteIds: ReadonlyArray<string>;
  readonly transitivePrerequisiteIds: ReadonlyArray<string>;
  readonly topologicalRank: number;
}

export class KnowledgeHierarchyPolicy {
  public static readonly MAX_HIERARCHY_TIERS = 3;
  public static readonly MAX_SUBTOPIC_DEPTH = 4;

  /**
   * Invariant K-01: Non-Empty Identifiers
   */
  public static assertValidId(id: string, fieldName = 'id'): void {
    if (!id || typeof id !== 'string' || id.trim().length === 0) {
      throw new InvariantViolationException('K-01', `${fieldName} cannot be empty or whitespace`);
    }
  }

  /**
   * Invariant K-01: Valid Names (1..160 characters)
   */
  public static assertValidName(name: string, fieldName = 'name'): string {
    const trimmed = name?.trim();
    if (!trimmed || trimmed.length === 0 || trimmed.length > 160) {
      throw new InvariantViolationException(
        'K-01',
        `${fieldName} must be a non-empty string between 1 and 160 characters`
      );
    }
    return trimmed;
  }

  /**
   * Invariant K-02: Hierarchical Tree Integrity
   */
  public static assertHierarchyIntegrity(
    child: {
      nodeType: KnowledgeNodeType;
      parentId: string | null;
      subjectId?: string;
      parentSubtopicId?: string | null;
    },
    parentMap: Map<string, NamedKnowledgeNode>
  ): void {
    if (child.nodeType === 'discipline') {
      if (child.parentId !== null) {
        throw new InvariantViolationException('K-02', 'Discipline must not have a parent node');
      }
      return;
    }

    if (child.nodeType === 'subject') {
      if (!child.parentId) {
        throw new InvariantViolationException('K-02', 'Subject must have a valid discipline parent ID');
      }
      const parent = parentMap.get(child.parentId);
      if (!parent || parent.nodeType !== 'discipline' || !parent.lifecycle.isActive()) {
        throw new InvariantViolationException(
          'K-02',
          `Subject requires an existing active Discipline parent: ${child.parentId}`
        );
      }
      return;
    }

    if (child.nodeType === 'subtopic') {
      if (!child.subjectId) {
        throw new InvariantViolationException('K-02', 'Subtopic must have a valid subject parent ID');
      }
      const subject = parentMap.get(child.subjectId);
      if (!subject || subject.nodeType !== 'subject' || !subject.lifecycle.isActive()) {
        throw new InvariantViolationException(
          'K-02',
          `Subtopic requires an existing active Subject parent: ${child.subjectId}`
        );
      }
      if (child.parentSubtopicId) {
        const parentSubtopic = parentMap.get(child.parentSubtopicId);
        if (!parentSubtopic || parentSubtopic.nodeType !== 'subtopic' || !parentSubtopic.lifecycle.isActive()) {
          throw new InvariantViolationException(
            'K-02',
            `Parent subtopic must exist and be active: ${child.parentSubtopicId}`
          );
        }
      }
    }
  }

  /**
   * Invariant K-04: Sibling Name Uniqueness (case-insensitive among active siblings)
   */
  public static assertUniqueSiblingName(
    candidateName: string,
    siblings: ReadonlyArray<NamedKnowledgeNode>,
    excludeId?: string
  ): void {
    const normalized = candidateName.trim().toLocaleLowerCase();
    const duplicate = siblings.some(
      (s) =>
        s.id !== excludeId &&
        s.lifecycle.isActive() &&
        s.name.trim().toLocaleLowerCase() === normalized
    );
    if (duplicate) {
      throw new InvariantViolationException(
        'K-04',
        `Duplicate sibling name "${candidateName.trim()}" in the same scope`
      );
    }
  }

  /**
   * Invariant K-03: Directed Acyclic Graph (DAG) 3-State DFS Cycle Detection
   */
  public static assertAcyclicPrerequisites(
    targetNodeId: string,
    proposedPrerequisiteIds: ReadonlyArray<string>,
    allNodesInScope: ReadonlyArray<NamedKnowledgeNode>
  ): void {
    // 1. Direct self-prerequisite check
    if (proposedPrerequisiteIds.includes(targetNodeId)) {
      throw new InvariantViolationException(
        'K-03',
        `Self-prerequisite prohibited: node "${targetNodeId}" cannot depend on itself`
      );
    }

    // 2. Build adjacency list: node -> prerequisites (directed dependency edges)
    const adjacency = new Map<string, string[]>();
    for (const node of allNodesInScope) {
      if (node.lifecycle.isActive()) {
        adjacency.set(node.id, [...node.prerequisiteIds]);
      }
    }
    // Inject the proposed mutation for targetNodeId
    adjacency.set(targetNodeId, [...proposedPrerequisiteIds]);

    // 3. 3-State DFS tracking
    const state = new Map<string, 'WHITE' | 'GRAY' | 'BLACK'>();
    const parentTrack = new Map<string, string>();
    for (const nodeId of adjacency.keys()) {
      state.set(nodeId, 'WHITE');
    }

    let cyclePath: string[] | null = null;

    const dfs = (current: string): boolean => {
      state.set(current, 'GRAY');

      const neighbors = adjacency.get(current) ?? [];
      for (const next of neighbors) {
        if (!adjacency.has(next)) continue;

        const nextState = state.get(next) ?? 'WHITE';
        if (nextState === 'GRAY') {
          // Back-edge detected! Reconstruct cycle path
          cyclePath = [next, current];
          let p = parentTrack.get(current);
          while (p && p !== next) {
            cyclePath.push(p);
            p = parentTrack.get(p);
          }
          cyclePath.push(next);
          cyclePath.reverse();
          return true;
        }

        if (nextState === 'WHITE') {
          parentTrack.set(next, current);
          if (dfs(next)) return true;
        }
      }

      state.set(current, 'BLACK');
      return false;
    };

    for (const nodeId of adjacency.keys()) {
      if (state.get(nodeId) === 'WHITE') {
        if (dfs(nodeId)) {
          const pathArr = cyclePath as string[] | null;
          const trace = pathArr ? pathArr.join(' -> ') : `${targetNodeId} -> ... -> ${targetNodeId}`;
          throw new InvariantViolationException(
            'K-03',
            `Prerequisite cycle detected involving node "${targetNodeId}": [${trace}]`
          );
        }
      }
    }
  }

  /**
   * Invariant K-04: Transitive Dependency Resolution in Topological Order
   */
  public static resolveTransitivePrerequisites(
    nodeId: string,
    allNodesInScope: ReadonlyArray<NamedKnowledgeNode>
  ): string[] {
    const nodeMap = new Map(allNodesInScope.map((n) => [n.id, n]));
    const target = nodeMap.get(nodeId);
    if (!target) {
      throw new InvariantViolationException('K-04', `Node not found: ${nodeId}`);
    }

    const result: string[] = [];
    const visited = new Set<string>();

    const visit = (currentId: string) => {
      if (visited.has(currentId)) return;
      visited.add(currentId);

      const node = nodeMap.get(currentId);
      if (!node) return;

      for (const prereqId of node.prerequisiteIds) {
        visit(prereqId);
      }
      if (currentId !== nodeId) {
        result.push(currentId);
      }
    };

    visit(nodeId);
    return result;
  }

  /**
   * Invariant K-05: Deactivation & Trash Cascade
   */
  public static collectCascadeDeactivation(
    rootId: string,
    rootType: KnowledgeNodeType,
    allSubjects: ReadonlyArray<{ id: string; disciplineId: string; lifecycle: LifecycleState }>,
    allSubtopics: ReadonlyArray<{ id: string; subjectId: string; lifecycle: LifecycleState }>
  ): CascadeCollectionResult {
    const disciplineIds: string[] = [];
    const subjectIds: string[] = [];
    const subtopicIds: string[] = [];

    if (rootType === 'discipline') {
      disciplineIds.push(rootId);
      const childSubjects = allSubjects.filter((s) => s.disciplineId === rootId && s.lifecycle.isActive());
      for (const sub of childSubjects) {
        subjectIds.push(sub.id);
        const childSubtopics = allSubtopics.filter((st) => st.subjectId === sub.id && st.lifecycle.isActive());
        for (const st of childSubtopics) {
          subtopicIds.push(st.id);
        }
      }
    } else if (rootType === 'subject') {
      subjectIds.push(rootId);
      const childSubtopics = allSubtopics.filter((st) => st.subjectId === rootId && st.lifecycle.isActive());
      for (const st of childSubtopics) {
        subtopicIds.push(st.id);
      }
    } else if (rootType === 'subtopic') {
      subtopicIds.push(rootId);
    }

    return { disciplineIds, subjectIds, subtopicIds };
  }

  /**
   * Invariant K-05: Restore precondition
   */
  public static assertCanRestore(
    nodeType: KnowledgeNodeType,
    parentId: string | null,
    parentLifecycle: LifecycleState | null
  ): void {
    if (nodeType === 'discipline') {
      return;
    }
    if (!parentLifecycle || !parentLifecycle.isActive()) {
      throw new InvariantViolationException(
        'K-05',
        `Cannot restore ${nodeType}: parent node ${parentId} is not active in the knowledge hierarchy`
      );
    }
  }

  /**
   * Invariant K-06: Maximum Subtopic Depth Constraint (depth <= 4)
   */
  public static assertDepthConstraint(
    parentSubtopicId: string | null,
    existingSubtopics: ReadonlyArray<{ id: string; parentSubtopicId: string | null }>
  ): void {
    if (parentSubtopicId === null) return;

    const byId = new Map(existingSubtopics.map((st) => [st.id, st]));
    let depth = 1;
    let cursor: string | null = parentSubtopicId;

    while (cursor !== null) {
      depth += 1;
      if (depth > KnowledgeHierarchyPolicy.MAX_SUBTOPIC_DEPTH) {
        throw new InvariantViolationException(
          'K-06',
          `Subtopic hierarchy exceeds maximum nesting depth of ${KnowledgeHierarchyPolicy.MAX_SUBTOPIC_DEPTH}`
        );
      }
      const parent = byId.get(cursor);
      cursor = parent ? parent.parentSubtopicId : null;
    }
  }

  /**
   * Computes subtopic depth (1 for direct child under subject, 2 for nested, etc.)
   */
  public static computeSubtopicDepth(
    subtopicId: string,
    existingSubtopics: ReadonlyArray<{ id: string; parentSubtopicId: string | null }>
  ): number {
    const byId = new Map(existingSubtopics.map((st) => [st.id, st]));
    let depth = 1;
    const current = byId.get(subtopicId);
    let cursor = current ? current.parentSubtopicId : null;

    while (cursor !== null) {
      depth += 1;
      const parent = byId.get(cursor);
      cursor = parent ? parent.parentSubtopicId : null;
    }
    return depth;
  }

  /**
   * Invariant K-07: Cross-Discipline Prerequisite Prohibition
   */
  public static assertIntraDisciplinePrerequisites(
    targetDisciplineId: string,
    proposedPrerequisiteIds: ReadonlyArray<string>,
    nodeDisciplineMap: Map<string, string>
  ): void {
    for (const prereqId of proposedPrerequisiteIds) {
      const prereqDisciplineId = nodeDisciplineMap.get(prereqId);
      if (prereqDisciplineId && prereqDisciplineId !== targetDisciplineId) {
        throw new InvariantViolationException(
          'K-07',
          `Cross-discipline prerequisite prohibited: node in discipline "${targetDisciplineId}" cannot declare prerequisite "${prereqId}" belonging to discipline "${prereqDisciplineId}"`
        );
      }
    }
  }

  /**
   * Topological Sort for study sequence (Kahn's in-degree algorithm)
   */
  public static computeTopologicalSort(
    nodes: ReadonlyArray<NamedKnowledgeNode>
  ): TopologicalNodeDto[] {
    const activeNodes = nodes.filter((n) => n.lifecycle.isActive());
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>();

    for (const n of activeNodes) {
      inDegree.set(n.id, 0);
      adjacency.set(n.id, []);
    }

    for (const n of activeNodes) {
      for (const prereqId of n.prerequisiteIds) {
        if (inDegree.has(prereqId)) {
          inDegree.set(n.id, (inDegree.get(n.id) ?? 0) + 1);
          adjacency.get(prereqId)!.push(n.id);
        }
      }
    }

    const queue: string[] = [];
    for (const [id, deg] of inDegree.entries()) {
      if (deg === 0) queue.push(id);
    }

    const sortedIds: string[] = [];
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      sortedIds.push(currentId);

      for (const dependentId of adjacency.get(currentId) ?? []) {
        const newDeg = inDegree.get(dependentId)! - 1;
        inDegree.set(dependentId, newDeg);
        if (newDeg === 0) queue.push(dependentId);
      }
    }

    // Include any nodes that weren't sorted (e.g. if graph had orphaned cycles, though cycle check prevents this)
    for (const n of activeNodes) {
      if (!sortedIds.includes(n.id)) {
        sortedIds.push(n.id);
      }
    }

    return sortedIds.map((id, index) => {
      const node = activeNodes.find((n) => n.id === id)!;
      const transitive = KnowledgeHierarchyPolicy.resolveTransitivePrerequisites(id, activeNodes);
      return {
        id: node.id,
        name: node.name,
        prerequisiteIds: node.prerequisiteIds,
        transitivePrerequisiteIds: transitive,
        topologicalRank: index + 1,
      };
    });
  }
}
