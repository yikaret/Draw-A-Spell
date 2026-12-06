import { describe, expect, it, vi } from 'vitest';
import {
  handleUnitSummoned,
  mapRowToCard,
  moveUnitTo,
  neighborsFor,
  processAinoAtEndOfTurn,
  refreshUnitArtifactPassives,
  realmEdgesLocked,
  startGameForTest,
  triggerPassPlugSerpentEntry,
  unitAbilityValueNow,
  type Artifact,
  type Card,
  type Game,
  type Token,
} from './App';

const setup = (): Game => {
  const game = startGameForTest({
    avatars: {
      1: { card: { id: 'a1', kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER' } },
      2: { card: { id: 'a2', kind: 'Avatar', name: 'Sorcerer', element: 'Fire', power: 1, life: 20, code: 'SORCERER' } },
    },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = {
      id: `s-${x}-${y}`, type: 'Site', name: 'Ordinary Site', controller: 1, elements: ['Earth'], isWater: false,
    };
  }
  return game;
};

function addUnit(game: Game, name: string, x: number, y: number, overrides: Partial<Token> = {}): Token {
  const unit: Token = {
    id: `${name}-${game.board.flat().flatMap(cell => cell.units).length}`, kind: 'Token', name,
    element: 'Earth', player: 1, x, y, region: 'surface', power: 4, damage: 0,
    tapped: false, summonedThisTurn: false, carrying: [], ...overrides,
  };
  (unit as any)._srcCard = {
    id: `${unit.id}-card`, kind: 'Unit', name, cost: 1, threshold: {}, element: unit.element,
    power: unit.power, text: '',
  };
  game.board[y][x].units.push(unit);
  return unit;
}

const serpentAt = (game: Game, x = 2, y = 2, overrides: Partial<Token> = {}) =>
  addUnit(game, 'Pass-plug Serpent', x, y, { region: 'underground', burrowing: true, ...overrides });

function putMagellanGlobe(game: Game): void {
  const globe: Artifact = {
    id: 'globe', kind: 'Artifact', name: 'Magellan Globe', owner: 1, player: 1,
    x: 1, y: 1, region: 'surface', carriedBy: null,
  };
  game.artifacts.push(globe);
  game.board[1][1].artifacts.push(globe);
}

describe('Frost Mage vs Lavamancer preview keyword parsing', () => {
  it('gives Namira Cheetah four total movement steps through the real row parser', () => {
    const card = mapRowToCard({
      name: 'Namira Cheetah', type: 'Minion', rarity: 'Ordinary', element: 'Fire', cost: 2,
      attack: 2, thresholds: { fire: 1 }, subTypes: ['Beast'], rulesText: 'Movement +3',
    }) as Extract<Card, { kind: 'Unit' }>;
    expect(card.movementPlus).toBe(3);
    expect(card.threshold).toEqual({ Fire: 1 });
    const game = setup();
    const cheetah = addUnit(game, card.name, 0, 1, { power: card.power, movementPlus: card.movementPlus });
    (cheetah as any)._srcCard = card;
    expect(neighborsFor(cheetah, game)).toContainEqual({ x: 4, y: 1, region: 'surface' });
    expect(neighborsFor(cheetah, game)).not.toContainEqual({ x: 4, y: 2, region: 'surface' });
  });

  it('gives Snapjaw Raptor Charge and an acquired Stealth mark on entry', () => {
    const card = mapRowToCard({
      name: 'Snapjaw Raptor', type: 'Minion', rarity: 'Exceptional', element: 'Fire', cost: 2,
      attack: 2, thresholds: { fire: 2 }, subTypes: ['Beast'], rulesText: 'Charge, Stealth',
    }) as Extract<Card, { kind: 'Unit' }>;
    expect(card.charge).toBe(true);
    expect(card.stealth).toBe(true);
    const game = setup();
    const raptor = addUnit(game, card.name, 2, 2, { power: card.power, summonedThisTurn: !card.charge });
    (raptor as any)._srcCard = card;
    handleUnitSummoned(game, 1, raptor, card);
    refreshUnitArtifactPassives(game, raptor);
    expect(raptor.summonedThisTurn).toBe(false);
    expect(raptor.stealth).toBe(true);
    expect(unitAbilityValueNow(game, raptor, 'charge')).toBe(1);
  });
});

describe('Pass-plug Serpent surface entry trigger', () => {
  it('unburrows at a nearby allied site when an enemy moves there, without tapping or curing sickness', async () => {
    const game = setup();
    (game as any)._cpuPlayerIds = [1];
    const serpent = serpentAt(game, 2, 2, { tapped: true, summonedThisTurn: true });
    const enemy = addUnit(game, 'Enemy', 4, 1, { player: 2 });
    expect(moveUnitTo(game, enemy, 3, 1, 'surface')).toBe(true);
    await Promise.resolve();
    expect({ x: serpent.x, y: serpent.y, region: serpent.region }).toEqual({ x: 3, y: 1, region: 'surface' });
    expect(serpent.tapped).toBe(true);
    expect(serpent.summonedThisTurn).toBe(true);
    expect(game.board[2][2].units).not.toContain(serpent);
    expect(game.board[1][3].units).toContain(serpent);
  });

  it('also reacts to enemy Avatars entering the surface', async () => {
    const game = setup();
    (game as any)._cpuPlayerIds = [1];
    const serpent = serpentAt(game, 2, 1);
    expect(moveUnitTo(game, game.avatars[2], 2, 1, 'surface')).toBe(true);
    await Promise.resolve();
    expect(serpent.region).toBe('surface');
  });

  it('also reacts to an enemy summon, even when that enemy is silenced', async () => {
    const game = setup();
    (game as any)._cpuPlayerIds = [1];
    const serpent = serpentAt(game, 2, 2);
    const enemy = addUnit(game, 'Enemy', 3, 1, { player: 2 });
    (game as any)._tempSilencedUnits = { [enemy.id]: game.turnNumber + 1 };
    handleUnitSummoned(game, 2, enemy, (enemy as any)._srcCard);
    await Promise.resolve();
    expect({ x: serpent.x, y: serpent.y, region: serpent.region }).toEqual({ x: 3, y: 1, region: 'surface' });
  });

  it('offers the optional choice to the Serpent controller and allows declining', async () => {
    const game = setup();
    const serpent = serpentAt(game);
    const enemy = addUnit(game, 'Enemy', 3, 1, { player: 2 });
    const choose = vi.fn(async () => false);
    await triggerPassPlugSerpentEntry(game, enemy, choose);
    expect(choose).toHaveBeenCalledWith(1, expect.objectContaining({ confirmLabel: 'Unburrow' }));
    expect(serpent.region).toBe('underground');
  });

  it.each(['allied', 'enemy-site', 'distant', 'underground', 'surface-serpent', 'silenced-serpent', 'disabled-serpent'] as const)(
    'does not react to an ineligible %s entry', async (scenario) => {
      const game = setup();
      const serpent = serpentAt(game);
      const enemy = addUnit(game, 'Enemy', 3, 1, { player: 2 });
      if (scenario === 'allied') enemy.player = 1;
      if (scenario === 'enemy-site') game.board[1][3].site!.controller = 2;
      if (scenario === 'distant') { enemy.x = 4; enemy.y = 0; }
      if (scenario === 'underground') enemy.region = 'underground';
      if (scenario === 'surface-serpent') serpent.region = 'surface';
      if (scenario === 'silenced-serpent') (game as any)._tempSilencedUnits = { [serpent.id]: game.turnNumber + 1 };
      if (scenario === 'disabled-serpent') (serpent as any)._frozenHorrorDisabledUntilPid = 1;
      const choose = vi.fn(async () => true);
      await triggerPassPlugSerpentEntry(game, enemy, choose);
      expect(choose).not.toHaveBeenCalled();
      expect(serpent.x).toBe(2);
      expect(serpent.y).toBe(2);
    },
  );

  it('revalidates the Serpent after its controller responds', async () => {
    const game = setup();
    const serpent = serpentAt(game);
    const enemy = addUnit(game, 'Enemy', 3, 1, { player: 2 });
    const choose = vi.fn(async () => {
      game.board[2][2].units = game.board[2][2].units.filter(unit => unit.id !== serpent.id);
      return true;
    });
    await triggerPassPlugSerpentEntry(game, enemy, choose);
    expect(game.board.flat().flatMap(cell => cell.units)).not.toContain(serpent);
  });
});

describe('Flat Realm Society edge restriction', () => {
  it.each(['Polar Bears', 'Polar Explorers', 'Ruler of Thul'])(
    'prevents %s from crossing the top/bottom edges', (name) => {
      const game = setup();
      const polar = addUnit(game, name, 1, 0);
      expect(neighborsFor(polar, game)).toContainEqual({ x: 1, y: 3, region: 'surface' });
      addUnit(game, 'Flat Realm Society', 4, 3, { player: 2 });
      expect(neighborsFor(polar, game)).not.toContainEqual({ x: 1, y: 3, region: 'surface' });
      expect(neighborsFor(polar, game)).toContainEqual({ x: 1, y: 1, region: 'surface' });
    },
  );

  it('prevents the Magellan Globe connection across both horizontal and vertical edges', () => {
    const game = setup();
    putMagellanGlobe(game);
    const unit = addUnit(game, 'Foot Soldier', 0, 0);
    expect(neighborsFor(unit, game)).toContainEqual({ x: 4, y: 0, region: 'surface' });
    expect(neighborsFor(unit, game)).toContainEqual({ x: 0, y: 3, region: 'surface' });
    const enemy = addUnit(game, 'Enemy', 0, 3, { player: 2 });
    expect(neighborsFor(enemy, game)).toContainEqual({ x: 4, y: 3, region: 'surface' });
    addUnit(game, 'Flat Realm Society', 4, 3);
    expect(neighborsFor(unit, game)).not.toContainEqual({ x: 4, y: 0, region: 'surface' });
    expect(neighborsFor(unit, game)).not.toContainEqual({ x: 0, y: 3, region: 'surface' });
  });

  it('blocks Aino and explicit edge crossing while leaving in-realm teleportation intact', () => {
    const game = setup();
    (game as any)._cpuPlayerIds = [1];
    const aino = addUnit(game, 'Aino', 1, 0);
    addUnit(game, 'Flat Realm Society', 4, 3);
    processAinoAtEndOfTurn(game, 1);
    expect(aino.y).toBe(0);
    expect(aino.stealth).not.toBe(true);
    expect(moveUnitTo(game, aino, 1, 3, 'surface', { crossesRealmEdge: true })).toBe(false);
    expect(moveUnitTo(game, aino, 1, 3, 'surface', { teleport: true })).toBe(true);
  });

  it.each(['silenced', 'disabled', 'removed'] as const)('does not restrict edges when the Society is %s', (state) => {
    const game = setup();
    const polar = addUnit(game, 'Polar Bears', 1, 0);
    const society = addUnit(game, 'Flat Realm Society', 4, 3);
    expect(realmEdgesLocked(game)).toBe(true);
    if (state === 'silenced') (game as any)._tempSilencedUnits = { [society.id]: game.turnNumber + 1 };
    if (state === 'disabled') (society as any)._frozenHorrorDisabledUntilPid = 1;
    if (state === 'removed') game.board[3][4].units = [];
    expect(realmEdgesLocked(game)).toBe(false);
    expect(neighborsFor(polar, game)).toContainEqual({ x: 1, y: 3, region: 'surface' });
  });
});
