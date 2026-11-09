import { Discipline } from '../../domain/knowledge/Discipline';
import { IDisciplineRepository } from '../../domain/knowledge/IDisciplineRepository';
import { ISubjectRepository } from '../../domain/knowledge/ISubjectRepository';
import { ISubtopicRepository } from '../../domain/knowledge/ISubtopicRepository';
import {
  KnowledgeHierarchyPolicy,
  NamedKnowledgeNode,
} from '../../domain/knowledge/KnowledgeHierarchyPolicy';
import { Subject } from '../../domain/knowledge/Subject';
import { Subtopic } from '../../domain/knowledge/Subtopic';
import { InvariantViolationException } from '../../domain/shared/DomainException';
import { HybridLogicalClock } from '../../domain/shared/HybridLogicalClock';
import { IUnitOfWork } from '../../domain/shared/IUnitOfWork';
import { SyncMetadata } from '../../domain/shared/SyncMetadata';

export interface DisciplineDto {
  id: string;
  name: string;
  code: string;
  orderIndex: number;
  description: string;
  prerequisiteIds: string[];
  lifecycleStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubjectDto {
  id: string;
  disciplineId: string;
  name: string;
  code: string;
  orderIndex: number;
  description: string;
  prerequisiteIds: string[];
  lifecycleStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface SubtopicDto {
  id: string;
  subjectId: string;
  parentSubtopicId: string | null;
  name: string;
  code: string;
  orderIndex: number;
  description: string;
  prerequisiteIds: string[];
  depth: number;
  lifecycleStatus: string;
  createdAt: string;
  updatedAt: string;
}

export interface TopologicalItemDto {
  id: string;
  name: string;
  nodeType: 'discipline' | 'subject' | 'subtopic';
  prerequisiteIds: string[];
  transitivePrerequisiteIds: string[];
  topologicalRank: number;
}

export interface KnowledgeTreeDagDto {
  disciplines: DisciplineDto[];
  subjects: SubjectDto[];
  subtopics: SubtopicDto[];
  topologicalOrder: TopologicalItemDto[];
}

export class KnowledgeApplicationService {
  private readonly hlc: HybridLogicalClock;
  private readonly disciplineRepo: IDisciplineRepository;
  private readonly subjectRepo: ISubjectRepository;
  private readonly subtopicRepo: ISubtopicRepository;
  private readonly uow: IUnitOfWork;

  constructor(
    arg1: IDisciplineRepository | IUnitOfWork,
    arg2?: ISubjectRepository | any,
    arg3?: ISubtopicRepository | HybridLogicalClock,
    arg4?: IUnitOfWork,
    clock?: HybridLogicalClock,
  ) {
    if (arg1 && typeof (arg1 as any).execute === 'function') {
      this.uow = arg1 as IUnitOfWork;
      const kRepo = arg2 as any;
      this.disciplineRepo = kRepo;
      this.subjectRepo = kRepo;
      this.subtopicRepo = kRepo;
      this.hlc = arg3 instanceof HybridLogicalClock ? arg3 : new HybridLogicalClock('device-knowledge');
    } else {
      this.disciplineRepo = arg1 as IDisciplineRepository;
      this.subjectRepo = arg2 as ISubjectRepository;
      this.subtopicRepo = arg3 as ISubtopicRepository;
      this.uow = arg4 as IUnitOfWork;
      this.hlc = clock ?? new HybridLogicalClock('device-knowledge');
    }
  }

  private createInitialSync(contentHash = 'init-disc'): SyncMetadata {
    return SyncMetadata.createInitial(this.hlc.now().toString(), contentHash);
  }

  private advanceSync(current: SyncMetadata, contentHash = 'update-disc'): SyncMetadata {
    return current.advance(this.hlc.now().toString(), contentHash);
  }

  /**
   * UC-01: Create Discipline
   */
  public async createDiscipline(input: {
    id?: string;
    name: string;
    code?: string;
    orderIndex?: number;
    description?: string;
    prerequisiteIds?: string[];
  }): Promise<DisciplineDto> {
    return this.uow.execute(async (txId) => {
      const allDisciplines = await this.disciplineRepo.listAll(false);
      KnowledgeHierarchyPolicy.assertUniqueSiblingName(input.name, allDisciplines);

      const id = input.id?.trim() || `disc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const prereqs = input.prerequisiteIds ?? [];

      if (prereqs.length > 0) {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(id, prereqs, allDisciplines);
      }

      const syncMetadata = this.createInitialSync();
      const discipline = Discipline.create({
        id,
        name: input.name,
        code: input.code,
        orderIndex: input.orderIndex,
        description: input.description,
        prerequisiteIds: prereqs,
        syncMetadata,
      });

      await this.disciplineRepo.save(discipline, txId);
      this.uow.collectEventsFrom(discipline);

      return this.mapDisciplineToDto(discipline);
    });
  }

  /**
   * UC-01: Update Discipline
   */
  public async updateDiscipline(input: {
    id: string;
    name?: string;
    code?: string;
    orderIndex?: number;
    description?: string;
    prerequisiteIds?: string[];
  }): Promise<DisciplineDto> {
    return this.uow.execute(async (txId) => {
      const discipline = await this.disciplineRepo.findById(input.id);
      if (!discipline) {
        throw new Error(`Discipline not found: ${input.id}`);
      }

      const allDisciplines = await this.disciplineRepo.listAll(false);
      if (input.name && input.name !== discipline.name) {
        KnowledgeHierarchyPolicy.assertUniqueSiblingName(input.name, allDisciplines, discipline.id);
      }

      const prereqs = input.prerequisiteIds ?? [...discipline.prerequisiteIds];
      if (input.prerequisiteIds) {
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(discipline.id, prereqs, allDisciplines);
      }

      const nextSync = this.advanceSync(discipline.syncMetadata);

      if (input.name) discipline.rename(input.name, nextSync);
      if (input.code !== undefined) discipline.updateCode(input.code, nextSync);
      if (input.orderIndex !== undefined) discipline.reorder(input.orderIndex, nextSync);
      if (input.description !== undefined) discipline.updateDescription(input.description, nextSync);
      if (input.prerequisiteIds) discipline.setPrerequisites(prereqs, nextSync);

      await this.disciplineRepo.save(discipline, txId);
      this.uow.collectEventsFrom(discipline);

      return this.mapDisciplineToDto(discipline);
    });
  }

  /**
   * UC-02: Create Subject
   */
  public async createSubject(input: {
    id?: string;
    disciplineId: string;
    name: string;
    code?: string;
    orderIndex?: number;
    description?: string;
    prerequisiteIds?: string[];
  }): Promise<SubjectDto> {
    return this.uow.execute(async (txId) => {
      const parentDiscipline = await this.disciplineRepo.findById(input.disciplineId);
      if (!parentDiscipline || !parentDiscipline.isActive) {
        throw new InvariantViolationException(
          'K-02',
          `Subject requires an existing active Discipline parent: ${input.disciplineId}`
        );
      }

      const siblingSubjects = await this.subjectRepo.findByDisciplineId(input.disciplineId, false);
      KnowledgeHierarchyPolicy.assertUniqueSiblingName(input.name, siblingSubjects);

      const id = input.id?.trim() || `subj-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const prereqs = input.prerequisiteIds ?? [];

      if (prereqs.length > 0) {
        const allSubjects = await this.subjectRepo.listAll(false);
        // Assert Intra-Discipline (K-07)
        const nodeDisciplineMap = new Map(allSubjects.map((s) => [s.id, s.disciplineId]));
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          input.disciplineId,
          prereqs,
          nodeDisciplineMap
        );

        // Assert Acyclic DAG (K-03)
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(id, prereqs, siblingSubjects);
      }

      const syncMetadata = this.createInitialSync('init-subj');
      const subject = Subject.create({
        id,
        disciplineId: input.disciplineId,
        name: input.name,
        code: input.code,
        orderIndex: input.orderIndex,
        description: input.description,
        prerequisiteIds: prereqs,
        syncMetadata,
      });

      await this.subjectRepo.save(subject, txId);
      this.uow.collectEventsFrom(subject);

      return this.mapSubjectToDto(subject);
    });
  }

  /**
   * UC-02: Update Subject
   */
  public async updateSubject(input: {
    id: string;
    name?: string;
    code?: string;
    orderIndex?: number;
    description?: string;
    prerequisiteIds?: string[];
  }): Promise<SubjectDto> {
    return this.uow.execute(async (txId) => {
      const subject = await this.subjectRepo.findById(input.id);
      if (!subject) {
        throw new Error(`Subject not found: ${input.id}`);
      }

      const siblingSubjects = await this.subjectRepo.findByDisciplineId(subject.disciplineId, false);
      if (input.name && input.name !== subject.name) {
        KnowledgeHierarchyPolicy.assertUniqueSiblingName(input.name, siblingSubjects, subject.id);
      }

      const prereqs = input.prerequisiteIds ?? [...subject.prerequisiteIds];
      if (input.prerequisiteIds) {
        const allSubjects = await this.subjectRepo.listAll(false);
        const nodeDisciplineMap = new Map(allSubjects.map((s) => [s.id, s.disciplineId]));
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          subject.disciplineId,
          prereqs,
          nodeDisciplineMap
        );
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(subject.id, prereqs, siblingSubjects);
      }

      const nextSync = this.advanceSync(subject.syncMetadata, 'update-subj');

      if (input.name) subject.rename(input.name, nextSync);
      if (input.code !== undefined) subject.updateCode(input.code, nextSync);
      if (input.orderIndex !== undefined) subject.reorder(input.orderIndex, nextSync);
      if (input.description !== undefined) subject.updateDescription(input.description, nextSync);
      if (input.prerequisiteIds) subject.setPrerequisites(prereqs, nextSync);

      await this.subjectRepo.save(subject, txId);
      this.uow.collectEventsFrom(subject);

      return this.mapSubjectToDto(subject);
    });
  }

  /**
   * UC-03: Create Subtopic & Set Prerequisites
   */
  public async createSubtopic(input: {
    id?: string;
    subjectId: string;
    parentSubtopicId?: string | null;
    name: string;
    code?: string;
    orderIndex?: number;
    description?: string;
    prerequisiteIds?: string[];
  }): Promise<SubtopicDto> {
    return this.uow.execute(async (txId) => {
      const parentSubject = await this.subjectRepo.findById(input.subjectId);
      if (!parentSubject || !parentSubject.isActive) {
        throw new InvariantViolationException(
          'K-02',
          `Subtopic requires an existing active Subject parent: ${input.subjectId}`
        );
      }

      const existingSubtopics = await this.subtopicRepo.findBySubjectId(input.subjectId, false);
      const parentSubtopicId = input.parentSubtopicId ? input.parentSubtopicId.trim() : null;

      if (parentSubtopicId) {
        const parentSubtopic = existingSubtopics.find((st) => st.id === parentSubtopicId);
        if (!parentSubtopic || !parentSubtopic.isActive) {
          throw new InvariantViolationException(
            'K-02',
            `Parent subtopic must exist and be active: ${parentSubtopicId}`
          );
        }
      }

      // Invariant K-06: Maximum subtopic depth <= 4
      KnowledgeHierarchyPolicy.assertDepthConstraint(parentSubtopicId, existingSubtopics);

      // Sibling uniqueness in parent scope
      const siblings = existingSubtopics.filter((st) => st.parentSubtopicId === parentSubtopicId);
      KnowledgeHierarchyPolicy.assertUniqueSiblingName(input.name, siblings);

      const id = input.id?.trim() || `sub-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
      const prereqs = input.prerequisiteIds ?? [];

      if (prereqs.length > 0) {
        // Intra-discipline prerequisites (K-07)
        const allSubjects = await this.subjectRepo.listAll(false);
        const subjectDisciplineMap = new Map(allSubjects.map((s) => [s.id, s.disciplineId]));
        const allSubtopics = await this.subtopicRepo.listAll(false);
        const subtopicDisciplineMap = new Map(
          allSubtopics.map((st) => [st.id, subjectDisciplineMap.get(st.subjectId) ?? ''])
        );
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          parentSubject.disciplineId,
          prereqs,
          subtopicDisciplineMap
        );

        // Acyclic DAG (K-03)
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(id, prereqs, existingSubtopics);
      }

      const syncMetadata = this.createInitialSync('init-subtopic');
      const subtopic = Subtopic.create({
        id,
        subjectId: input.subjectId,
        parentSubtopicId,
        name: input.name,
        code: input.code,
        orderIndex: input.orderIndex,
        description: input.description,
        prerequisiteIds: prereqs,
        syncMetadata,
      });

      await this.subtopicRepo.save(subtopic, txId);
      this.uow.collectEventsFrom(subtopic);

      const allUpdated = [...existingSubtopics, subtopic];
      const depth = KnowledgeHierarchyPolicy.computeSubtopicDepth(subtopic.id, allUpdated);

      return this.mapSubtopicToDto(subtopic, depth);
    });
  }

  /**
   * UC-03: Update Subtopic
   */
  public async updateSubtopic(input: {
    id: string;
    name?: string;
    code?: string;
    orderIndex?: number;
    description?: string;
    prerequisiteIds?: string[];
  }): Promise<SubtopicDto> {
    return this.uow.execute(async (txId) => {
      const subtopic = await this.subtopicRepo.findById(input.id);
      if (!subtopic) {
        throw new Error(`Subtopic not found: ${input.id}`);
      }

      const existingSubtopics = await this.subtopicRepo.findBySubjectId(subtopic.subjectId, false);
      if (input.name && input.name !== subtopic.name) {
        const siblings = existingSubtopics.filter(
          (st) => st.parentSubtopicId === subtopic.parentSubtopicId
        );
        KnowledgeHierarchyPolicy.assertUniqueSiblingName(input.name, siblings, subtopic.id);
      }

      const prereqs = input.prerequisiteIds ?? [...subtopic.prerequisiteIds];
      if (input.prerequisiteIds) {
        const parentSubject = await this.subjectRepo.findById(subtopic.subjectId);
        const disciplineId = parentSubject ? parentSubject.disciplineId : '';
        const allSubjects = await this.subjectRepo.listAll(false);
        const subjectDisciplineMap = new Map(allSubjects.map((s) => [s.id, s.disciplineId]));
        const allSubtopics = await this.subtopicRepo.listAll(false);
        const subtopicDisciplineMap = new Map(
          allSubtopics.map((st) => [st.id, subjectDisciplineMap.get(st.subjectId) ?? ''])
        );
        KnowledgeHierarchyPolicy.assertIntraDisciplinePrerequisites(
          disciplineId,
          prereqs,
          subtopicDisciplineMap
        );
        KnowledgeHierarchyPolicy.assertAcyclicPrerequisites(subtopic.id, prereqs, existingSubtopics);
      }

      const nextSync = this.advanceSync(subtopic.syncMetadata, 'update-subtopic');

      if (input.name) subtopic.rename(input.name, nextSync);
      if (input.code !== undefined) subtopic.updateCode(input.code, nextSync);
      if (input.orderIndex !== undefined) subtopic.reorder(input.orderIndex, nextSync);
      if (input.description !== undefined) subtopic.updateDescription(input.description, nextSync);
      if (input.prerequisiteIds) subtopic.setPrerequisites(prereqs, nextSync);

      await this.subtopicRepo.save(subtopic, txId);
      this.uow.collectEventsFrom(subtopic);

      const depth = KnowledgeHierarchyPolicy.computeSubtopicDepth(subtopic.id, existingSubtopics);
      return this.mapSubtopicToDto(subtopic, depth);
    });
  }

  /**
   * UC-09: Get Knowledge Tree DAG with Topological Sort
   */
  public async getKnowledgeTreeDag(params?: {
    disciplineId?: string;
    includeTrashed?: boolean;
  }): Promise<KnowledgeTreeDagDto> {
    const includeTrashed = Boolean(params?.includeTrashed);
    let disciplines = await this.disciplineRepo.listAll(includeTrashed);
    if (params?.disciplineId) {
      disciplines = disciplines.filter((d) => d.id === params.disciplineId);
    }

    const discIds = new Set(disciplines.map((d) => d.id));
    const allSubjects = await this.subjectRepo.listAll(includeTrashed);
    const subjects = allSubjects.filter((s) => discIds.has(s.disciplineId));

    const subjIds = new Set(subjects.map((s) => s.id));
    const allSubtopics = await this.subtopicRepo.listAll(includeTrashed);
    const subtopics = allSubtopics.filter((st) => subjIds.has(st.subjectId));

    // Combine active nodes for topological sort
    const allNodes: NamedKnowledgeNode[] = [...disciplines, ...subjects, ...subtopics];
    const topoResult = KnowledgeHierarchyPolicy.computeTopologicalSort(allNodes);

    const topoItems: TopologicalItemDto[] = topoResult.map((t) => {
      const orig = allNodes.find((n) => n.id === t.id);
      return {
        id: t.id,
        name: t.name,
        nodeType: orig ? orig.nodeType : 'discipline',
        prerequisiteIds: [...t.prerequisiteIds],
        transitivePrerequisiteIds: [...t.transitivePrerequisiteIds],
        topologicalRank: t.topologicalRank,
      };
    });

    const subtopicDtos = subtopics.map((st) => {
      const depth = KnowledgeHierarchyPolicy.computeSubtopicDepth(st.id, subtopics);
      return this.mapSubtopicToDto(st, depth);
    });

    return {
      disciplines: disciplines.map((d) => this.mapDisciplineToDto(d)),
      subjects: subjects.map((s) => this.mapSubjectToDto(s)),
      subtopics: subtopicDtos,
      topologicalOrder: topoItems,
    };
  }

  public async listDisciplines(params?: {
    includeTrashed?: boolean;
  }): Promise<DisciplineDto[]> {
    const includeTrashed = Boolean(params?.includeTrashed);
    const disciplines = await this.disciplineRepo.listAll(includeTrashed);
    return disciplines.map((d) => this.mapDisciplineToDto(d));
  }

  private mapDisciplineToDto(d: Discipline): DisciplineDto {
    return {
      id: d.id,
      name: d.name,
      code: d.code,
      orderIndex: d.orderIndex,
      description: d.description,
      prerequisiteIds: [...d.prerequisiteIds],
      lifecycleStatus: d.lifecycleStatus,
      createdAt: d.createdAt,
      updatedAt: d.syncMetadata.updatedAt,
    };
  }

  private mapSubjectToDto(s: Subject): SubjectDto {
    return {
      id: s.id,
      disciplineId: s.disciplineId,
      name: s.name,
      code: s.code,
      orderIndex: s.orderIndex,
      description: s.description,
      prerequisiteIds: [...s.prerequisiteIds],
      lifecycleStatus: s.lifecycleStatus,
      createdAt: s.createdAt,
      updatedAt: s.syncMetadata.updatedAt,
    };
  }

  private mapSubtopicToDto(st: Subtopic, depth: number): SubtopicDto {
    return {
      id: st.id,
      subjectId: st.subjectId,
      parentSubtopicId: st.parentSubtopicId,
      name: st.name,
      code: st.code,
      orderIndex: st.orderIndex,
      description: st.description,
      prerequisiteIds: [...st.prerequisiteIds],
      depth,
      lifecycleStatus: st.lifecycleStatus,
      createdAt: st.createdAt,
      updatedAt: st.syncMetadata.updatedAt,
    };
  }
}
