const CHECKPOINT_VERSION = 1;
const CHECKPOINT_PREFIX = 'drawaspell.avatar-quest.checkpoint.';
const LEVEL_THRESHOLDS = [0, 5, 15, 30, 50];
const RAT_REPORT_ESSENCE = 2;

export const AVATAR_QUEST_START = { x: 0, y: 9 } as const;
export const AVATAR_QUEST_RATS_TILE = { x: 1, y: 9 } as const;
export const AVATAR_QUEST_BEACON = { x: 1, y: 8 } as const;
export const AVATAR_QUEST_RAT_ENCOUNTER_ID = 'humble-village:granary-rats';
export const AVATAR_QUEST_RAT_GOALS = ['granary', 'cemetery', 'sewer', 'plague'] as const;
export const AVATAR_QUEST_RAT_ARC = [...AVATAR_QUEST_RAT_GOALS, 'piper', 'ratKing', 'interrogator'] as const;
export const AVATAR_QUEST_RAT_QUESTS = {
  granary: {
    title: 'Rats at Humble Village',
    enemyName: 'Granary Rats',
    encounterId: AVATAR_QUEST_RAT_ENCOUNTER_ID,
    rewardEssence: RAT_REPORT_ESSENCE,
    requires: [],
  },
  cemetery: {
    title: 'Cemetery Rats',
    enemyName: 'Cemetery Rats',
    encounterId: 'humble-village:cemetery-rats',
    rewardEssence: RAT_REPORT_ESSENCE,
    requires: ['granary'],
  },
  sewer: {
    title: 'Sewer Rats',
    enemyName: 'Sewer Rats',
    encounterId: 'humble-village:sewer-rats',
    rewardEssence: RAT_REPORT_ESSENCE,
    requires: ['granary'],
  },
  plague: {
    title: 'Plague Rat',
    enemyName: 'Plague Rat',
    encounterId: 'humble-village:plague-rat',
    rewardEssence: RAT_REPORT_ESSENCE,
    requires: ['granary'],
  },
  piper: {
    title: 'The Pied Piper',
    enemyName: 'Pied Piper of Hameln',
    encounterId: 'humble-village:pied-piper',
    rewardEssence: RAT_REPORT_ESSENCE,
    requires: AVATAR_QUEST_RAT_GOALS,
  },
  ratKing: {
    title: 'The Rat King',
    enemyName: 'Rat King',
    encounterId: 'humble-village:rat-king',
    rewardEssence: RAT_REPORT_ESSENCE,
    requires: ['piper'],
  },
  interrogator: {
    title: 'The Interrogator',
    enemyName: 'Interrogator',
    encounterId: 'humble-village:interrogator',
    rewardEssence: RAT_REPORT_ESSENCE,
    requires: ['ratKing'],
  },
} as const;

export const AVATAR_QUEST_SIDE_QUESTS = {
  birdNuisance: {
    title: 'Bird Nuisance',
    enemyName: 'Blood Ravens',
    encounterId: 'windmill:blood-ravens',
    rewardEssence: 3,
    requires: ['interrogator'],
  },
} as const;

export const AVATAR_QUEST_QUESTS = { ...AVATAR_QUEST_RAT_QUESTS, ...AVATAR_QUEST_SIDE_QUESTS } as const;
export type AvatarQuestRatQuestId = typeof AVATAR_QUEST_RAT_ARC[number];
type AvatarQuestSideQuestId = keyof typeof AVATAR_QUEST_SIDE_QUESTS;
export type AvatarQuestId = keyof typeof AVATAR_QUEST_QUESTS;
export const AVATAR_QUEST_IDS = Object.keys(AVATAR_QUEST_QUESTS) as AvatarQuestId[];
type AvatarQuestStatus = 'locked' | 'offered' | 'active' | 'ready' | 'complete';
type SavedSideQuestStage = 'active' | 'complete';

type OpeningQuestProgress = {
  essence: number;
  visitedTiles: string[];
  defeatedMinionIds: string[];
  ratObjectiveCompleted: boolean;
};

export type AvatarQuestProgress = OpeningQuestProgress & {
  acceptedRatQuests: AvatarQuestRatQuestId[];
  completedRatQuests: AvatarQuestRatQuestId[];
  defeatedAvatarIds?: string[];
  grandmasterRewardClaimed?: boolean;
  sideQuestStages?: Partial<Record<AvatarQuestSideQuestId, SavedSideQuestStage>>;
};

const tileKey = (x: number, y: number, zone = 'starter-realm'): string => `${zone}:${x},${y}`;

export function createAvatarQuestProgress(start: { x: number; y: number } = AVATAR_QUEST_START): AvatarQuestProgress {
  return {
    essence: 0,
    visitedTiles: [tileKey(start.x, start.y)],
    defeatedMinionIds: [],
    ratObjectiveCompleted: false,
    acceptedRatQuests: [],
    completedRatQuests: [],
  };
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(entry => typeof entry === 'string' && entry.length > 0);
}

function isOpeningQuestProgress(value: unknown): value is OpeningQuestProgress {
  if (!value || typeof value !== 'object') return false;
  const progress = value as Partial<OpeningQuestProgress>;
  return typeof progress.essence === 'number' && Number.isSafeInteger(progress.essence) && progress.essence >= 0 &&
    isStringList(progress.visitedTiles) && isStringList(progress.defeatedMinionIds) &&
    typeof progress.ratObjectiveCompleted === 'boolean';
}

function isRatQuestList(value: unknown): value is AvatarQuestRatQuestId[] {
  return isStringList(value) && new Set(value).size === value.length &&
    value.every(id => Object.prototype.hasOwnProperty.call(AVATAR_QUEST_RAT_QUESTS, id));
}

function isSideQuestId(id: string): id is AvatarQuestSideQuestId {
  return Object.prototype.hasOwnProperty.call(AVATAR_QUEST_SIDE_QUESTS, id);
}

function isSideQuestStages(value: unknown): boolean {
  return value === undefined || !!value && typeof value === 'object' && !Array.isArray(value) &&
    Object.entries(value).every(([id, stage]) => isSideQuestId(id) && (stage === 'active' || stage === 'complete'));
}

export function isAvatarQuestProgress(value: unknown): value is AvatarQuestProgress {
  if (!isOpeningQuestProgress(value)) return false;
  const { acceptedRatQuests, completedRatQuests, defeatedAvatarIds, grandmasterRewardClaimed, sideQuestStages } = value as Partial<AvatarQuestProgress>;
  return isRatQuestList(acceptedRatQuests) && isRatQuestList(completedRatQuests) &&
    completedRatQuests.every(id => acceptedRatQuests.includes(id)) &&
    completedRatQuests.includes('granary') === value.ratObjectiveCompleted &&
    (defeatedAvatarIds === undefined || isStringList(defeatedAvatarIds)) &&
    (grandmasterRewardClaimed === undefined || typeof grandmasterRewardClaimed === 'boolean') && isSideQuestStages(sideQuestStages);
}

// The original opening put Granary Rats into every player's journal at spawn.
// Keep that quest accepted and preserve its turn-in and reward on old saves.
export function migrateAvatarQuestProgress(value: unknown): AvatarQuestProgress | null {
  if (isAvatarQuestProgress(value)) return value;
  if (!isOpeningQuestProgress(value) || 'acceptedRatQuests' in value || 'completedRatQuests' in value) return null;
  const migrated: AvatarQuestProgress = {
    ...value,
    acceptedRatQuests: ['granary'],
    completedRatQuests: value.ratObjectiveCompleted ? ['granary'] : [],
  };
  return isAvatarQuestProgress(migrated) ? migrated : null;
}

export function getAvatarQuestLevel(essence: number): number {
  return Math.max(1, LEVEL_THRESHOLDS.filter(threshold => essence >= threshold).length);
}

export function getNextAvatarQuestLevelThreshold(essence: number): number | undefined {
  return LEVEL_THRESHOLDS[getAvatarQuestLevel(essence)];
}

export function hasVisitedAvatarQuestTile(progress: AvatarQuestProgress, x: number, y: number, zone?: string): boolean {
  return progress.visitedTiles.includes(tileKey(x, y, zone));
}

// Call only for an Avatar entering by play. Revealing a tile or reviving does not earn Essence.
export function visitAvatarQuestTile(progress: AvatarQuestProgress, x: number, y: number, zone?: string): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 ||
      hasVisitedAvatarQuestTile(progress, x, y, zone)) return false;
  progress.visitedTiles.push(tileKey(x, y, zone));
  progress.essence += 1;
  return true;
}

export function hasAvatarQuestEncounterDefeat(progress: AvatarQuestProgress, enemyId: string): boolean {
  return progress.defeatedMinionIds.includes(enemyId) || !!progress.defeatedAvatarIds?.includes(enemyId);
}

function recordAvatarQuestDefeat(
  progress: AvatarQuestProgress, enemyId: string, essence: number, kind: 'minion' | 'avatar',
): boolean {
  if (!enemyId || hasAvatarQuestEncounterDefeat(progress, enemyId)) return false;
  if (!Number.isSafeInteger(essence) || essence < 0) return false;
  const defeats = kind === 'minion' ? progress.defeatedMinionIds : (progress.defeatedAvatarIds ??= []);
  defeats.push(enemyId);
  progress.essence += essence;
  return true;
}

// A missing printed cost means a standalone token. A printed zero still counts as zero.
export function recordAvatarQuestMinionDefeat(
  progress: AvatarQuestProgress, enemyId: string, printedMana: number | null,
): boolean {
  return recordAvatarQuestDefeat(progress, enemyId, printedMana ?? 1, 'minion');
}

export function recordAvatarQuestAvatarDefeat(
  progress: AvatarQuestProgress, enemyId: string, essence: number,
): boolean {
  return recordAvatarQuestDefeat(progress, enemyId, essence, 'avatar');
}

function savedAvatarQuestStage(progress: AvatarQuestProgress, id: AvatarQuestId): SavedSideQuestStage | undefined {
  if (isSideQuestId(id)) return progress.sideQuestStages?.[id];
  if (progress.completedRatQuests.includes(id)) return 'complete';
  if (progress.acceptedRatQuests.includes(id)) return 'active';
}

export function getAvatarQuestStatus(progress: AvatarQuestProgress, id: AvatarQuestId): AvatarQuestStatus {
  const savedStage = savedAvatarQuestStage(progress, id);
  if (savedStage === 'complete') return 'complete';
  const quest = AVATAR_QUEST_QUESTS[id];
  if (quest.requires.some(prerequisite => savedAvatarQuestStage(progress, prerequisite) !== 'complete')) return 'locked';
  if (savedStage !== 'active') return 'offered';
  const defeated = hasAvatarQuestEncounterDefeat(progress, quest.encounterId);
  const beaconVisited = id !== 'granary' || hasVisitedAvatarQuestTile(progress, AVATAR_QUEST_BEACON.x, AVATAR_QUEST_BEACON.y);
  return defeated && beaconVisited ? 'ready' : 'active';
}

export function acceptAvatarQuest(progress: AvatarQuestProgress, id: AvatarQuestId): boolean {
  if (getAvatarQuestStatus(progress, id) !== 'offered') return false;
  if (isSideQuestId(id)) (progress.sideQuestStages ??= {})[id] = 'active';
  else progress.acceptedRatQuests.push(id);
  return true;
}

// Settle with any card reward in the same resolved action and save them together.
export function completeAvatarQuest(progress: AvatarQuestProgress, id: AvatarQuestId): boolean {
  if (getAvatarQuestStatus(progress, id) !== 'ready') return false;
  if (isSideQuestId(id)) (progress.sideQuestStages ??= {})[id] = 'complete';
  else progress.completedRatQuests.push(id);
  if (id === 'granary') progress.ratObjectiveCompleted = true;
  progress.essence += AVATAR_QUEST_QUESTS[id].rewardEssence;
  return true;
}

export {
  acceptAvatarQuest as acceptAvatarQuestRatQuest,
  completeAvatarQuest as completeAvatarQuestRatQuest,
  getAvatarQuestStatus as getAvatarQuestRatQuestStatus,
};

export function canCompleteAvatarQuestRatObjective(progress: AvatarQuestProgress): boolean {
  return getAvatarQuestStatus(progress, 'granary') === 'ready';
}

export function completeAvatarQuestRatObjective(progress: AvatarQuestProgress): boolean {
  return completeAvatarQuest(progress, 'granary');
}

type QuestStorage = Pick<Storage, 'getItem' | 'setItem'>;
type ProfileScope = string | null | undefined;

function checkpointKey(profileScope: ProfileScope): string {
  const scope = profileScope?.trim();
  return CHECKPOINT_PREFIX + (scope ? `profile.${encodeURIComponent(scope)}` : 'device');
}

type CheckpointValue = null | boolean | number | string | { ref: number } |
  { scalar: 'undefined' | 'NaN' | '+Infinity' | '-Infinity' };
type CheckpointNode =
  | { kind: 'array'; values: CheckpointValue[] }
  | { kind: 'object'; entries: [string, CheckpointValue][] }
  | { kind: 'map'; entries: [CheckpointValue, CheckpointValue][] }
  | { kind: 'set'; values: CheckpointValue[] };
type StoredCheckpoint = {
  version: typeof CHECKPOINT_VERSION;
  root: CheckpointValue;
  nodes: CheckpointNode[];
};

// The game shares live Avatar and Artifact objects across its board and player stores.
// Keep those references and the engine's Map/Set state when saving to localStorage.
function encodeCheckpoint(checkpoint: object): StoredCheckpoint {
  const nodes: CheckpointNode[] = [];
  const refs = new Map<object, number>();
  function encode(value: unknown): CheckpointValue {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
    if (value === undefined) return { scalar: 'undefined' };
    if (typeof value === 'number') {
      if (Number.isFinite(value)) return value;
      if (Number.isNaN(value)) return { scalar: 'NaN' };
      return { scalar: value > 0 ? '+Infinity' : '-Infinity' };
    }
    if (typeof value !== 'object') throw new Error('Unsupported checkpoint value');
    const existingRef = refs.get(value);
    if (existingRef !== undefined) return { ref: existingRef };
    const ref = refs.size;
    refs.set(value, ref);
    if (Array.isArray(value)) nodes[ref] = { kind: 'array', values: Array.from(value, encode) };
    else if (value instanceof Map) nodes[ref] = { kind: 'map', entries: Array.from(value, ([key, entry]) => [encode(key), encode(entry)]) };
    else if (value instanceof Set) nodes[ref] = { kind: 'set', values: Array.from(value, encode) };
    else nodes[ref] = { kind: 'object', entries: Object.entries(value).map(([key, entry]) => [key, encode(entry)]) };
    return { ref };
  }
  return { version: CHECKPOINT_VERSION, root: encode(checkpoint), nodes };
}

function decodeCheckpoint(stored: StoredCheckpoint): unknown {
  const values = stored.nodes.map(node => {
    switch (node.kind) {
      case 'array': return [] as unknown[];
      case 'object': return {} as Record<string, unknown>;
      case 'map': return new Map<unknown, unknown>();
      case 'set': return new Set<unknown>();
      default: throw new Error('Invalid checkpoint node');
    }
  });
  function decode(value: CheckpointValue): unknown {
    if (value === null || typeof value !== 'object') return value;
    if ('ref' in value && Number.isInteger(value.ref) && value.ref >= 0 && value.ref < values.length) {
      return values[value.ref];
    }
    if ('scalar' in value) {
      switch (value.scalar) {
        case 'undefined': return undefined;
        case 'NaN': return NaN;
        case '+Infinity': return Infinity;
        case '-Infinity': return -Infinity;
      }
    }
    throw new Error('Invalid checkpoint value');
  }
  stored.nodes.forEach((node, index) => {
    const target = values[index];
    switch (node.kind) {
      case 'array': {
        const array = target as unknown[];
        for (const value of node.values) array.push(decode(value));
        break;
      }
      case 'object':
        for (const [key, entry] of node.entries) {
          Object.defineProperty(target, key, { value: decode(entry), writable: true, enumerable: true, configurable: true });
        }
        break;
      case 'map': {
        const map = target as Map<unknown, unknown>;
        for (const [key, entry] of node.entries) map.set(decode(key), decode(entry));
        break;
      }
      case 'set': {
        const set = target as Set<unknown>;
        for (const value of node.values) set.add(decode(value));
        break;
      }
    }
  });
  return decode(stored.root);
}

export function loadAvatarQuestCheckpoint<T extends object>(
  profileScope?: ProfileScope,
  storage?: QuestStorage,
  validate?: (value: unknown) => value is T,
): T | null {
  try {
    const target = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    const raw = target?.getItem(checkpointKey(profileScope));
    if (!raw) return null;
    const stored = JSON.parse(raw) as StoredCheckpoint | null;
    if (stored?.version !== CHECKPOINT_VERSION || !Array.isArray(stored.nodes)) return null;
    const checkpoint = decodeCheckpoint(stored);
    if (!checkpoint || typeof checkpoint !== 'object' || (validate && !validate(checkpoint))) return null;
    return checkpoint as T;
  } catch {
    return null;
  }
}

export function saveAvatarQuestCheckpoint<T extends object>(
  profileScope: ProfileScope, checkpoint: T, storage?: QuestStorage,
): boolean {
  try {
    const target = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!target) return false;
    target.setItem(checkpointKey(profileScope), JSON.stringify(encodeCheckpoint(checkpoint)));
    return true;
  } catch {
    return false;
  }
}
