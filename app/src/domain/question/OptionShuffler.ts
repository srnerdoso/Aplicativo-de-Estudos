import { createSeededRandom } from '../shared/SeededPrng';

export function buildAttemptOptionSeed(attemptId: string, questionId: string): string {
  return `${attemptId}:${questionId}`;
}

export function shuffleOptions(
  optionIds: ReadonlyArray<string>,
  pinned: ReadonlySet<string>,
  seed: string
): string[] {
  if (optionIds.length <= 1) {
    return [...optionIds];
  }

  const movableIndices: number[] = [];
  const movableIds: string[] = [];

  for (let i = 0; i < optionIds.length; i++) {
    const id = optionIds[i];
    if (!pinned.has(id)) {
      movableIndices.push(i);
      movableIds.push(id);
    }
  }

  if (movableIds.length <= 1) {
    return [...optionIds];
  }

  const rng = createSeededRandom(seed);
  for (let i = movableIds.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [movableIds[i], movableIds[j]] = [movableIds[j], movableIds[i]];
  }

  const result = [...optionIds];
  for (let i = 0; i < movableIndices.length; i++) {
    result[movableIndices[i]] = movableIds[i];
  }

  return result;
}

export function orderOptionsByIds<T extends { readonly id: string }>(
  options: ReadonlyArray<T>,
  orderedIds?: ReadonlyArray<string>
): T[] {
  if (!orderedIds || orderedIds.length !== options.length) {
    return [...options];
  }

  const byId = new Map<string, T>();
  for (const opt of options) {
    byId.set(opt.id, opt);
  }

  const ordered: T[] = [];
  const seen = new Set<string>();
  for (const id of orderedIds) {
    if (seen.has(id)) {
      return [...options];
    }
    const found = byId.get(id);
    if (!found) {
      return [...options];
    }
    seen.add(id);
    ordered.push(found);
  }

  return ordered;
}

export function createStandaloneOptionOrder(
  optionIds: ReadonlyArray<string>,
  pinned: ReadonlySet<string>,
  sessionSeed: string
): string[] {
  return shuffleOptions(optionIds, pinned, sessionSeed);
}
