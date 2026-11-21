import React, { useEffect, useMemo, useState } from 'react';
import { DocumentChunk, StudyMaterial } from '../../domain/rag/StudyMaterialModels';

export interface RagChunksViewerModalProps {
  material: StudyMaterial | null;
  chunks: ReadonlyArray<DocumentChunk>;
  isLoading: boolean;
  error: string | null;
  onClose: () => void;
  initialPageSize?: number;
}

const DEFAULT_PAGE_SIZE = 50;

export function filterMaterialChunks(
  chunks: ReadonlyArray<DocumentChunk>,
  query: string,
): DocumentChunk[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [...chunks];
  }
  return chunks.filter(
    (chunk) =>
      chunk.contentText.toLowerCase().includes(normalized) ||
      chunk.headingPath.toLowerCase().includes(normalized),
  );
}

export const RagChunksViewerModal: React.FC<RagChunksViewerModalProps> = ({
  material,
  chunks,
  isLoading,
  error,
  onClose,
  initialPageSize = DEFAULT_PAGE_SIZE,
}) => {
  const pageSize = Math.max(1, initialPageSize);
  const [filterQuery, setFilterQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(pageSize);

  useEffect(() => {
    setFilterQuery('');
    setVisibleCount(pageSize);
  }, [material?.id, pageSize]);

  useEffect(() => {
    if (!material) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    globalThis.addEventListener?.('keydown', handleKeyDown);
    return () => {
      globalThis.removeEventListener?.('keydown', handleKeyDown);
    };
  }, [material, onClose]);

  const totalChars = useMemo(
    () => chunks.reduce((sum, chunk) => sum + chunk.contentText.length, 0),
    [chunks],
  );

  const filteredChunks = useMemo(
    () => filterMaterialChunks(chunks, filterQuery),
    [chunks, filterQuery],
  );

  if (!material) {
    return null;
  }

  const displayedChunks = filteredChunks.slice(0, visibleCount);
  const remainingCount = Math.max(0, filteredChunks.length - displayedChunks.length);
  const hasFilterQuery = filterQuery.trim().length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)' }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rag-chunks-modal-title"
        className="w-full max-w-4xl max-h-[85vh] rounded-xl border shadow-xl flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--bg-surface)',
          color: 'var(--text-primary)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Header */}
        <header
          className="px-5 py-4 border-b flex items-start justify-between gap-4"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="rag-chunks-modal-title" className="text-base font-bold truncate">
                {material.title}
              </h2>
              <span
                className="px-2 py-0.5 rounded text-[10px] font-mono uppercase border"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {material.format.toUpperCase()}
              </span>
            </div>
            <p className="text-xs opacity-75">
              <span>{chunks.length} chunks</span>
              {' · '}
              <span>{totalChars} caracteres extraídos</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md border text-xs font-semibold cursor-pointer shrink-0"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            Fechar
          </button>
        </header>

        {/* Filter bar */}
        <div
          className="px-5 py-3 border-b flex items-center gap-3"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <input
            type="search"
            aria-label="Filtrar nos chunks deste material"
            placeholder="Filtrar nos chunks deste material..."
            value={filterQuery}
            onChange={(event) => {
              setFilterQuery(event.target.value);
              setVisibleCount(pageSize);
            }}
            className="flex-1 px-3 py-2 rounded-md border text-sm"
            style={{
              backgroundColor: 'var(--bg-surface)',
              color: 'var(--text-primary)',
              borderColor: 'var(--border-subtle)',
            }}
          />
          {hasFilterQuery && (
            <span className="text-xs opacity-75 shrink-0">
              {filteredChunks.length} de {chunks.length}
            </span>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {isLoading ? (
            <p role="status" className="text-sm opacity-75 py-8 text-center">
              Carregando chunks...
            </p>
          ) : error ? (
            <p
              role="alert"
              className="text-sm px-4 py-3 rounded-lg border"
              style={{ borderColor: 'var(--status-danger)', color: 'var(--status-danger)' }}
            >
              {error}
            </p>
          ) : chunks.length === 0 ? (
            <p className="text-sm opacity-75 py-8 text-center">
              Nenhum chunk encontrado para este material.
            </p>
          ) : filteredChunks.length === 0 ? (
            <p className="text-sm opacity-75 py-8 text-center">
              Nenhum chunk corresponde ao filtro "{filterQuery.trim()}".
            </p>
          ) : (
            displayedChunks.map((chunk) => (
              <article
                key={chunk.id}
                className="p-4 rounded-lg border space-y-2"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="px-2 py-0.5 rounded font-mono font-semibold"
                      style={{
                        backgroundColor: 'var(--accent-primary)',
                        color: 'var(--accent-primary-fg)',
                      }}
                    >
                      #{chunk.chunkIndex + 1}
                    </span>
                    <span className="font-semibold">{chunk.headingPath}</span>
                    {chunk.pageNumber !== null && (
                      <span
                        className="px-2 py-0.5 rounded border text-[11px]"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        Página {chunk.pageNumber}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] opacity-70 font-mono">
                    {chunk.contentText.length} caracteres
                  </span>
                </div>
                <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                  {chunk.contentText}
                </p>
              </article>
            ))
          )}
        </div>

        {/* Pagination footer */}
        {!isLoading && !error && remainingCount > 0 && (
          <footer
            className="px-5 py-3 border-t flex items-center justify-between gap-3 flex-wrap"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span className="text-xs opacity-75">
              Exibindo {displayedChunks.length} de {filteredChunks.length} chunks
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + pageSize)}
                className="px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-primary-fg)',
                }}
              >
                Carregar mais (+{Math.min(pageSize, remainingCount)})
              </button>
              <button
                type="button"
                onClick={() => setVisibleCount(filteredChunks.length)}
                className="px-3 py-1.5 rounded-md border text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                Mostrar todos
              </button>
            </div>
          </footer>
        )}
      </div>
    </div>
  );
};
