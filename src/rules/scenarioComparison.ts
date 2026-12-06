import type { Game, Site, Unit } from '../App';

const playerIds = [1, 2] as const;
const seat = (pid: number | null | undefined): string => pid == null ? 'uncontrolled' : `P${pid}`;
const result = (winner: Game['winner']): string =>
  winner === 'draw' ? 'Draw' : winner == null ? 'In progress' : `P${winner} wins`;

function tile(x: number, y: number, width: number): string {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) return 'off the board';
  return `Tile ${y * width + x + 1}`;
}

function siteLabel(site: Site | null | undefined): string {
  if (!site) return 'Void';
  if (site.rubble) return 'Rubble';
  const flooded = site.floodedByPid != null || !!Object.keys(site.avatarFloodSources ?? {}).length;
  const terrain = flooded ? ', flooded' : site.isWater ? ', water' : '';
  const trap = site.trap ? (site.trap.faceDown ? ', Trap face down' : ', Trap face up') : '';
  return `${site.name} (${seat(site.controller)}${terrain}${trap})`;
}

function boardUnits(game: Game): Map<string, Unit> {
  const units = new Map<string, Unit>();
  for (const row of game.board ?? []) {
    for (const cell of row ?? []) {
      for (const unit of cell?.units ?? []) {
        if (unit?.id && !units.has(unit.id)) units.set(unit.id, unit);
      }
    }
  }
  return units;
}

function knownOwner(unit: Unit): number | undefined {
  const info = unit as Unit & { _ownerPid?: number; _srcCard?: { _ownerPid?: number } };
  return info._ownerPid ?? info._srcCard?._ownerPid;
}

function location(unit: Unit, width: number): string {
  return `${tile(unit.x, unit.y, width)}, ${unit.region}`;
}

function multiTileLocations(unit: Unit): Set<string> {
  const info = unit as Unit & { _multiTileLocations?: ReadonlyArray<Pick<Unit, 'x' | 'y' | 'region'>> };
  return new Set(Array.isArray(info._multiTileLocations)
    ? info._multiTileLocations.filter(Boolean).map(pos => `${pos.x}:${pos.y}:${pos.region}`)
    : []);
}

export type ScenarioUnitStatus = { power: number; airborne: boolean; disabled: boolean };

/** Compare settled snapshots. Callers may supply a read-only description of effective stats. */
export function compareScenarioStates(
  before: Game, after: Game, statusOf?: (state: Game, unit: Unit) => ScenarioUnitStatus,
): string[] {
  const changes: string[] = [];
  if (before.turnNumber !== after.turnNumber || before.turn !== after.turn || before.phase !== after.phase) {
    changes.push(`Turn: ${before.turnNumber} · P${before.turn} · ${before.phase} → ${after.turnNumber} · P${after.turn} · ${after.phase}.`);
  }
  const oldResult = result(before.winner);
  const newResult = result(after.winner);
  if (oldResult !== newResult) changes.push(`Result: ${oldResult} → ${newResult}.`);
  if (before.width !== after.width || before.height !== after.height) {
    changes.push(`Board size: ${before.width}×${before.height} → ${after.width}×${after.height}.`);
  }

  const addChange = (label: string, from: number | undefined, to: number | undefined) => {
    if (from !== to) changes.push(`${label}: ${from ?? '—'} → ${to ?? '—'}.`);
  };
  for (const pid of playerIds) {
    const oldAvatar = before.avatars?.[pid];
    const newAvatar = after.avatars?.[pid];
    addChange(`P${pid} life`, oldAvatar?.life, newAvatar?.life);
    addChange(`P${pid} mana`, before.mana?.[pid], after.mana?.[pid]);
    if (!!oldAvatar?.deathsDoor !== !!newAvatar?.deathsDoor) {
      changes.push(`P${pid} ${newAvatar?.deathsDoor ? 'entered' : 'left'} Death’s Door.`);
    }
  }

  const oldBoard = before.board ?? [];
  const newBoard = after.board ?? [];
  for (let y = 0; y < Math.max(oldBoard.length, newBoard.length); y += 1) {
    const oldRow = oldBoard[y] ?? [];
    const newRow = newBoard[y] ?? [];
    for (let x = 0; x < Math.max(oldRow.length, newRow.length); x += 1) {
      const oldSite = oldRow[x]?.site;
      const newSite = newRow[x]?.site;
      const from = siteLabel(oldSite);
      const to = siteLabel(newSite);
      const place = tile(x, y, newRow[x] ? after.width : before.width);
      if (from !== to) changes.push(`${place} site: ${from} → ${to}.`);
      else if (oldSite && newSite && oldSite.id !== newSite.id) {
        changes.push(`${place}: ${newSite.name} was replaced by another copy.`);
      }
    }
  }

  const oldUnits = boardUnits(before);
  const newUnits = boardUnits(after);
  for (const id of new Set([...oldUnits.keys(), ...newUnits.keys()])) {
    const from = oldUnits.get(id);
    const to = newUnits.get(id);
    if (!from && to) {
      changes.push(`${to.name} entered at ${location(to, after.width)} (${seat(to.player)}).`);
      continue;
    }
    if (from && !to) {
      changes.push(`${from.name} left ${location(from, before.width)} (${seat(from.player)}).`);
      continue;
    }
    if (!from || !to) continue;

    const details: string[] = [];
    if (from.name !== to.name) details.push(`became ${to.name}`);
    if (from.x !== to.x || from.y !== to.y || from.region !== to.region) {
      details.push(`${location(from, before.width)} → ${location(to, after.width)}`);
    }
    const oldLocations = multiTileLocations(from);
    const newLocations = multiTileLocations(to);
    if (oldLocations.size || newLocations.size) {
      const gained = [...newLocations].filter(pos => !oldLocations.has(pos)).length;
      const lost = [...oldLocations].filter(pos => !newLocations.has(pos)).length;
      if (gained || lost) details.push(`occupied locations +${gained} / −${lost}`);
    }
    if (from.player !== to.player) details.push(`control ${seat(from.player)} → ${seat(to.player)}`);
    const oldOwner = knownOwner(from);
    const newOwner = knownOwner(to);
    if (oldOwner != null && newOwner != null && oldOwner !== newOwner) {
      details.push(`owner ${seat(oldOwner)} → ${seat(newOwner)}`);
    }
    if (from.tapped !== to.tapped) details.push(to.tapped ? 'tapped' : 'untapped');
    if (from.kind === 'Token' && to.kind === 'Token' && (from.damage ?? 0) !== (to.damage ?? 0)) {
      details.push(`damage ${from.damage ?? 0} → ${to.damage ?? 0}`);
    }
    if (statusOf) {
      const oldStatus = statusOf(before, from);
      const newStatus = statusOf(after, to);
      if (oldStatus.power !== newStatus.power) details.push(`power ${oldStatus.power} → ${newStatus.power}`);
      if (oldStatus.airborne !== newStatus.airborne) details.push(newStatus.airborne ? 'gained Airborne' : 'lost Airborne');
      if (oldStatus.disabled !== newStatus.disabled) details.push(newStatus.disabled ? 'became disabled' : 'is no longer disabled');
    }
    if (details.length) changes.push(`${from.name}: ${details.join('; ')}.`);
  }

  for (const pid of playerIds) {
    const handCount = (g: Game) => (g.handAtlas?.[pid]?.length ?? 0) + (g.handSpells?.[pid]?.length ?? 0);
    addChange(`P${pid} hand count`, handCount(before), handCount(after));
    addChange(`P${pid} cemetery count`, before.cemetery?.[pid]?.length ?? 0, after.cemetery?.[pid]?.length ?? 0);
    addChange(`P${pid} banished count`, before.banished?.[pid]?.length ?? 0, after.banished?.[pid]?.length ?? 0);
    addChange(`P${pid} Atlas count`, before.decks?.[pid]?.atlas?.length ?? 0, after.decks?.[pid]?.atlas?.length ?? 0);
    addChange(`P${pid} Spellbook count`, before.decks?.[pid]?.spellbook?.length ?? 0, after.decks?.[pid]?.spellbook?.length ?? 0);
    addChange(`P${pid} Collection count`, before.decks?.[pid]?.collection?.length ?? 0, after.decks?.[pid]?.collection?.length ?? 0);
  }
  return changes;
}

function prefixTable(pattern: readonly string[]): number[] {
  const table = new Array<number>(pattern.length).fill(0);
  for (let index = 1, prefix = 0; index < pattern.length; index += 1) {
    while (prefix && pattern[prefix] !== pattern[index]) prefix = table[prefix - 1];
    if (pattern[prefix] === pattern[index]) prefix += 1;
    table[index] = prefix;
  }
  return table;
}

function advanceMatch(
  pattern: readonly string[], table: readonly number[], prefix: number, entry: string,
): number {
  while (prefix && pattern[prefix] !== entry) prefix = table[prefix - 1];
  return pattern[prefix] === entry ? prefix + 1 : prefix;
}

/**
 * The game prepends log messages. Align the retained tail with the previous
 * head, then return new messages oldest first. If the original head is gone,
 * try aligning the retained tail anywhere in the old log before falling back
 * to the entire current window. Text-only logs cannot distinguish two fully
 * identical windows; use ordered overlap rather than deduplicating messages.
 */
export function scenarioLogSince(before: readonly string[], after: readonly string[]): string[] {
  if (after.length === 0) return [];
  const beforeTable = prefixTable(before);
  let retained = 0;
  for (const entry of after) retained = advanceMatch(before, beforeTable, retained, entry);
  if (retained) return after.slice(0, after.length - retained).reverse();

  const chronological = [...after].reverse();
  const afterTable = prefixTable(chronological);
  let previous = 0;
  for (let i = before.length - 1; i >= 0; i -= 1) {
    previous = advanceMatch(chronological, afterTable, previous, before[i]);
    retained = Math.max(retained, previous);
    if (retained === after.length) break;
  }
  return chronological.slice(retained);
}
