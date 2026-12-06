import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fetchLocalPool,
  formatDeckAsImportList,
  parsePlayerShelfEntries,
  resolveDragonlordSetAside,
  startGameWithConfig,
  type Card,
  type Decks,
} from './App';
import { readDragonlordSetAsideName, splitDragonlordDecklist } from './rules/dragonlordSetup';

let pool: Card[];
let dragonlord: Extract<Card, { kind: 'Avatar' }>;
let moonsong: NonNullable<ReturnType<typeof resolveDragonlordSetAside>>;
let bonekite: NonNullable<ReturnType<typeof resolveDragonlordSetAside>>;
beforeAll(async () => {
  // Exercise the served pool, not the older offline fallback catalog.
  const source = readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', async () => new Response(source, { status: 200 }));
  try {
    pool = await fetchLocalPool();
  } finally {
    vi.unstubAllGlobals();
  }
  dragonlord = pool.find((c): c is Extract<Card, { kind: 'Avatar' }> => c.kind === 'Avatar' && c.name === 'Dragonlord')!;
  moonsong = resolveDragonlordSetAside('Moonsong Talagelum')!;
  bonekite = resolveDragonlordSetAside('Draconian Bonekite')!;
});

function deck(reference?: string, spellbook: Card[] = [], collection: Card[] = []): Decks {
  return { atlas: [], spellbook, collection, avatar: dragonlord, dragonlordSetAsideName: reference };
}

function setup(one: Decks, two: Decks) {
  return { avatars: { 1: { card: dragonlord }, 2: { card: dragonlord } }, decks: { 1: one, 2: two } };
}

describe('Dragonlord before setup', () => {
  it('keeps each mirror seat’s reference separate and never removes a same-name deck card', () => {
    const matchSetup = setup(deck(moonsong.name, [], [moonsong]), deck(bonekite.name, [bonekite]));
    const game = startGameWithConfig(matchSetup, 'human', { shuffleDecks: false, skipMulligan: true });
    expect(game.avatars[1].dragonlordSetAsideName).toBe('Moonsong Talagelum');
    expect(game.avatars[2].dragonlordSetAsideName).toBe('Draconian Bonekite');
    expect(game.decks[1].collection?.map(c => c.name)).toEqual(['Moonsong Talagelum']);
    expect(game.handSpells[2].map(c => c.name)).toEqual(['Draconian Bonekite']);
    expect(game.log).toContain('P1 Dragonlord sets aside Moonsong Talagelum.');
    expect(game.log).toContain('P2 Dragonlord sets aside Draconian Bonekite.');
    expect(game.avatars[1]).not.toHaveProperty('_dragonlordSetAside');

    const rematch = startGameWithConfig(matchSetup, 'human', { shuffleDecks: false, skipMulligan: true });
    expect(rematch.avatars[1].dragonlordSetAsideName).toBe(moonsong.name);
    expect(rematch.avatars[2].dragonlordSetAsideName).toBe(bonekite.name);
  });

  it("doesn't require the chosen Dragon to be in any playable pile", () => {
    const game = startGameWithConfig(setup(deck(moonsong.name), deck(bonekite.name)), 'human', { skipMulligan: true });
    expect(game.avatars[1].dragonlordSetAsideName).toBe(moonsong.name);
    expect(game.avatars[2].dragonlordSetAsideName).toBe(bonekite.name);
    expect(game.handSpells[1]).toEqual([]);
    expect(game.handSpells[2]).toEqual([]);
  });

  it('rejects missing and invalid human choices independently by seat', () => {
    expect(() => startGameWithConfig(setup(deck(moonsong.name), deck()), 'human')).toThrow('Player 2: choose a valid set-aside Unique Dragon');
    expect(() => startGameWithConfig(setup(deck('Ancient Dragon'), deck(bonekite.name)), 'human')).toThrow('Player 1: choose a valid set-aside Unique Dragon');
    expect(resolveDragonlordSetAside({ name: moonsong.name, kind: 'Unit', power: 99 })).toBeUndefined();
    expect(resolveDragonlordSetAside('Lightning Bolt')).toBeUndefined();
    expect(resolveDragonlordSetAside('  moonsong   talagelum  ')?.name).toBe(moonsong.name);
  });

  it('uses an eligible CPU reference without depleting its spellbook', () => {
    const game = startGameWithConfig(setup(deck(moonsong.name), deck(undefined, [bonekite])), 'cpu', { skipMulligan: true });
    expect(game.avatars[1].dragonlordSetAsideName).toBe(moonsong.name);
    expect(game.avatars[2].dragonlordSetAsideName).toBe(bonekite.name);
    expect(game.handSpells[2].map(c => c.name)).toEqual([bonekite.name]);
  });
});

describe('Dragonlord deck persistence', () => {
  it('retains the independent set-aside name in saved shelves and accepts legacy saves', () => {
    const [saved, legacy] = parsePlayerShelfEntries([
      { id: 'new', name: 'New Dragonlord', decks: deck(bonekite.name, [bonekite]) },
      { id: 'old', name: 'Legacy Dragonlord', decks: deck() },
    ]);
    expect(saved.decks.dragonlordSetAsideName).toBe(bonekite.name);
    expect(saved.decks.spellbook).toHaveLength(1);
    expect(legacy.decks.dragonlordSetAsideName).toBeUndefined();
    expect(readDragonlordSetAsideName('Moonsong\nLightning Bolt x1')).toBeUndefined();
  });

  it('round-trips text imports without treating the reference as a playable copy', () => {
    const text = formatDeckAsImportList(deck(moonsong.name, [moonsong]));
    expect(splitDragonlordDecklist(text)).toEqual({
      lines: ['Moonsong Talagelum x1', 'Dragonlord x1'],
      setAsideName: 'Moonsong Talagelum',
      invalidSetAside: false,
    });
    expect(splitDragonlordDecklist(text + '\nDragonlord set-aside: Draconian Bonekite')).toMatchObject({
      setAsideName: undefined, invalidSetAside: true,
    });
  });
});
