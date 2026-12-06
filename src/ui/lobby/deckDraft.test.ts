import { describe, expect, it } from 'vitest';
import { draftSignature, upsertWorkshopDeck } from './deckDraft';

describe('saved workshop drafts', () => {
  it('updates the selected deck by ID, not by retyping the name', () => {
    const original = [{ id: 'a', name: 'Imposter', count: 0 }, { id: 'b', name: 'Imposter', count: 2 }];
    const updated = upsertWorkshopDeck(original, { ...original[0], count: 10 });
    expect(updated.map((deck) => [deck.id, deck.name, deck.count])).toEqual([['a', 'Imposter', 10], ['b', 'Imposter', 2]]);
    expect(original[0].count).toBe(0);
  });

  it('adds a fresh deck without changing any saved deck', () => {
    const saved = [{ id: 'a', name: 'Imposter' }];
    expect(upsertWorkshopDeck(saved, { id: 'b', name: 'New deck' })).toEqual([{ id: 'b', name: 'New deck' }, ...saved]);
  });

  it('includes Collection and showcase edits when guarding a new draft', () => {
    const card = { id: 'wolf' };
    const original = { spellbook: [card], collection: [] };
    expect(draftSignature(original, null)).toEqual(draftSignature(structuredClone(original), null));
    expect(draftSignature(original, null)).not.toEqual(draftSignature({ collection: [card] }, null));
    expect(draftSignature(original, null)).not.toEqual(draftSignature(original, { name: 'Wolf' }));
  });
});
