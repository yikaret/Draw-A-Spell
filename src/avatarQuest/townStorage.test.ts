import { describe, expect, it } from 'vitest';
import type { Card } from '../App';
import { loadAvatarQuestCheckpoint, saveAvatarQuestCheckpoint } from './progress';
import { isAvatarQuestTownSite, transferAvatarQuestTownCard, type AvatarQuestTownCardPiles } from './townStorage';

const site = (id: string): Card => ({ id, name: 'Humble Village', kind: 'Site', elements: ['Earth'] });
const spell = (id: string): Card => ({ id, name: 'Firebolt', kind: 'Spell', element: 'Fire', cost: 1, threshold: {} });

describe('Avatar’s Quest town storage', () => {
  it('recognizes settlement Sites in the starting realm', () => {
    expect(['Humble Village', 'Rustic Village', 'Simple Village', 'Major City', 'Cloud City'].every(isAvatarQuestTownSite)).toBe(true);
    expect(['Rubble', 'Watchtower', 'Beacon', 'Secret Tunnel'].some(isAvatarQuestTownSite)).toBe(false);
  });

  it('moves exact cards between the appropriate hand and shared storage', () => {
    const atlasCard = site('village-a');
    const otherAtlasCard = site('village-b');
    const spellCard = spell('firebolt');
    const piles = { handAtlas: [atlasCard, otherAtlasCard], handSpells: [spellCard], storage: [] as Card[] };

    expect(transferAvatarQuestTownCard(piles, { action: 'deposit', zone: 'atlas', cardId: atlasCard.id }, 7)).toBe(true);
    expect(piles.handAtlas).toEqual([otherAtlasCard]);
    expect(transferAvatarQuestTownCard(piles, { action: 'deposit', zone: 'spells', cardId: spellCard.id }, 7)).toBe(true);
    expect(piles.handSpells).toEqual([]);
    expect(piles.storage).toEqual([atlasCard, spellCard]);

    expect(transferAvatarQuestTownCard(piles, { action: 'withdraw', zone: 'atlas', cardId: atlasCard.id }, 7)).toBe(true);
    expect(transferAvatarQuestTownCard(piles, { action: 'withdraw', zone: 'spells', cardId: spellCard.id }, 7)).toBe(true);
    expect(piles.handAtlas[1]).toBe(atlasCard);
    expect(piles.handSpells[0]).toBe(spellCard);
    expect(piles.storage).toEqual([]);
  });

  it('rejects full spell hands, wrong zones, and stale requests without moving a card', () => {
    const atlasCard = site('village');
    const spellCard = spell('stored');
    const carriedSpell = spell('already-carried');
    const piles = { handAtlas: [], handSpells: [carriedSpell], storage: [atlasCard, spellCard] };
    expect(transferAvatarQuestTownCard(piles, { action: 'withdraw', zone: 'spells', cardId: spellCard.id }, 1)).toBe(false);
    expect(transferAvatarQuestTownCard(piles, { action: 'withdraw', zone: 'atlas', cardId: spellCard.id }, 1)).toBe(false);
    expect(transferAvatarQuestTownCard(piles, { action: 'withdraw', zone: 'atlas', cardId: 'missing' }, 1)).toBe(false);
    expect(piles).toEqual({ handAtlas: [], handSpells: [carriedSpell], storage: [atlasCard, spellCard] });

    expect(transferAvatarQuestTownCard(piles, { action: 'withdraw', zone: 'atlas', cardId: atlasCard.id }, 1)).toBe(true);
    expect(transferAvatarQuestTownCard(piles, { action: 'withdraw', zone: 'atlas', cardId: atlasCard.id }, 1)).toBe(false);
    expect(piles).toEqual({ handAtlas: [atlasCard], handSpells: [carriedSpell], storage: [spellCard] });
  });

  it('preserves deposits when the campaign is saved and resumed', () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => { memory.set(key, value); },
    };
    const card = { ...site('saved-site'), image: '/assets/saved-printing.webp', setCode: 'alp' };
    const checkpoint: AvatarQuestTownCardPiles = { handAtlas: [card], handSpells: [], storage: [] };

    expect(transferAvatarQuestTownCard(checkpoint, { action: 'deposit', zone: 'atlas', cardId: card.id }, 7)).toBe(true);
    expect(saveAvatarQuestCheckpoint('quest-player', checkpoint, storage)).toBe(true);
    const resumed = loadAvatarQuestCheckpoint<AvatarQuestTownCardPiles>('quest-player', storage)!;
    expect(resumed.handAtlas).toEqual([]);
    expect(resumed.storage).toEqual([card]);
    expect(transferAvatarQuestTownCard(resumed, { action: 'withdraw', zone: 'atlas', cardId: card.id }, 7)).toBe(true);
    expect(resumed.handAtlas[0]).toEqual(card);
    expect(resumed.storage).toEqual([]);
  });
});
