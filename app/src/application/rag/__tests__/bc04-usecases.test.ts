import { describe, expect, it } from 'vitest';
import { HybridLogicalClock } from '../../../domain/shared/HybridLogicalClock';
import { KnowledgeNodeRef } from '../../../domain/shared/KnowledgeNodeRef';
import {
  InMemoryDerivedRagIndexRepository,
  InMemoryStudyMaterialRepository,
} from '../../../infrastructure/persistence/in-memory/InMemoryRagRepositories';
import { InMemoryUnitOfWork } from '../../common/InMemoryUnitOfWork';
import { InProcessEventBus } from '../../common/InProcessEventBus';
import { RagApplicationService } from '../RagUseCases';

describe('BC-04 Use Cases UC-29..UC-36', () => {
  it('registers material, indexes chunks locally and retrieves hybrid citations with RAGReference', async () => {
    const bus = new InProcessEventBus();
    const matRepo = new InMemoryStudyMaterialRepository();
    const indexRepo = new InMemoryDerivedRagIndexRepository();
    const uow = new InMemoryUnitOfWork(bus, [matRepo]);
    const clock = new HybridLogicalClock('dev-rag');

    const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

    await ragApp.registerAndIndexMaterial({
      id: 'mat-const',
      title: 'Direito Constitucional Esquematizado',
      format: 'md',
      filePath: 'docs/const.md',
      contentSha256: 'sha-const-1',
      fileSizeBytes: 4096,
      associations: [KnowledgeNodeRef.create('discipline', 'd-const')],
      extractedText:
        '# Controle de Constitucionalidade\n\nA ADI e a ADC são julgadas originariamente pelo Supremo Tribunal Federal (STF).',
    });

    const citations = await ragApp.searchHybridRag('Supremo Tribunal Federal ADI', 3);
    expect(citations).toHaveLength(1);
    expect(citations[0].materialTitle).toBe('Direito Constitucional Esquematizado');
    expect(citations[0].headingPath).toBe('Controle de Constitucionalidade');
    expect(citations[0].excerpt).toContain('Supremo Tribunal Federal');
  });

  it('supports version replacement, invalidating previous index (UC-33 / M-05)', async () => {
    const bus = new InProcessEventBus();
    const matRepo = new InMemoryStudyMaterialRepository();
    const indexRepo = new InMemoryDerivedRagIndexRepository();
    const uow = new InMemoryUnitOfWork(bus, [matRepo]);
    const clock = new HybridLogicalClock('dev-rag');

    const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

    await ragApp.registerAndIndexMaterial({
      id: 'mat-rep',
      title: 'Direito Tributário Atualizado',
      format: 'md',
      filePath: 'docs/trib.md',
      contentSha256: 'sha-trib-v1',
      fileSizeBytes: 2048,
      associations: [],
      extractedText: '# ICMS\n\nO ICMS incide sobre operações de circulação de mercadorias.',
    });

    let results = await ragApp.searchHybridRag('ICMS', 5);
    expect(results).toHaveLength(1);

    await ragApp.replaceFileVersion({
      materialId: 'mat-rep',
      newFilePath: 'docs/trib_v2.md',
      newContentSha256: 'sha-trib-v2',
      newFileSizeBytes: 4096,
      newExtractedText: '# ISS\n\nO ISS incide sobre prestação de serviços de qualquer natureza.',
    });

    results = await ragApp.searchHybridRag('ICMS', 5);
    expect(results).toHaveLength(0);

    results = await ragApp.searchHybridRag('ISS', 5);
    expect(results).toHaveLength(1);
    expect(results[0].excerpt).toContain('prestação de serviços');
  });

  it('purges derived index immediately when material is moved to trash (UC-34 / M-06)', async () => {
    const bus = new InProcessEventBus();
    const matRepo = new InMemoryStudyMaterialRepository();
    const indexRepo = new InMemoryDerivedRagIndexRepository();
    const uow = new InMemoryUnitOfWork(bus, [matRepo]);
    const clock = new HybridLogicalClock('dev-rag');

    const ragApp = new RagApplicationService(uow, matRepo, indexRepo, clock);

    await ragApp.registerAndIndexMaterial({
      id: 'mat-del',
      title: 'Material Temporário',
      format: 'txt',
      filePath: 'docs/temp.txt',
      contentSha256: 'sha-temp',
      fileSizeBytes: 1024,
      associations: [],
      extractedText: 'Conteúdo que será removido logo em seguida.',
    });

    expect(await ragApp.searchHybridRag('removido', 5)).toHaveLength(1);

    await ragApp.trashMaterial('mat-del', 'batch-trash-1');

    expect(await ragApp.searchHybridRag('removido', 5)).toHaveLength(0);
    const inRepo = await matRepo.findById('mat-del');
    expect(inRepo?.lifecycle.isActive()).toBe(false);
  });
});
