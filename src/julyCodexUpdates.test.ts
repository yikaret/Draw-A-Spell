import { describe, expect, it } from 'vitest';
import {
  damageUnit, legalSitePlacement, lordOfLiesDuelistsAt, placeSite,
  resolveCallOfTheSea, spendMana, startGameForTest,
  type Card, type Game, type Token,
} from './App';
import { getSpellAbility, getSpellHostHelpers, provideSpellHostHelpers, runSpell } from './abilities/spells';

function setup(): Game {
  const game = startGameForTest({
    avatars: {
      1: { card: { id: 'a1', kind: 'Avatar', name: 'Avatar of Earth', element: 'Earth', power: 1, life: 20, code: 'AVATAR_EARTH' } },
      2: { card: { id: 'a2', kind: 'Avatar', name: 'Avatar of Air', element: 'Air', power: 1, life: 20, code: 'AVATAR_AIR' } },
    },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.phase = 'Main';
  game.turn = 1;
  game.turnNumber = 1;
  game.firstTurnSiteLock = { 1: false, 2: false };
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `s-${x}-${y}`, type: 'Site', name: 'Ordinary Site', controller: 1, elements: ['Earth'], isWater: false };
    (game.board[y][x].site as any)._ownerPid = 1;
  }
  return game;
}

function addUnit(game: Game, id: string, x: number, y: number, region: Token['region'] = 'surface', player: 1 | 2 = 1): Token {
  const unit: Token = { id, kind: 'Token', name: id, element: 'Earth', player, x, y, region, tapped: false, atk: 2, def: 5, damage: 0, carrying: [], summonedThisTurn: false };
  (unit as any)._srcCard = { ...unit, id: `${id}-card`, kind: 'Unit', cost: 1, threshold: {}, text: '' };
  game.board[y][x].units.push(unit);
  return unit;
}

describe('July Codex errata applied with October update', () => {
  it('Mirage cannot highlight or replace a stolen site, even when controlled', () => {
    const game = setup();
    const mirage: Extract<Card, { kind: 'Site' }> = { id: 'mirage', kind: 'Site', name: 'Mirage', elements: ['Fire'] };
    game.handAtlas[1] = [mirage];
    (game as any)._pendingSiteMode = { pid: 1, cardId: mirage.id };
    const stolen = game.board[1][2].site!;
    (stolen as any)._ownerPid = 2;
    expect(legalSitePlacement(game, 1, 2, 1)).toBe(false);
    placeSite(game, 1, 2, 1);
    expect(game.board[1][2].site).toBe(stolen);
    expect(game.handAtlas[1]).toEqual([mirage]);
    (stolen as any)._ownerPid = 1;
    expect(legalSitePlacement(game, 1, 2, 1)).toBe(true);
    placeSite(game, 1, 2, 1);
    expect(game.board[1][2].site?.name).toBe('Mirage');
    expect(game.handAtlas[1].map(card => card.name)).toEqual(['Ordinary Site']);
  });

  it('Lord of Lies offers only two other legal units, excluding itself', () => {
    const game = setup();
    const lord = addUnit(game, 'Lord of Lies', 2, 1);
    const first = addUnit(game, 'First combatant', 2, 1);
    expect(lordOfLiesDuelistsAt(game, lord, 2, 1, 'surface', 1)).toEqual([first]);
    const second = addUnit(game, 'Second combatant', 2, 1, 'surface', 2);
    expect(lordOfLiesDuelistsAt(game, lord, 2, 1, 'surface', 1).map(unit => unit.id)).toEqual([first.id, second.id]);
  });

  it('Plague of Frogs places all seven zero-power Submerge tokens at one chosen enemy site', async () => {
    const game = setup();
    game.board[1][2].site!.controller = 2;
    expect(getSpellAbility('PLAGUE_OF_FROGS')?.targeting).toBe('click-tile');
    const success = await runSpell(game, 1, { name: 'Plague of Frogs', spellCode: 'PLAGUE_OF_FROGS' }, { kind: 'click', x: 2, y: 1 });
    expect(success).toBe(true);
    const frogs = game.board.flat().flatMap(cell => cell.units).filter(unit => unit.name === 'Frog') as Token[];
    expect(frogs).toHaveLength(7);
    expect(frogs.every(unit => unit.x === 2 && unit.y === 1 && unit.atk === 0 && unit.submerge)).toBe(true);
    damageUnit(game, frogs[0], 1);
    expect(game.cemetery[1]).toHaveLength(0);
  });

  it('Plague of Frogs pays stacking Mock Court tax for each token that can enter', async () => {
    const game = setup();
    for (const [x, y] of [[0, 0], [1, 0]]) game.board[y][x].site = { id: `court-${x}`, type: 'Site', name: 'Mock Court', controller: 2, elements: ['Earth'], isWater: false };
    // 18 controlled sites provide 18 mana; after spending 13, only two taxed
    // frogs can be summoned at a cost of 2 each.
    spendMana(game, 1, 13);
    await runSpell(game, 1, { name: 'Plague of Frogs', spellCode: 'PLAGUE_OF_FROGS' }, { kind: 'click', x: 2, y: 1 });
    expect(game.board[1][2].units.filter(unit => unit.name === 'Frog')).toHaveLength(2);
  });

  it('Call of the Sea respects cardinal adjacency and never pulls void or underground units', () => {
    const game = setup();
    game.viewRegion = 'underground';
    const center = game.board[1][2].site!;
    center.elements = ['Water'];
    center.isWater = true;
    const surface = addUnit(game, 'Surface swimmer', 1, 1);
    surface.submerge = true;
    (surface as any)._srcCard.submerge = true;
    const underwater = addUnit(game, 'Underwater swimmer', 3, 1, 'underwater');
    underwater.submerge = true;
    (underwater as any)._srcCard.submerge = true;
    game.board[1][3].site!.elements = ['Water'];
    game.board[1][3].site!.isWater = true;
    const burrower = addUnit(game, 'Burrower', 2, 2, 'underground');
    const voidUnit = addUnit(game, 'Void unit', 2, 0, 'void');
    game.board[0][2].site = null;
    const diagonal = addUnit(game, 'Diagonal', 1, 2);
    expect(resolveCallOfTheSea(game, 1, 2, 1)).toBe(true);
    expect([surface.x, surface.y, surface.region]).toEqual([2, 1, 'underwater']);
    expect([underwater.x, underwater.y, underwater.region]).toEqual([2, 1, 'underwater']);
    expect([burrower.x, burrower.y, burrower.region]).toEqual([2, 2, 'underground']);
    expect([voidUnit.x, voidUnit.y, voidUnit.region]).toEqual([2, 0, 'void']);
    expect([diagonal.x, diagonal.y]).toEqual([1, 2]);
  });

  it('Call of the Sea drowns non-Submerge minions without dealing damage or breaking Ward first', () => {
    const game = setup();
    const center = game.board[1][2].site!;
    center.elements = ['Water'];
    center.isWater = true;
    const victim = addUnit(game, 'Warded land minion', 1, 1);
    (victim as any)._ward = 1;
    expect(resolveCallOfTheSea(game, 1, 2, 1)).toBe(true);
    expect(game.board.flat().flatMap(cell => cell.units).some(unit => unit.id === victim.id)).toBe(false);
    expect(victim.damage).toBe(0);
    expect(victim.submerge).not.toBe(true);
    expect(game.cemetery[1].some(card => card.name === victim.name)).toBe(true);
  });

  it('Feast for Crows can name a minion spell and banishes The Inquisition before it can summon', async () => {
    const game = setup();
    (game as any)._opponentType = 'cpu';
    (game as any)._cpuPlayerIds = [2];
    const inquisition: Extract<Card, { kind: 'Unit' }> = { id: 'inquisition', kind: 'Unit', name: 'The Inquisition', element: 'Fire', cost: 5, threshold: { Fire: 2 }, power: 3, atk: 3, def: 3, spellcaster: false };
    game.decks[2].spellbook = [inquisition];
    const helpers = getSpellHostHelpers()!;
    provideSpellHostHelpers({ ...helpers, promptText: async () => 'The Inquisition' });
    try {
      await runSpell(game, 1, { name: 'Feast for Crows', spellCode: 'FEAST_FOR_CROWS' }, { kind: 'immediate' });
    } finally {
      provideSpellHostHelpers(helpers);
    }
    expect(game.decks[2].spellbook).toHaveLength(0);
    expect((game as any).banished[2].map((card: Card) => card.name)).toEqual(['The Inquisition']);
    expect(game.board.flat().flatMap(cell => cell.units).some(unit => unit.name === 'The Inquisition')).toBe(false);
  });

  it('The Inquisition must be seen during an opponent search and its owner may summon it afterward', async () => {
    const game = setup();
    (game as any)._opponentType = 'cpu';
    (game as any)._cpuPlayerIds = [2];
    game.decks[2].spellbook = [
      { id: 'inquisition', kind: 'Unit', name: 'The Inquisition', element: 'Fire', cost: 5, threshold: { Fire: 2 }, power: 3, atk: 3, def: 3, spellcaster: false },
      { id: 'blink', kind: 'Spell', name: 'Blink', element: 'Air', cost: 1, threshold: {} },
    ];
    const helpers = getSpellHostHelpers()!;
    provideSpellHostHelpers({ ...helpers, promptText: async () => 'Blink' });
    try {
      await runSpell(game, 1, { name: 'Feast for Crows', spellCode: 'FEAST_FOR_CROWS' }, { kind: 'immediate' });
    } finally {
      provideSpellHostHelpers(helpers);
    }
    expect(game.decks[2].spellbook).toHaveLength(0);
    expect(game.board.flat().flatMap(cell => cell.units).filter(unit => unit.name === 'The Inquisition')).toHaveLength(1);
    expect(game.log.some(line => /sees The Inquisition/.test(line))).toBe(true);
  });
});
