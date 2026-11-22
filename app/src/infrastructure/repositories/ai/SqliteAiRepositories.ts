import {
  ChatMessage,
  Conversation,
  ConversationTitleSource,
  DEFAULT_CONVERSATION_TITLES,
  Skill,
  SkillManifest,
  StagedOperation,
} from '../../../domain/ai/AiDomainModels';
import {
  IConversationRepository,
  ISkillRepository,
} from '../../../domain/ai/IAiRepositories';
import { LifecycleState } from '../../../domain/shared/LifecycleState';
import { SyncMetadata } from '../../../domain/shared/SyncMetadata';
import { ISqliteConnection } from '../ISqliteConnection';

interface ConversationRow {
  id: string;
  title: string;
  context_bundle_json: string;
  messages_json: string;
  staged_operations_json: string;
  lifecycle_status: 'active' | 'trashed';
  deleted_at: string | null;
  trash_batch_id: string | null;
  sync_revision: string;
  sync_base_revision: string | null;
  sync_content_hash: string;
  created_at: string;
  updated_at: string;
}

interface SkillRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  manifest_json: string;
  enabled: number;
  is_builtin: number;
  lifecycle_status: 'active' | 'trashed';
  deleted_at: string | null;
  trash_batch_id: string | null;
  sync_revision: string;
  sync_base_revision: string | null;
  sync_content_hash: string;
  created_at: string;
  updated_at: string;
}

export class SqliteConversationRepository implements IConversationRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  public async save(conversation: Conversation, txId?: string | null): Promise<void> {
    const sql = `
      INSERT INTO ai_conversations (
        id, title, context_bundle_json, messages_json, staged_operations_json,
        lifecycle_status, deleted_at, trash_batch_id,
        sync_revision, sync_base_revision, sync_content_hash,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        context_bundle_json = excluded.context_bundle_json,
        messages_json = excluded.messages_json,
        staged_operations_json = excluded.staged_operations_json,
        lifecycle_status = excluded.lifecycle_status,
        deleted_at = excluded.deleted_at,
        trash_batch_id = excluded.trash_batch_id,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        sync_content_hash = excluded.sync_content_hash,
        updated_at = excluded.updated_at;
    `;

    const lifecycleStatus = conversation.lifecycle.isActive() ? 'active' : 'trashed';
    const nowIso = conversation.syncMetadata.updatedAt || new Date().toISOString();

    await this.connection.execute(
      sql,
      [
        conversation.id,
        conversation.title,
        JSON.stringify({ titleSource: conversation.titleSource }),
        JSON.stringify(conversation.messages),
        JSON.stringify(conversation.stagedOperations),
        lifecycleStatus,
        conversation.lifecycle.deletedAt,
        conversation.lifecycle.trashBatchId,
        conversation.syncMetadata.syncRevision,
        conversation.syncMetadata.syncBaseRevision,
        conversation.syncMetadata.syncContentHash,
        nowIso,
        nowIso,
      ],
      txId,
    );
  }

  public async findById(id: string, txId?: string | null): Promise<Conversation | null> {
    const rows = await this.connection.query<ConversationRow>(
      'SELECT * FROM ai_conversations WHERE id = ? LIMIT 1',
      [id],
      txId,
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async listAll(txId?: string | null): Promise<Conversation[]> {
    const rows = await this.connection.query<ConversationRow>(
      'SELECT * FROM ai_conversations WHERE lifecycle_status = "active" ORDER BY updated_at DESC',
      [],
      txId,
    );
    return rows.map((row) => this.mapRowToEntity(row));
  }

  public async delete(id: string, txId?: string | null): Promise<void> {
    await this.connection.execute('DELETE FROM ai_conversations WHERE id = ?', [id], txId);
  }

  private mapRowToEntity(row: ConversationRow): Conversation {
    const messages = JSON.parse(row.messages_json || '[]') as ChatMessage[];
    const stagedOperations = JSON.parse(row.staged_operations_json || '[]') as StagedOperation[];
    const syncMetadata = new SyncMetadata({
      syncRevision: row.sync_revision,
      syncBaseRevision: row.sync_base_revision ?? '0',
      syncContentHash: row.sync_content_hash,
      updatedAt: row.updated_at,
    });
    const lifecycle =
      row.lifecycle_status === 'trashed'
        ? LifecycleState.trashed(row.deleted_at || row.updated_at, row.trash_batch_id || '')
        : LifecycleState.active();

    let titleSource: ConversationTitleSource | undefined;
    try {
      const parsed = JSON.parse(row.context_bundle_json || '{}') as {
        titleSource?: unknown;
      };
      if (
        parsed.titleSource === 'default' ||
        parsed.titleSource === 'auto' ||
        parsed.titleSource === 'user'
      ) {
        titleSource = parsed.titleSource;
      }
    } catch {
      titleSource = undefined;
    }
    if (!titleSource) {
      titleSource = DEFAULT_CONVERSATION_TITLES.has(row.title.trim()) ? 'default' : 'user';
    }

    return Conversation.reconstitute({
      id: row.id,
      title: row.title,
      messages,
      stagedOperations,
      syncMetadata,
      lifecycle,
      titleSource,
    });
  }
}

export class SqliteSkillRepository implements ISkillRepository {
  constructor(private readonly connection: ISqliteConnection) {}

  public async save(skill: Skill, txId?: string | null): Promise<void> {
    const sql = `
      INSERT INTO skills (
        id, slug, name, description, manifest_json, enabled, is_builtin,
        lifecycle_status, deleted_at, trash_batch_id,
        sync_revision, sync_base_revision, sync_content_hash,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        slug = excluded.slug,
        name = excluded.name,
        description = excluded.description,
        manifest_json = excluded.manifest_json,
        enabled = excluded.enabled,
        is_builtin = excluded.is_builtin,
        lifecycle_status = excluded.lifecycle_status,
        deleted_at = excluded.deleted_at,
        trash_batch_id = excluded.trash_batch_id,
        sync_revision = excluded.sync_revision,
        sync_base_revision = excluded.sync_base_revision,
        sync_content_hash = excluded.sync_content_hash,
        updated_at = excluded.updated_at;
    `;

    const lifecycleStatus = skill.lifecycle.isActive() ? 'active' : 'trashed';
    const nowIso = skill.syncMetadata.updatedAt || new Date().toISOString();

    await this.connection.execute(
      sql,
      [
        skill.id,
        skill.slug,
        skill.name,
        skill.description,
        JSON.stringify(skill.manifest),
        skill.enabled ? 1 : 0,
        skill.isBuiltin ? 1 : 0,
        lifecycleStatus,
        skill.lifecycle.deletedAt,
        skill.lifecycle.trashBatchId,
        skill.syncMetadata.syncRevision,
        skill.syncMetadata.syncBaseRevision,
        skill.syncMetadata.syncContentHash,
        nowIso,
        nowIso,
      ],
      txId,
    );
  }

  public async findById(id: string, txId?: string | null): Promise<Skill | null> {
    const rows = await this.connection.query<SkillRow>(
      'SELECT * FROM skills WHERE id = ? LIMIT 1',
      [id],
      txId,
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async findBySlug(slug: string, txId?: string | null): Promise<Skill | null> {
    const rows = await this.connection.query<SkillRow>(
      'SELECT * FROM skills WHERE slug = ? LIMIT 1',
      [slug],
      txId,
    );
    if (rows.length === 0) return null;
    return this.mapRowToEntity(rows[0]);
  }

  public async listAll(txId?: string | null): Promise<Skill[]> {
    const rows = await this.connection.query<SkillRow>(
      'SELECT * FROM skills WHERE lifecycle_status = "active" ORDER BY name ASC',
      [],
      txId,
    );
    return rows.map((row) => this.mapRowToEntity(row));
  }

  public async delete(id: string, txId?: string | null): Promise<void> {
    await this.connection.execute('DELETE FROM skills WHERE id = ?', [id], txId);
  }

  private mapRowToEntity(row: SkillRow): Skill {
    const manifest = JSON.parse(row.manifest_json) as SkillManifest;
    const syncMetadata = new SyncMetadata({
      syncRevision: row.sync_revision,
      syncBaseRevision: row.sync_base_revision ?? '0',
      syncContentHash: row.sync_content_hash,
      updatedAt: row.updated_at,
    });
    const lifecycle =
      row.lifecycle_status === 'trashed'
        ? LifecycleState.trashed(row.deleted_at || row.updated_at, row.trash_batch_id || '')
        : LifecycleState.active();

    return Skill.reconstitute({
      id: row.id,
      slug: row.slug,
      name: row.name,
      description: row.description,
      manifest,
      isBuiltin: Boolean(row.is_builtin),
      syncMetadata,
      lifecycle,
      enabled: Boolean(row.enabled),
    });
  }
}
