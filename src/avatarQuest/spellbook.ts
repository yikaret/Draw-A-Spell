import type { Card } from '../App';
import { avatarQuestTownCardZone, transferAvatarQuestTownCard } from './townStorage';

export const AVATAR_QUEST_SPELLBOOK_LEVEL = 5;
export const AVATAR_QUEST_SPELLBOOK_CAPACITY = 10;

export type AvatarQuestSpellbookPiles = {
  handSpells: Card[];
  handAtlas: Card[];
  spellbook: Card[];
  legacyStorage: Card[];
};

export type PersonalSpellbookTransfer = {
  action: 'deposit' | 'withdraw' | 'recover';
  cardId: string;
};

export type GrandmasterRewardChoice = {
  exceptionalDeckId: string;
  ordinaryDeckIds: string[];
  ordinaryHandIds: string[];
};

type GrandmasterRewardOptions = {
  level: number;
  spellHandLimit: number;
  alreadyClaimed: boolean;
};

type GrandmasterRewardFailure = { ok: false; message: string };

export function avatarQuestSpellbookCapacity(level: number): number {
  return level >= AVATAR_QUEST_SPELLBOOK_LEVEL ? AVATAR_QUEST_SPELLBOOK_CAPACITY : 0;
}

export function avatarQuestCanStoreSpellbookCard(card: Card): boolean {
  return avatarQuestTownCardZone(card) === 'spells';
}

export function avatarQuestWizardRewardRarity(card: Card): 'ordinary' | 'exceptional' | null {
  if (!avatarQuestCanStoreSpellbookCard(card)) return null;
  const rarity = (card.rarity ?? 'Ordinary').trim().toLowerCase();
  return rarity === 'ordinary' || rarity === 'exceptional' ? rarity : null;
}

export function transferAvatarQuestSpellbookCard(
  piles: AvatarQuestSpellbookPiles,
  transfer: PersonalSpellbookTransfer,
  level: number,
  spellHandLimit: number,
): boolean {
  const { handAtlas, handSpells, legacyStorage, spellbook } = piles;
  if (transfer.action === 'recover') {
    const card = legacyStorage.find(stored => stored.id === transfer.cardId);
    const zone = card && avatarQuestTownCardZone(card);
    return !!zone && transferAvatarQuestTownCard(
      { handAtlas, handSpells, storage: legacyStorage },
      { ...transfer, action: 'withdraw', zone },
      spellHandLimit,
    );
  }

  const capacity = avatarQuestSpellbookCapacity(level);
  if (!capacity || (transfer.action === 'deposit' && spellbook.length >= capacity)) return false;
  return transferAvatarQuestTownCard(
    { handAtlas, handSpells, storage: spellbook },
    { action: transfer.action, cardId: transfer.cardId, zone: 'spells' },
    spellHandLimit,
  );
}

function resolveGrandmasterReward(
  piles: AvatarQuestSpellbookPiles,
  choice: GrandmasterRewardChoice,
  catalog: readonly Card[],
  options: GrandmasterRewardOptions,
): GrandmasterRewardFailure | { ok: true; deckCards: Card[]; handCards: Card[] } {
  const capacity = avatarQuestSpellbookCapacity(options.level);
  if (!capacity) return { ok: false, message: `The Grandmaster’s reward unlocks at level ${AVATAR_QUEST_SPELLBOOK_LEVEL}.` };
  if (options.alreadyClaimed) return { ok: false, message: 'You have already claimed the Grandmaster’s spells.' };
  if (piles.spellbook.length + 3 > capacity) return { ok: false, message: 'Make room for three cards in your Spellbook.' };
  if (piles.handSpells.length + 2 > options.spellHandLimit) return { ok: false, message: 'Make room for two cards in your spell hand.' };

  const cardsById = new Map(catalog.map(card => [card.id, card]));
  const { exceptionalDeckId, ordinaryDeckIds, ordinaryHandIds } = choice;
  const exceptional = cardsById.get(exceptionalDeckId);
  if (!exceptional || avatarQuestWizardRewardRarity(exceptional) !== 'exceptional') {
    return { ok: false, message: 'Choose one Exceptional spell for your Spellbook.' };
  }
  const deckOrdinaries = resolveTwoOrdinaryCards(ordinaryDeckIds, cardsById);
  if (!deckOrdinaries) return { ok: false, message: 'Choose two different Ordinary spells for your Spellbook.' };
  const handCards = resolveTwoOrdinaryCards(ordinaryHandIds, cardsById);
  if (!handCards) return { ok: false, message: 'Choose two different Ordinary spells for your hand.' };

  return { ok: true, deckCards: [exceptional, ...deckOrdinaries], handCards };
}

function resolveTwoOrdinaryCards(ids: string[], catalog: ReadonlyMap<string, Card>): Card[] | null {
  if (ids.length !== 2 || ids[0] === ids[1]) return null;
  const first = catalog.get(ids[0]);
  const second = catalog.get(ids[1]);
  if (!first || !second) return null;
  return avatarQuestWizardRewardRarity(first) === 'ordinary' && avatarQuestWizardRewardRarity(second) === 'ordinary'
    ? [first, second]
    : null;
}

export function avatarQuestWizardRewardError(
  piles: AvatarQuestSpellbookPiles,
  choice: GrandmasterRewardChoice,
  catalog: readonly Card[],
  options: GrandmasterRewardOptions,
): string | null {
  const reward = resolveGrandmasterReward(piles, choice, catalog, options);
  return reward.ok ? null : reward.message;
}

export function grantAvatarQuestWizardReward(
  piles: AvatarQuestSpellbookPiles,
  choice: GrandmasterRewardChoice,
  catalog: readonly Card[],
  options: GrandmasterRewardOptions,
  createCard: (card: Card) => Card,
): GrandmasterRewardFailure | { ok: true } {
  const reward = resolveGrandmasterReward(piles, choice, catalog, options);
  if (!reward.ok) return reward;

  const deckCards = reward.deckCards.map(createCard);
  const handCards = reward.handCards.map(createCard);
  const usedIds = new Set([
    ...piles.spellbook,
    ...piles.handSpells,
    ...piles.handAtlas,
    ...piles.legacyStorage,
    ...reward.deckCards,
    ...reward.handCards,
  ].map(card => card.id));
  for (const card of [...deckCards, ...handCards]) {
    if (!card.id || usedIds.has(card.id)) {
      return { ok: false, message: 'The Grandmaster’s spells could not be added. Try claiming them again.' };
    }
    usedIds.add(card.id);
  }

  piles.spellbook.push(...deckCards);
  piles.handSpells.push(...handCards);
  return { ok: true };
}
