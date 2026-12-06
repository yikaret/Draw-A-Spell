import { AVATAR_QUEST_LIMINAL_SITE_NAMES } from './liminalSites';

export type QuestPoint = { x: number; y: number };
export type QuestLocation = QuestPoint & { mapId: string };
export type QuestDraftTile = {
  site?: string;
  terrain?: { name: string; element?: 'Air' | 'Earth' | 'Fire' | 'Water'; description: string };
  enemies?: string[];
  loot?: string[];
};
export type QuestDraftMap = {
  id: string;
  name: string;
  width: number;
  height: number;
  start: QuestPoint;
  respawn: QuestPoint;
  tiles: Record<string, QuestDraftTile>;
};
export type QuestDraftEntrance = QuestPoint & { interiorId: string; requiresQuest?: string };
export type QuestDraftObjective = QuestLocation & { id: string; kind: 'visit' | 'defeat' | 'retrieve'; cardName?: string };
export type QuestDraftStep = {
  id: string;
  title: string;
  npc: string;
  giver: QuestLocation;
  offer: string;
  thanks: string;
  requires?: string;
  objectives: QuestDraftObjective[];
  rewardEssence: number;
  rewardCard?: string;
};
export type QuestProject = {
  version: 1;
  id: string;
  name: string;
  overworld: QuestDraftMap;
  interiors: QuestDraftMap[];
  entrances: QuestDraftEntrance[];
  quests: QuestDraftStep[];
};

const PROJECT_LIBRARY_KEY = 'drawaspell.avatar-quest.projects.v1';
const CARD_LOOT_KINDS = ['Unit', 'Spell', 'ArtifactCard', 'AuraCard'];
const IDENTIFIER = /^[a-z0-9][a-z0-9_-]*$/i;
const TILE_KEY = /^(0|[1-9]\d*),(0|[1-9]\d*)$/;
const ELEMENTS = ['Air', 'Earth', 'Fire', 'Water'];

export const QUEST_GENERIC_SITE_NAMES: readonly string[] = AVATAR_QUEST_LIMINAL_SITE_NAMES;
export const questTileKey = (x: number, y: number): string => `${x},${y}`;

export function newQuestProjectId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `quest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function createQuestDraftMap(id: string, name: string, width = 3, height = 3): QuestDraftMap {
  const start = { x: 0, y: height - 1 };
  return {
    id, name, width, height, start, respawn: { ...start },
    tiles: {
      [questTileKey(start.x, start.y)]: { site: 'Road' },
      [questTileKey(start.x + 1, start.y)]: { site: 'Road' },
      [questTileKey(start.x, start.y - 1)]: { site: 'Road' },
    },
  };
}

export function createQuestProject(): QuestProject {
  return {
    version: 1,
    id: newQuestProjectId(),
    name: 'My Quest',
    overworld: createQuestDraftMap('overworld', 'Overworld', 10, 10),
    interiors: [],
    entrances: [],
    quests: [],
  };
}

export function questProjectMap(project: QuestProject, mapId: string): QuestDraftMap | undefined {
  return mapId === project.overworld.id ? project.overworld : project.interiors.find(map => map.id === mapId);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value == null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null) &&
    !Object.keys(value).some(key => key === '__proto__' || key === 'constructor' || key === 'prototype');
}

function isIdentifier(value: unknown): value is string {
  return typeof value === 'string' && IDENTIFIER.test(value) && value !== 'constructor' && value !== 'prototype';
}

function optionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function optionalStringList(value: unknown): boolean {
  return value === undefined || Array.isArray(value) && value.every(name => typeof name === 'string');
}

function isPoint(value: unknown): value is QuestPoint {
  return isRecord(value) && Number.isSafeInteger(value.x) && Number.isSafeInteger(value.y);
}

function isLocation(value: unknown): value is QuestLocation {
  return isRecord(value) && isIdentifier(value.mapId) && isPoint(value);
}

function isTerrain(value: unknown): value is NonNullable<QuestDraftTile['terrain']> {
  return isRecord(value) && typeof value.name === 'string' && typeof value.description === 'string' &&
    (value.element === undefined || typeof value.element === 'string' && ELEMENTS.includes(value.element));
}

function isTile(value: unknown): value is QuestDraftTile {
  return isRecord(value) && optionalString(value.site) && (value.terrain === undefined || isTerrain(value.terrain)) &&
    optionalStringList(value.enemies) && optionalStringList(value.loot);
}

function isDimension(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 3 && value <= 10;
}

function isDraftMap(value: unknown): value is QuestDraftMap {
  return isRecord(value) && isIdentifier(value.id) && typeof value.name === 'string' &&
    isDimension(value.width) && isDimension(value.height) && isPoint(value.start) && isPoint(value.respawn) &&
    isRecord(value.tiles) && Object.entries(value.tiles).every(([key, tile]) => TILE_KEY.test(key) && isTile(tile));
}

function isEntrance(value: unknown): value is QuestDraftEntrance {
  return isRecord(value) && isIdentifier(value.interiorId) && optionalString(value.requiresQuest) && isPoint(value);
}

function isObjective(value: unknown): value is QuestDraftObjective {
  return isRecord(value) && isIdentifier(value.id) && optionalString(value.cardName) &&
    (value.kind === 'visit' || value.kind === 'defeat' || value.kind === 'retrieve') && isLocation(value);
}

function isQuestStep(value: unknown): value is QuestDraftStep {
  return isRecord(value) && isIdentifier(value.id) && typeof value.title === 'string' && typeof value.npc === 'string' &&
    typeof value.offer === 'string' && typeof value.thanks === 'string' && optionalString(value.requires) &&
    optionalString(value.rewardCard) && Number.isSafeInteger(value.rewardEssence) && isLocation(value.giver) &&
    Array.isArray(value.objectives) && value.objectives.every(isObjective);
}

function isQuestProject(value: unknown): value is QuestProject {
  return isRecord(value) && value.version === 1 && isIdentifier(value.id) && typeof value.name === 'string' &&
    isDraftMap(value.overworld) && value.overworld.id === 'overworld' &&
    Array.isArray(value.interiors) && value.interiors.every(isDraftMap) &&
    Array.isArray(value.entrances) && value.entrances.every(isEntrance) &&
    Array.isArray(value.quests) && value.quests.every(isQuestStep);
}

function inMap(map: QuestDraftMap, { x, y }: QuestPoint): boolean {
  return x >= 0 && x < map.width && y >= 0 && y < map.height;
}

const tileName = ({ x, y }: QuestPoint): string => `tile ${x + 1}, ${y + 1}`;

function hasSite(map: QuestDraftMap, point: QuestPoint): boolean {
  if (!inMap(map, point)) return false;
  const tile = map.tiles[questTileKey(point.x, point.y)];
  const name = tile?.terrain?.name ?? tile?.site;
  return !!name?.trim() && name.trim().toLowerCase() !== 'void';
}

function reachableFromStart(map: QuestDraftMap): Set<string> {
  const reached = new Set<string>();
  const queue = [map.start];
  for (const point of queue) {
    if (!hasSite(map, point)) continue;
    const key = questTileKey(point.x, point.y);
    if (reached.has(key)) continue;
    reached.add(key);
    const { x, y } = point;
    queue.push({ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 });
  }
  return reached;
}

function hasPrerequisiteCycle(prerequisites: ReadonlyMap<string, ReadonlySet<string>>): boolean {
  const waiting = new Map<string, number>();
  const successors = new Map<string, string[]>();
  const ready: string[] = [];
  for (const [quest, gates] of prerequisites) {
    const knownGates = [...gates].filter(gate => prerequisites.has(gate));
    waiting.set(quest, knownGates.length);
    if (!knownGates.length) ready.push(quest);
    for (const gate of knownGates) {
      const dependents = successors.get(gate) ?? [];
      dependents.push(quest);
      successors.set(gate, dependents);
    }
  }
  for (const quest of ready) {
    for (const dependent of successors.get(quest) ?? []) {
      const remaining = (waiting.get(dependent) ?? 0) - 1;
      waiting.set(dependent, remaining);
      if (!remaining) ready.push(dependent);
    }
  }
  return ready.length !== prerequisites.size;
}

export function validateQuestProject(project: unknown, catalog?: ReadonlyMap<string, string>): string[] {
  if (!isQuestProject(project)) return ['This file has an unsupported Quest format or invalid map data.'];
  const errors = new Set<string>();
  const cards = catalog && new Map([...catalog].map(([name, kind]) => [name.trim().toLowerCase(), kind]));
  const genericSites = new Set(QUEST_GENERIC_SITE_NAMES.map(name => name.toLowerCase()));
  const maps = new Map<string, QuestDraftMap>();
  const reachable = new Map<string, Set<string>>();
  const entranceByMap = new Map<string, QuestDraftEntrance>();
  const entranceTiles = new Set<string>();
  const questIds = new Set(project.quests.map(quest => quest.id));
  const prerequisites = new Map<string, ReadonlySet<string>>();

  function checkCard(name: string | undefined, kinds: readonly string[], label: string) {
    if (!name?.trim()) errors.add(`${label} needs a card.`);
    else if (cards && !kinds.includes(cards.get(name.trim().toLowerCase()) ?? '')) {
      errors.add(`${label} uses an unavailable or incompatible card (${name}).`);
    }
  }

  function checkPoint(map: QuestDraftMap, point: QuestPoint, label: string) {
    if (!hasSite(map, point)) errors.add(`${label} needs a site at ${tileName(point)} in ${map.name}.`);
    else if (reachable.get(map.id)?.size && !reachable.get(map.id)?.has(questTileKey(point.x, point.y))) {
      errors.add(`${label} at ${tileName(point)} in ${map.name} needs a path from the start.`);
    }
  }

  if (!project.name.trim()) errors.add('Give the project a name.');
  for (const map of [project.overworld, ...project.interiors]) {
    if (maps.has(map.id)) errors.add(`Map ID ${map.id} appears more than once.`);
    maps.set(map.id, map);
    reachable.set(map.id, reachableFromStart(map));
    if (!map.name.trim()) errors.add('Give every map a name.');
    for (const [role, point] of [['start', map.start], ['respawn', map.respawn]] as const) {
      const label = `${map.name || 'Map'} ${role}`;
      checkPoint(map, point, label);
      if (map.tiles[questTileKey(point.x, point.y)]?.enemies?.length) {
        errors.add(`${label} must be clear of starting enemies.`);
      }
    }
    for (const [key, tile] of Object.entries(map.tiles)) {
      const [x, y] = key.split(',').map(Number);
      const point = { x, y };
      const label = `${map.name || 'Map'} ${tileName(point)}`;
      if (!inMap(map, point)) {
        errors.add(`${label} is outside the map.`);
        continue;
      }
      if (tile.site?.trim() && tile.terrain) errors.add(`${label} has both a card site and custom terrain.`);
      if (tile.terrain) {
        const customName = tile.terrain.name.trim().toLowerCase();
        if (!hasSite(map, point)) errors.add(`${label} needs a name for its custom terrain.`);
        else if (customName === 'rubble' || cards?.get(customName) === 'Site') {
          errors.add(`${label} needs a custom terrain name different from ${tile.terrain.name}.`);
        }
      }
      if (tile.site?.trim() && tile.site.trim().toLowerCase() !== 'void' && !genericSites.has(tile.site.trim().toLowerCase())) {
        checkCard(tile.site, ['Site'], `${label} site`);
      }
      if (tile.enemies?.length || tile.loot?.length) checkPoint(map, point, `${label} encounter or loot`);
      for (const enemy of tile.enemies ?? []) checkCard(enemy, ['Unit', 'Avatar'], `${label} encounter`);
      for (const loot of tile.loot ?? []) checkCard(loot, CARD_LOOT_KINDS, `${label} loot`);
    }
  }

  for (const entrance of project.entrances) {
    const interior = maps.get(entrance.interiorId);
    const label = interior?.name ? `Entrance to ${interior.name}` : 'Interior entrance';
    if (!interior || interior.id === 'overworld') errors.add(`${label} needs an existing interior.`);
    if (entranceByMap.has(entrance.interiorId)) errors.add(`${label} has more than one overworld link.`);
    entranceByMap.set(entrance.interiorId, entrance);
    const key = questTileKey(entrance.x, entrance.y);
    if (entranceTiles.has(key)) errors.add(`Overworld ${tileName(entrance)} has more than one entrance.`);
    entranceTiles.add(key);
    checkPoint(project.overworld, entrance, label);
    if (entrance.requiresQuest && !questIds.has(entrance.requiresQuest)) errors.add(`${label} requires a quest that doesn’t exist.`);
  }
  for (const interior of project.interiors) {
    if (!entranceByMap.has(interior.id)) errors.add(`${interior.name || 'An interior'} needs an entrance on the overworld.`);
  }

  if (questIds.size !== project.quests.length) errors.add('Quest steps must have unique IDs.');
  for (const quest of project.quests) {
    const label = quest.title.trim() || 'An untitled quest';
    const gates = new Set<string>();
    const location = (point: QuestLocation, detail: string) => {
      const map = maps.get(point.mapId);
      if (!map) errors.add(`${detail} needs an existing map.`);
      else checkPoint(map, point, detail);
      const gate = entranceByMap.get(point.mapId)?.requiresQuest;
      if (gate) gates.add(gate);
    };
    if (!quest.title.trim()) errors.add('Give every quest step a title.');
    if (!quest.npc.trim()) errors.add(`${label} needs a quest giver.`);
    if (quest.rewardEssence < 0) errors.add(`${label} needs a non-negative Essence reward.`);
    if (quest.rewardCard?.trim()) checkCard(quest.rewardCard, [...CARD_LOOT_KINDS, 'Site'], `${label} reward`);
    if (quest.requires) {
      gates.add(quest.requires);
      if (!questIds.has(quest.requires)) errors.add(`${label} requires a quest that doesn’t exist.`);
    }
    location(quest.giver, `${label} quest giver`);
    if (!quest.objectives.length) errors.add(`${label} needs at least one objective.`);
    if (new Set(quest.objectives.map(objective => objective.id)).size !== quest.objectives.length) {
      errors.add(`${label} has duplicate objective IDs.`);
    }
    for (const [index, objective] of quest.objectives.entries()) {
      const detail = `${label} objective ${index + 1}`;
      location(objective, detail);
      if (objective.kind === 'defeat') checkCard(objective.cardName, ['Unit', 'Avatar'], detail);
      if (objective.kind === 'retrieve') checkCard(objective.cardName, CARD_LOOT_KINDS, detail);
    }
    prerequisites.set(quest.id, gates);
  }
  if (hasPrerequisiteCycle(prerequisites)) errors.add('Quest prerequisites and locked entrances form a loop.');
  return [...errors];
}

export function parseQuestProject(text: string): QuestProject | null {
  try {
    const value: unknown = JSON.parse(text);
    return isQuestProject(value) ? value : null;
  } catch {
    return null;
  }
}

type QuestProjectStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readQuestProjects(storage?: QuestProjectStorage): QuestProject[] {
  try {
    const target = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    const value: unknown = JSON.parse(target?.getItem(PROJECT_LIBRARY_KEY) ?? '[]');
    return Array.isArray(value) ? [...new Map(value.filter(isQuestProject).map(project => [project.id, project])).values()] : [];
  } catch {
    return [];
  }
}

export function saveQuestProjects(projects: readonly QuestProject[], storage?: QuestProjectStorage): boolean {
  if (!projects.every(isQuestProject) || new Set(projects.map(project => project.id)).size !== projects.length) return false;
  try {
    const target = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!target) return false;
    target.setItem(PROJECT_LIBRARY_KEY, JSON.stringify(projects));
    return true;
  } catch {
    return false;
  }
}
