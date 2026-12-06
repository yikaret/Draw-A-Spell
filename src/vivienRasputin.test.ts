import { describe, expect, it, vi } from 'vitest';
import {
  availableMana,
  canUseRasputinCemeteryAbility,
  castRasputinAbilityFromCemetery,
  handleUnitSummoned,
  startGameForTest,
  strikeDamagePlus,
  spendMana,
  unitAbilityValueNow,
  unitCanCastElement,
  unitThresholdHPPlus,
  type Card,
  type Game,
  type Token,
} from './App';

type MinionCard = Extract<Card, { kind: 'Unit' }>;
const vivien: MinionCard = {
  id: 'vivien-card', kind: 'Unit', name: 'Vivien the Enchantress', element: 'Earth', cost: 5, threshold: { Earth: 3 },
  power: 1, atk: 1, def: 1, spellcaster: false, text: 'Vivien has the other printed abilities of all Avatars and Spellcasters in the realm, wherever she is.',
};
const rasputin: MinionCard = {
  id: 'rasputin-card', kind: 'Unit', name: 'Grigori Rasputin', element: 'Fire', cost: 2, threshold: { Fire: 2 },
  power: 2, atk: 2, def: 2, spellcaster: true, text: 'Spellcaster\n\nBanish an Evil ally → Cast Rasputin from your cemetery to there.',
};
const evil: MinionCard = {
  id: 'evil-card', kind: 'Unit', name: 'Evil Test Ally', element: 'Fire', cost: 2, threshold: {},
  power: 2, atk: 2, def: 4, spellcaster: false, subTypes: ['Demon'], text: 'Lance, Airborne',
};

function setup(turn: 1 | 2 = 1, element: 'Earth' | 'Fire' = 'Earth'): Game {
  const avatar = (pid: number): Extract<Card, { kind: 'Avatar' }> => ({
    id: `a${pid}`, kind: 'Avatar', name: 'Sorcerer', element, power: 1, life: 20, code: 'SORCERER',
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar(1) }, 2: { card: avatar(2) } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = turn;
  game.phase = 'Main';
  game.turnNumber = 4;
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: turn, elements: [element], isWater: false };
  }
  return game;
}

function addMinion(game: Game, card: MinionCard, pid: 1 | 2, x: number, y: number): Token {
  const token: Token = {
    id: `${card.id}:unit`, kind: 'Token', name: card.name, player: pid, element: card.element,
    x, y, region: 'surface', tapped: false, power: card.power, atk: card.atk, def: card.def,
    subTypes: card.subTypes, spellcaster: card.spellcaster, carrying: [],
  };
  Object.assign(token, { _srcCard: card });
  game.board[y][x].units.push(token);
  return token;
}

describe('Vivien copies Rasputin’s cemetery ability by self-reference', () => {
  it('casts the actual Vivien card to the chosen Evil ally even when Rasputin and the location are enemy-controlled', async () => {
    const game = setup(2);
    const source = addMinion(game, rasputin, 1, 0, 0);
    const ally = addMinion(game, evil, 2, 1, 2);
    game.board[2][1].site!.controller = 1;
    Object.assign(game.avatars[1], { name: 'Druid', _flipped: true, x: 1, y: 1 });
    ally.atk = 9;
    ally.def = 10;
    ally.lethal = true;
    game.cemetery[2].push(vivien);
    expect(canUseRasputinCemeteryAbility(game, 2, vivien)).toBe(true);
    const before = availableMana(game, 2);
    const select = vi.fn(async (_pid: number) => ally.id);

    expect(await castRasputinAbilityFromCemetery(game, 2, vivien.id, select as any)).toBe(true);
    expect(select).toHaveBeenCalledOnce();
    expect(select.mock.calls[0]?.[0]).toBe(2);
    expect(availableMana(game, 2)).toBe(before - 5);
    expect(game.spellsCastThisTurn[2]).toEqual(['Earth']);
    expect(game.cemetery[2]).not.toContain(vivien);
    expect(game.board[0][0].units).toContain(source);
    expect(game.banished[2].map(card => card.id)).toEqual([evil.id]);
    const returned = game.board[2][1].units.find(unit => unit.name === vivien.name) as Token;
    expect((returned as any)._srcCard).toBe(vivien);
    expect(strikeDamagePlus(game, returned)).toBe(3);
    expect(unitThresholdHPPlus(game, returned)).toBe(5);
    expect(returned.damage).toBe(1);
    // The action log is newest-first; the entry trigger preceded banishment.
    const entered = game.log.findIndex(line => line.includes('awakened realm deals 1 damage to Vivien'));
    const banished = game.log.findIndex(line => line.includes('Evil Test Ally is banished'));
    expect(entered).toBeGreaterThan(banished);
    expect(banished).toBeGreaterThanOrEqual(0);
    expect(returned.airborne).toBe(true);
    expect(returned.lethal).toBeFalsy();
    expect(game.artifacts.some(artifact => artifact.name === 'Lance' && artifact.carriedBy === returned.id)).toBe(true);
    Object.assign(game, { _tempSilencedUnits: { [returned.id]: game.turnNumber } });
    expect(unitAbilityValueNow(game, returned, 'airborne')).toBe(1);
  });

  it('rejects absent or silenced sources and rechecks a source removed while the choice is open', async () => {
    const game = setup();
    const ally = addMinion(game, evil, 1, 1, 2);
    game.cemetery[1].push(vivien);
    const select = vi.fn(async () => ally.id);
    expect(canUseRasputinCemeteryAbility(game, 1, vivien)).toBe(false);
    expect(await castRasputinAbilityFromCemetery(game, 1, vivien.id, select as any)).toBe(false);
    expect(select).not.toHaveBeenCalled();
    const source = addMinion(game, rasputin, 2, 0, 0);
    Object.assign(game, { _tempSilencedUnits: { [source.id]: game.turnNumber } });
    expect(canUseRasputinCemeteryAbility(game, 1, vivien)).toBe(false);
    delete (game as any)._tempSilencedUnits;
    const before = availableMana(game, 1);
    expect(await castRasputinAbilityFromCemetery(game, 1, vivien.id, (async () => {
      game.board[0][0].units = game.board[0][0].units.filter(unit => unit.id !== source.id);
      return ally.id;
    }) as any)).toBe(false);
    expect(game.cemetery[1]).toContain(vivien);
    expect(game.board[2][1].units).toContain(ally);
    expect(availableMana(game, 1)).toBe(before);
  });

  it('does not borrow Rasputin’s threshold and does not charge when the only option is declined', async () => {
    const game = setup(1, 'Fire');
    addMinion(game, rasputin, 2, 0, 0);
    addMinion(game, evil, 1, 1, 2);
    game.cemetery[1].push(vivien);
    const select = vi.fn(async () => null);
    const before = availableMana(game, 1);
    expect(await castRasputinAbilityFromCemetery(game, 1, vivien.id, select)).toBe(false);
    expect(select).not.toHaveBeenCalled();
    for (let x = 0; x < 3; x++) game.board[1][x].site!.elements = ['Earth'];
    expect(await castRasputinAbilityFromCemetery(game, 1, vivien.id, select)).toBe(false);
    expect(select).toHaveBeenCalledOnce();
    expect(availableMana(game, 1)).toBe(before);
    expect(game.cemetery[1]).toContain(vivien);
  });

  it('keeps the original Rasputin cast and uses the corpse’s original owner for banishment', async () => {
    const game = setup(1, 'Fire');
    const ally = addMinion(game, evil, 1, 1, 2);
    Object.assign(ally, { _ownerPid: 2 });
    game.cemetery[1].push(rasputin);
    const before = availableMana(game, 1);
    expect(await castRasputinAbilityFromCemetery(game, 1, rasputin.id, vi.fn(async () => ally.id) as any)).toBe(true);
    expect(availableMana(game, 1)).toBe(before - 2);
    expect(game.banished[1]).toHaveLength(0);
    expect(game.banished[2].map(card => card.id)).toEqual([evil.id]);
    expect(game.board[2][1].units.some(unit => unit.name === rasputin.name)).toBe(true);
  });

  it('uses normal Blood Mana payment when the active spell cost is paid with life', async () => {
    const game = setup();
    addMinion(game, rasputin, 2, 0, 0);
    const ally = addMinion(game, evil, 1, 1, 2);
    game.cemetery[1].push(vivien);
    spendMana(game, 1, availableMana(game, 1));
    Object.assign(game, { _bloodMana: { 1: { turn: game.turnNumber } } });
    expect(await castRasputinAbilityFromCemetery(game, 1, vivien.id, vi.fn(async () => ally.id) as any)).toBe(true);
    expect(game.avatars[1].life).toBe(15);
    expect(availableMana(game, 1)).toBe(0);
  });

  it('does not make a living Vivien a permanent Spellcaster merely because Avatars exist', () => {
    const game = setup();
    const copy = addMinion(game, vivien, 1, 1, 2);
    handleUnitSummoned(game, 1, copy, vivien);
    expect(unitCanCastElement(game, copy, 'Earth', { Earth: 1 })).toBe(false);
    const source = addMinion(game, rasputin, 2, 0, 0);
    expect(unitCanCastElement(game, copy, 'Earth', { Earth: 1 })).toBe(true);
    game.board[0][0].units = game.board[0][0].units.filter(unit => unit.id !== source.id);
    expect(unitCanCastElement(game, copy, 'Earth', { Earth: 1 })).toBe(false);
  });
});
