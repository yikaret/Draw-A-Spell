import type { GameWinner } from '../rules/gameOutcome';

const QUEST_SAVE_VERSION = 1;
const QUEST_STORAGE_PREFIX = 'drawaspell.quest.progress.v1.';

export const QUEST_LOOT_CHANCES = { Elite: 0.20, Unique: 0.35 } as const;

type QuestStorage = Pick<Storage, 'getItem' | 'setItem'>;
type QuestProfileScope = string | null | undefined;

export type QuestProgress = {
  version: typeof QUEST_SAVE_VERSION;
  completed: string[];
  collection: Record<string, number>;
  equippedCard: string | null;
  merchantUsed: boolean;
  identityUnlocked: boolean;
  identity: string | null;
  lastVictory: { encounterId: string; rewards: string[] } | null;
};

export type QuestRunState = {
  encounterId: string;
  checkedCardIds: string[];
  drops: string[];
};

type QuestLadderEntry = { id: string; reward: string };

export function createQuestProgress(): QuestProgress {
  return {
    version: QUEST_SAVE_VERSION,
    completed: [],
    collection: {},
    equippedCard: null,
    merchantUsed: false,
    identityUnlocked: false,
    identity: null,
    lastVictory: null,
  };
}

function questStorageKey(profileScope: QuestProfileScope): string {
  const scope = profileScope?.trim();
  return QUEST_STORAGE_PREFIX + (scope ? `profile.${encodeURIComponent(scope)}` : 'device');
}

function validNames(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(isName) : [];
}

function isName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.trim() === value;
}

function cardCopies(collection: QuestProgress['collection'], name: string): number {
  return Object.prototype.hasOwnProperty.call(collection, name) ? collection[name] : 0;
}

function parseQuestProgress(value: unknown): QuestProgress {
  if (typeof value !== 'object' || value === null) return createQuestProgress();
  const stored = value as Partial<QuestProgress>;
  if (stored.version !== QUEST_SAVE_VERSION) return createQuestProgress();

  const collection = Object.fromEntries(
    Object.entries(stored.collection ?? {}).filter(
      ([name, count]) => isName(name) && Number.isSafeInteger(count) && count > 0,
    ),
  );
  const completed = [...new Set(validNames(stored.completed))];
  const lastVictory = stored.lastVictory && completed.includes(stored.lastVictory.encounterId)
    ? { encounterId: stored.lastVictory.encounterId, rewards: validNames(stored.lastVictory.rewards) }
    : null;
  const identityUnlocked = stored.identityUnlocked === true && completed.length > 0;

  return {
    version: QUEST_SAVE_VERSION,
    completed,
    collection,
    equippedCard: isName(stored.equippedCard) && cardCopies(collection, stored.equippedCard) > 0
      ? stored.equippedCard
      : null,
    merchantUsed: stored.merchantUsed === true,
    identityUnlocked,
    identity: identityUnlocked && isName(stored.identity) ? stored.identity : null,
    lastVictory,
  };
}

// MANUAL GUIDE: Quest saves are separate from standard decks and keyed by a
// public profile ID (or the device's guest save). Never pass a recovery key.
export function loadQuestProgress(profileScope?: QuestProfileScope, storage?: QuestStorage): QuestProgress {
  try {
    const target = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    const saved = target?.getItem(questStorageKey(profileScope));
    return saved ? parseQuestProgress(JSON.parse(saved)) : createQuestProgress();
  } catch {
    return createQuestProgress();
  }
}

export function saveQuestProgress(profileScope: QuestProfileScope, progress: QuestProgress, storage?: QuestStorage): boolean {
  try {
    const target = storage ?? (typeof window === 'undefined' ? undefined : window.localStorage);
    if (!target) return false;
    target.setItem(questStorageKey(profileScope), JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

export function currentQuestEncounter<T extends { id: string }>(
  progress: QuestProgress,
  encounters: readonly T[],
): T | null {
  return encounters.find((encounter, index) => progress.completed[index] !== encounter.id) ?? null;
}

export function createQuestRun(encounterId: string): QuestRunState {
  return { encounterId, checkedCardIds: [], drops: [] };
}

// MANUAL GUIDE: Only call this for an enemy minion that really died. Supply
// the original physical card ID, not a token ID or a newly issued hand ID.
export function recordQuestMinionDefeat(
  run: QuestRunState,
  minion: { cardId: string; name: string; rarity?: string },
  rng: () => number = Math.random,
): boolean {
  const chance = minion.rarity?.toLowerCase() === 'elite'
    ? QUEST_LOOT_CHANCES.Elite
    : minion.rarity?.toLowerCase() === 'unique' ? QUEST_LOOT_CHANCES.Unique : 0;
  if (!chance || !isName(minion.cardId) || !isName(minion.name) || run.checkedCardIds.includes(minion.cardId)) return false;

  run.checkedCardIds.push(minion.cardId);
  const roll = rng();
  if (!Number.isFinite(roll) || roll < 0 || roll >= chance) return false;
  run.drops.push(minion.name);
  return true;
}

// MANUAL GUIDE: Loot is provisional until the player wins their current
// encounter. Clearing only the next rung keeps victory processing idempotent.
export function settleQuestEncounter(
  progress: QuestProgress,
  encounters: readonly QuestLadderEntry[],
  run: QuestRunState,
  winner: GameWinner | null,
): { progress: QuestProgress; awarded: string[]; advanced: boolean } {
  const nextIndex = encounters.findIndex((encounter, index) => progress.completed[index] !== encounter.id);
  const next = encounters[nextIndex];
  if (winner !== 1 || !next || next.id !== run.encounterId) {
    return { progress, awarded: [], advanced: false };
  }

  const awarded = [next.reward, ...run.drops].filter(isName);
  const collection = new Map(Object.entries(progress.collection));
  for (const name of awarded) collection.set(name, (collection.get(name) ?? 0) + 1);
  return {
    progress: {
      ...progress,
      completed: [...progress.completed.slice(0, nextIndex), next.id],
      collection: Object.fromEntries(collection),
      identityUnlocked: progress.identityUnlocked || nextIndex === encounters.length - 1,
      lastVictory: { encounterId: next.id, rewards: [...awarded] },
    },
    awarded,
    advanced: true,
  };
}

export function equipQuestCard(progress: QuestProgress, name: string | null): QuestProgress {
  if (name === progress.equippedCard || (name !== null && cardCopies(progress.collection, name) <= 0)) return progress;
  return { ...progress, equippedCard: name };
}

// MANUAL GUIDE: The quest merchant exchanges one earned copy for one
// stock card. It has no access to the main deck library or regular collection.
export function tradeQuestCard(
  progress: QuestProgress,
  offerName: string,
  receiveName: string,
  stock: readonly string[],
): QuestProgress {
  if (
    progress.merchantUsed || progress.completed.length === 0 ||
    !isName(offerName) || !isName(receiveName) ||
    offerName === receiveName || !stock.includes(receiveName)
  ) return progress;

  const offeredCopies = cardCopies(progress.collection, offerName);
  if (offeredCopies <= 0) return progress;
  const collection = new Map(Object.entries(progress.collection));
  if (offeredCopies > 1) collection.set(offerName, offeredCopies - 1);
  else collection.delete(offerName);
  collection.set(receiveName, (collection.get(receiveName) ?? 0) + 1);

  return {
    ...progress,
    collection: Object.fromEntries(collection),
    equippedCard: offeredCopies === 1 && progress.equippedCard === offerName ? null : progress.equippedCard,
    merchantUsed: true,
  };
}

export function chooseQuestIdentity(
  progress: QuestProgress,
  name: string,
  allowedNames: readonly string[],
): QuestProgress {
  if (!progress.identityUnlocked || !allowedNames.includes(name) || name === progress.identity) return progress;
  return { ...progress, identity: name };
}
