import { describe, expect, it } from 'vitest';
import type { Card } from '../App';
import {
  avatarQuestSpellbookCapacity,
  avatarQuestWizardRewardError,
  grantAvatarQuestWizardReward,
  transferAvatarQuestSpellbookCard,
  type AvatarQuestSpellbookPiles,
  type GrandmasterRewardChoice,
} from './spellbook';

const spell = (id: string, rarity = 'Ordinary'): Card => ({
  id, name: id, kind: 'Spell', element: 'Fire', cost: 1, threshold: {}, rarity,
});
const site = (id: string): Card => ({ id, name: id, kind: 'Site', elements: ['Air'] });
const emptyPiles = (): AvatarQuestSpellbookPiles => ({ handAtlas: [], handSpells: [], spellbook: [], legacyStorage: [] });
const catalog = [
  spell('exceptional', 'Exceptional'),
  spell('ordinary-a'),
  spell('ordinary-b'),
  spell('ordinary-c'),
  spell('elite', 'Elite'),
  site('atlas'),
];
const choice: GrandmasterRewardChoice = {
  exceptionalDeckId: 'exceptional',
  ordinaryDeckIds: ['ordinary-a', 'ordinary-b'],
  ordinaryHandIds: ['ordinary-a', 'ordinary-c'],
};
const eligibility = { level: 5, spellHandLimit: 7, alreadyClaimed: false };

describe('Avatar’s Quest personal Spellbook', () => {
  it('opens ten slots at level five and moves a card instance between the hand and deck', () => {
    const card = spell('learned');
    const piles = { ...emptyPiles(), handSpells: [card] };
    const deposit = { action: 'deposit', cardId: card.id } as const;
    const withdraw = { action: 'withdraw', cardId: card.id } as const;

    expect(avatarQuestSpellbookCapacity(4)).toBe(0);
    expect(avatarQuestSpellbookCapacity(5)).toBe(10);
    expect(avatarQuestSpellbookCapacity(6)).toBe(10);
    expect(transferAvatarQuestSpellbookCard(piles, deposit, 4, 7)).toBe(false);
    expect(transferAvatarQuestSpellbookCard(piles, deposit, 5, 7)).toBe(true);
    expect(piles.handSpells).toEqual([]);
    expect(piles.spellbook[0]).toBe(card);
    expect(transferAvatarQuestSpellbookCard(piles, withdraw, 5, 7)).toBe(true);
    expect(piles.spellbook).toEqual([]);
    expect(piles.handSpells[0]).toBe(card);
  });

  it('respects both pile limits and keeps Atlas cards out of the Spellbook', () => {
    const card = spell('learned');
    const atlas = site('village');
    const piles = {
      ...emptyPiles(),
      handAtlas: [atlas],
      handSpells: [card],
      spellbook: Array.from({ length: 10 }, (_, index) => spell(`stored-${index}`)),
    };

    expect(transferAvatarQuestSpellbookCard(piles, { action: 'deposit', cardId: card.id }, 5, 7)).toBe(false);
    expect(transferAvatarQuestSpellbookCard(piles, { action: 'withdraw', cardId: 'stored-0' }, 5, 1)).toBe(false);
    expect(piles.spellbook).toHaveLength(10);
    piles.spellbook.pop();
    expect(transferAvatarQuestSpellbookCard(piles, { action: 'deposit', cardId: atlas.id }, 5, 7)).toBe(false);
    expect(piles.spellbook).toHaveLength(9);
    expect(piles.handAtlas).toEqual([atlas]);
    expect(piles.handSpells).toEqual([card]);
  });

  it('recovers legacy Atlas and spell card instances to the right hands before level five', () => {
    const atlas = site('old-atlas');
    const card = spell('old-learned');
    const piles = { ...emptyPiles(), legacyStorage: [atlas, card] };

    expect(transferAvatarQuestSpellbookCard(piles, { action: 'recover', cardId: card.id }, 1, 0)).toBe(false);
    expect(transferAvatarQuestSpellbookCard(piles, { action: 'recover', cardId: atlas.id }, 1, 0)).toBe(true);
    expect(transferAvatarQuestSpellbookCard(piles, { action: 'recover', cardId: card.id }, 1, 7)).toBe(true);
    expect(piles.handAtlas[0]).toBe(atlas);
    expect(piles.handSpells[0]).toBe(card);
    expect(piles.spellbook).toEqual([]);
    expect(piles.legacyStorage).toEqual([]);
  });
});

describe('Avatar’s Quest Grandmaster reward', () => {
  it('instantiates exactly one Exceptional and two Ordinary cards in the deck and two Ordinary cards in hand', () => {
    const piles = emptyPiles();
    let nextId = 0;
    const createCard = (card: Card): Card => ({ ...card, id: `bonus-${++nextId}` });

    expect(avatarQuestWizardRewardError(piles, choice, catalog, eligibility)).toBeNull();
    expect(grantAvatarQuestWizardReward(piles, choice, catalog, eligibility, createCard)).toEqual({ ok: true });
    expect(piles.spellbook.map(card => card.name)).toEqual(['exceptional', 'ordinary-a', 'ordinary-b']);
    expect(piles.handSpells.map(card => card.name)).toEqual(['ordinary-a', 'ordinary-c']);
    expect(new Set([...piles.spellbook, ...piles.handSpells].map(card => card.id)).size).toBe(5);
    expect(grantAvatarQuestWizardReward(piles, choice, catalog, { ...eligibility, alreadyClaimed: true }, createCard).ok).toBe(false);
    expect(nextId).toBe(5);
  });

  it('rejects wrong counts, tiers, non-spells, and unavailable space before creating any card', () => {
    const piles = emptyPiles();
    const rejectInstantiation = (): never => { throw new Error('invalid reward should not create any cards'); };
    const invalidChoices = [
      { ...choice, exceptionalDeckId: 'elite' },
      { ...choice, ordinaryDeckIds: ['ordinary-a'] },
      { ...choice, ordinaryDeckIds: ['ordinary-a', 'ordinary-a'] },
      { ...choice, ordinaryDeckIds: ['ordinary-a', 'atlas'] },
      { ...choice, ordinaryHandIds: ['ordinary-a', 'exceptional'] },
    ];

    for (const invalid of invalidChoices) {
      expect(grantAvatarQuestWizardReward(piles, invalid, catalog, eligibility, rejectInstantiation).ok).toBe(false);
    }
    expect(grantAvatarQuestWizardReward(piles, choice, catalog, { ...eligibility, level: 4 }, rejectInstantiation).ok).toBe(false);
    expect(grantAvatarQuestWizardReward(piles, choice, catalog, { ...eligibility, spellHandLimit: 1 }, rejectInstantiation).ok).toBe(false);
    expect(piles).toEqual(emptyPiles());

    const existing = Array.from({ length: 8 }, (_, index) => spell(`stored-${index}`));
    expect(grantAvatarQuestWizardReward({ ...piles, spellbook: existing }, choice, catalog, eligibility, rejectInstantiation).ok).toBe(false);
    expect(existing).toHaveLength(8);
  });

  it('does not grant any cards if generated instances collide with cards in another zone', () => {
    const atlas = site('old-instance');
    const piles = { ...emptyPiles(), legacyStorage: [atlas] };
    let nextId = 0;
    const createCard = (card: Card): Card => ({ ...card, id: ++nextId === 5 ? atlas.id : `bonus-${nextId}` });

    expect(grantAvatarQuestWizardReward(piles, choice, catalog, eligibility, createCard).ok).toBe(false);
    expect(piles).toEqual({ ...emptyPiles(), legacyStorage: [atlas] });
  });
});
