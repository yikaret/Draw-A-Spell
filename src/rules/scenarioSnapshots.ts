import type { Game, Unit } from '../App';

// Named local snapshots use JSON, while Retry can use structuredClone.
// Keep sets/maps used by rule effects instead of serializing them as {}.
export function judgeSnapshotReplacer(key: string, value: unknown): unknown {
  if (key === '_multiTileIndex') return undefined; // Derived from canonical board pieces below.
  if (value instanceof Set) return { _judgeSnapshotType: 'Set', items: [...value] };
  if (value instanceof Map) return { _judgeSnapshotType: 'Map', items: [...value] };
  return value;
}

export function judgeSnapshotReviver(_key: string, value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('_judgeSnapshotType' in value) ||
      !('items' in value) || !Array.isArray(value.items)) return value;
  if (value._judgeSnapshotType === 'Set') return new Set(value.items);
  if (value._judgeSnapshotType === 'Map') return new Map(value.items);
  return value;
}

/** Repair shared Avatar/oversized-piece/artifact references lost in JSON (also for older saves). */
export function restoreJudgeGameReferences(game: Game): Game {
  const units = new Map<string, Unit>(Object.values(game.avatars).map(avatar => [avatar.id, avatar]));
  const artifacts = new Map(game.artifacts.map(artifact => [artifact.id, artifact]));
  for (const cell of game.board.flat()) {
    cell.units = cell.units.map(unit => {
      const original = units.get(unit.id);
      if (original) return original;
      units.set(unit.id, unit);
      return unit;
    });
    cell.artifacts = cell.artifacts.map(artifact => artifacts.get(artifact.id) ?? artifact);
  }
  delete (game as Game & { _multiTileIndex?: unknown })._multiTileIndex;
  return game;
}
