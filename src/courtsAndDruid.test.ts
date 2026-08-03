import { describe, expect, it } from 'vitest';
import {
  activateAvatarSpecialForTest,
  applyMockCourtSummonTax,
  forcePlaceSite,
  handleCardPlayed,
  modifiedCostFor,
  siteAbilitiesSuppressedAt,
  startGameForTest,
  type Card,
  type Site,
  type Token,
} from './App';

const avatarCard = (
  id: string,
  name: 'Druid' | 'Lavamancer' | 'Sorcerer',
): Extract<Card, { kind: 'Avatar' }> => ({
  id,
  kind: 'Avatar',
  name,
  element: name === 'Druid' ? 'Earth' : name === 'Lavamancer' ? 'Fire' : 'Air',
  power: 1,
  life: 20,
  code: name === 'Druid' ? 'DRUID' : name === 'Lavamancer' ? 'LAVAMANCER' : 'SORCERER',
});

const siteCard = (
  id: string,
  name: string,
  element: 'Air' | 'Earth' | 'Fire' | 'Water',
): Extract<Card, { kind: 'Site' }> => ({
  id,
  kind: 'Site',
  name,
  elements: [element],
  rarity: 'Elite',
});

const setupGame = () => startGameForTest({
  avatars: {
    1: { card: avatarCard('avatar-1', 'Druid') },
    2: { card: avatarCard('avatar-2', 'Sorcerer') },
  },
  decks: {
    1: { atlas: [], spellbook: [] },
    2: { atlas: [], spellbook: [] },
  },
});

const putCourt = (game: ReturnType<typeof setupGame>, x: number, y: number, name: string): Site => {
  const site: Site = {
    id: `${name}-${x}-${y}`,
    type: 'Site',
    name,
    controller: 1,
    elements: ['Earth'],
    isWater: false,
  };
  (site as any)._pos = { x, y };
  game.board[y][x].site = site;
  return site;
};

describe('Druid flip and Dust Court rules', () => {
  it('summons Bruin only once and keeps the Druid flipped', () => {
    const game = setupGame();
    game.turn = 1;
    game.phase = 'Main';
    const druid = game.avatars[1];

    activateAvatarSpecialForTest(game, 1);
    expect((druid as any)._flipped).toBe(true);
    expect(druid.tapped).toBe(true);
    expect(game.board.flat().flatMap((cell) => cell.units).filter((unit) => unit.name === 'Bruin')).toHaveLength(1);

    druid.tapped = false;
    activateAvatarSpecialForTest(game, 1);
    expect(game.board.flat().flatMap((cell) => cell.units).filter((unit) => unit.name === 'Bruin')).toHaveLength(1);
    expect(game.log[0]).toMatch(/already summoned Bruin/i);
  });

  it('stacks Equity and Mock Court additional costs by rarity', () => {
    const game = setupGame();
    putCourt(game, 0, 0, 'Court of Equity');
    putCourt(game, 1, 0, 'Court of Equity');
    putCourt(game, 2, 0, 'Mock Court');

    const eliteMagic: Extract<Card, { kind: 'Spell' }> = {
      id: 'elite', kind: 'Spell', name: 'Elite Test', element: 'Fire', cost: 3, threshold: {}, rarity: 'Elite',
    };
    const uniqueUnit: Extract<Card, { kind: 'Unit' }> = {
      id: 'unique', kind: 'Unit', name: 'Unique Test', element: 'Earth', cost: 4, threshold: {}, rarity: 'Unique', spellcaster: false,
    };
    const ordinaryUnit: Extract<Card, { kind: 'Unit' }> = {
      id: 'ordinary', kind: 'Unit', name: 'Ordinary Test', element: 'Earth', cost: 2, threshold: {}, rarity: 'Ordinary', spellcaster: false,
    };

    expect(modifiedCostFor(game, 1, eliteMagic, eliteMagic.cost)).toBe(5);
    expect(modifiedCostFor(game, 1, uniqueUnit, uniqueUnit.cost)).toBe(8);
    expect(modifiedCostFor(game, 1, ordinaryUnit, ordinaryUnit.cost)).toBe(3);
  });

  it('charges Mock Court for an Ordinary token summon', () => {
    const game = setupGame();
    putCourt(game, 0, 0, 'Mock Court');
    game.mana[1] = 2;
    const card: Extract<Card, { kind: 'Unit' }> = {
      id: 'ordinary-token-card', kind: 'Unit', name: 'Ordinary Token', element: 'Earth', cost: 0, threshold: {}, rarity: 'Ordinary', spellcaster: false,
    };
    const token: Token = {
      id: 'ordinary-token', kind: 'Token', name: card.name, element: 'Earth', player: 1,
      x: 2, y: 2, region: 'surface', tapped: false, carrying: [],
    };
    (token as any)._summonSource = 'effect';
    game.board[2][2].units.push(token);

    expect(applyMockCourtSummonTax(game, 1, token, card)).toBe(true);
    expect(game.mana[1]).toBe(1);
  });

  it('stacks Mobbed Court life loss for Elite and Unique spells', () => {
    const game = setupGame();
    putCourt(game, 0, 0, 'Mobbed Court');
    putCourt(game, 1, 0, 'Mobbed Court');
    const eliteMagic: Extract<Card, { kind: 'Spell' }> = {
      id: 'elite', kind: 'Spell', name: 'Elite Test', element: 'Fire', cost: 3, threshold: {}, rarity: 'Elite',
    };
    const uniqueMagic: Extract<Card, { kind: 'Spell' }> = {
      id: 'unique', kind: 'Spell', name: 'Unique Test', element: 'Fire', cost: 4, threshold: {}, rarity: 'Unique',
    };

    handleCardPlayed(game, 1, eliteMagic);
    expect(game.avatars[1].life).toBe(18);
    handleCardPlayed(game, 1, uniqueMagic);
    expect(game.avatars[1].life).toBe(14);
  });

  it('lets Overflowing Court disable other Courts only until the controller next turns', () => {
    const game = setupGame();
    const other = putCourt(game, 0, 0, 'Court of Equity');
    const startTurn = game.turnNumber;
    game.turn = 1;
    forcePlaceSite(game, 1, 2, 2, siteCard('overflow', 'Overflowing Court', 'Water'));

    expect(siteAbilitiesSuppressedAt(game, 0, 0, other)).toBe(true);
    const overflowing = game.board[2][2].site!;
    expect(siteAbilitiesSuppressedAt(game, 2, 2, overflowing)).toBe(false);

    game.turnNumber = startTurn + 2;
    expect(siteAbilitiesSuppressedAt(game, 0, 0, other)).toBe(false);
  });

  it('lets Lavamancer pull apart a valid partial line and fill the breach with damaging Rubble', () => {
    const game = startGameForTest({
      avatars: {
        1: { card: avatarCard('lava', 'Lavamancer') },
        2: { card: avatarCard('opponent', 'Sorcerer') },
      },
      decks: {
        1: { atlas: [], spellbook: [] },
        2: { atlas: [], spellbook: [] },
      },
    });
    putCourt(game, 0, 1, 'Fire Site A').elements = ['Fire'];
    putCourt(game, 1, 1, 'Fire Site B').elements = ['Fire'];
    putCourt(game, 0, 2, 'Fire Site C').elements = ['Fire'];
    putCourt(game, 1, 2, 'Fire Site D').elements = ['Fire'];
    const nearby: Token = {
      id: 'nearby-minion', kind: 'Token', name: 'Nearby Minion', element: 'Air', player: 2,
      x: 1, y: 0, region: 'surface', tapped: false, power: 2, damage: 0, carrying: [],
    };
    game.board[0][1].units.push(nearby);
    game.mana[1] = 3;
    (game as any)._cpuPlayerIds = [1];

    activateAvatarSpecialForTest(game, 1);

    const breaches = game.board.flatMap((row) => row.map((cell) => cell.site)).filter((site) => site?.rubble);
    expect(breaches).toHaveLength(1);
    expect(breaches[0]).toMatchObject({ name: 'Rubble', rubble: true, controller: null });
    expect(game.mana[1]).toBe(0);
    expect(nearby.damage).toBe(1);
  });
});
