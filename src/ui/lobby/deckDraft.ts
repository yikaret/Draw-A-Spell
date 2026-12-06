import type { DeckShowcase } from './DeckShowcase';

type DraftCard = { id: string };
type Draft = {
  avatar?: DraftCard | null;
  atlas?: readonly DraftCard[];
  spellbook?: readonly DraftCard[];
  collection?: readonly DraftCard[];
  dragonlordSetAsideName?: string;
};

// Compare editable contents, not the draft name or the saved library ID.
export function draftSignature(deck: Draft, showcase: DeckShowcase | null) {
  const ids = (cards: readonly DraftCard[] = []) => cards.map((card) => card.id);
  return JSON.stringify([deck.avatar?.id ?? null, ids(deck.atlas), ids(deck.spellbook), ids(deck.collection),
    deck.dragonlordSetAsideName ?? '', showcase?.name ?? '', showcase?.image ?? '']);
}

export function upsertWorkshopDeck<T extends { id: string }>(shelf: readonly T[], entry: T): T[] {
  return shelf.some((deck) => deck.id === entry.id)
    ? shelf.map((deck) => deck.id === entry.id ? entry : deck)
    : [entry, ...shelf];
}
