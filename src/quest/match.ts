import type { Card, Decks, Game } from '../App';
import { QUEST_STARTER, type QuestEncounter } from './catalog';
import { createQuestRun, recordQuestMinionDefeat, type QuestProgress, type QuestRunState } from './progress';

export type QuestMatchState = {
  profileScope: string | null;
  run: QuestRunState;
};

type AvatarCard = Extract<Card, { kind: 'Avatar' }>;
type CardLookup = (name: string) => Card | null | undefined;
type QuestLootCard = Extract<Card, { kind: 'Unit' }> & { _questLootId?: string };

// The saved quest collection is an inventory, not Sorcery's on-board Collection zone.
// Equip at most one card, swapping it into its own deck without changing deck sizes.
export function buildQuestDecks(encounter: QuestEncounter, progress: QuestProgress, lookup: CardLookup) {
  const makeDeck = (spec: typeof QUEST_STARTER | QuestEncounter, seat: number) => {
    const avatar = lookup(spec.avatar);
    if (avatar?.kind !== 'Avatar') throw new Error(`Quest Avatar “${spec.avatar}” is not available.`);
    const makeCards = (names: readonly string[], zone: 'atlas' | 'spellbook') => names.map((name, index): Card => {
      const card = lookup(name);
      if (!card || card.kind === 'Avatar' || (zone === 'atlas') !== (card.kind === 'Site')) {
        throw new Error(`“${name}” is not available for the quest ${zone}.`);
      }
      return { ...structuredClone(card), id: `quest:${seat}:${zone}:${index}` };
    });
    const deck: Decks = {
      avatar: { ...structuredClone(avatar), id: `quest:${seat}:avatar` },
      atlas: makeCards(spec.atlas, 'atlas'),
      spellbook: makeCards(spec.spellbook, 'spellbook'),
      collection: [],
    };
    return { card: deck.avatar as AvatarCard, deck };
  };
  const player = makeDeck(QUEST_STARTER, 1);
  const opponent = makeDeck(encounter, 2);
  if (progress.equippedCard && Object.prototype.hasOwnProperty.call(progress.collection, progress.equippedCard) && progress.collection[progress.equippedCard] > 0) {
    const trophy = lookup(progress.equippedCard);
    if (!trophy || trophy.kind === 'Avatar') throw new Error(`“${progress.equippedCard}” is no longer available as a quest trophy.`);
    const starterZone = trophy.kind === 'Site' ? player.deck.atlas : player.deck.spellbook;
    starterZone[starterZone.length - 1] = { ...structuredClone(trophy), id: 'quest:1:trophy' };
  }
  return {
    avatars: { 1: { card: player.card }, 2: { card: opponent.card } },
    decks: { 1: player.deck, 2: opponent.deck },
  };
}

export function attachQuestMatch(game: Game, encounter: QuestEncounter, profileScope: string | null): void {
  game.quest = { profileScope, run: createQuestRun(encounter.id) };
  if (encounter.openingLife != null) game.avatars[2].life = encounter.openingLife;
  // Stamp original opponent cards after the game has instantiated/shuffled the deck.
  // Card copies and resurrection can change instance IDs; the loot roll stays one per original.
  for (const card of [...game.decks[2].spellbook, ...game.handSpells[2]]) {
    if (card.kind === 'Unit') (card as QuestLootCard)._questLootId = card.id;
  }
  game.log.unshift(`Quest: ${encounter.title}. ${encounter.avatar} starts at ${game.avatars[2].life} life.`);
}

export function rollQuestSpoils(
  game: Game,
  defeatedController: number,
  sourceCard: Card | undefined,
  defeatedBy: number | null | undefined,
  rng?: () => number,
): void {
  if (!game.quest || game.winner != null || defeatedController !== 2 || defeatedBy !== 1 || sourceCard?.kind !== 'Unit') return;
  const { _questLootId, name, rarity } = sourceCard as QuestLootCard;
  if (!_questLootId || (rarity !== 'Elite' && rarity !== 'Unique')) return;
  if (recordQuestMinionDefeat(game.quest.run, { cardId: _questLootId, name, rarity }, rng)) {
    game.log.unshift(`Quest loot found: ${name}. Win this trial to keep it.`);
  }
}
