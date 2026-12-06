import { describe, expect, it } from 'vitest';
import {
  activateSouthpawDyrodor, beginTurnForTest, bestSouthpawOrientation, castFrostbolt,
  activateTrapSite, disableUnitUntilNextTurn, forcePlaceSite, handleUnitSummoned, isMinionDisabledHere, mapRowToCard,
  refreshUnitArtifactPassives, resolveElementalGenesis, southpawDamagePattern,
  startGameForTest, unitCanCastElement, unitCannotBeModified, type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';
import previews from './data/newCards.preview.json';

type Minion = Extract<Card, { kind: 'Unit' }>;

function setup(): Game {
  const game = startGameForTest({
    avatars: {
      1: { card: { id: 'a1', kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER' } },
      2: { card: { id: 'a2', kind: 'Avatar', name: 'Sorcerer', element: 'Water', power: 1, life: 20, code: 'SORCERER' } },
    },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1; game.turnNumber = 1; game.phase = 'Main';
  (game as any)._cpuPlayerIds = [1, 2];
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  }
  return game;
}

const card = (name: string): Minion => {
  const entry = previews.cards.find(entry => entry.definition.name === name);
  if (entry) return mapRowToCard(entry.definition as any) as Minion;
  return { id: name, kind: 'Unit', name, element: 'Earth', cost: 1, threshold: {}, power: 20, def: 20, text: '', spellcaster: undefined };
};

function add(game: Game, name: string, x: number, y: number, options: Partial<Token> = {}): Token {
  const source = card(name);
  const unit: Token = {
    ...source, id: `${source.id}-unit-${game.board.flat().flatMap(cell => cell.units).length}`,
    kind: 'Token', player: 1, x, y, region: 'surface', tapped: false, summonedThisTurn: false,
    damage: 0, carrying: [], ...options,
  };
  (unit as any)._srcCard = source;
  game.board[y][x].units.push(unit);
  return unit;
}

function equip(game: Game, unit: Token, name: string): void {
  const artifact: Artifact = {
    id: name, kind: 'Artifact', name, player: unit.player, owner: unit.player,
    x: unit.x, y: unit.y, region: unit.region, carriedBy: unit.id,
  };
  game.artifacts.push(artifact); unit.carrying.push(artifact.id);
  refreshUnitArtifactPassives(game, unit);
}

describe('Frostbolt', () => {
  it('impacts an enemy sharing the caster location before advancing a step, while ignoring allies there', async () => {
    const game = setup();
    const avatar = game.avatars[1];
    const originEnemy = add(game, 'Origin Enemy', avatar.x, avatar.y, { player: 2 });
    const originAlly = add(game, 'Origin Ally', avatar.x, avatar.y);
    const forwardEnemy = add(game, 'Forward Enemy', avatar.x, avatar.y - 1, { player: 2 });
    await castFrostbolt(game, 1, 'N', { x: avatar.x, y: avatar.y, region: 'surface' });
    expect(originEnemy.damage).toBe(3);
    expect(originAlly.damage).toBe(0);
    expect(avatar.life).toBe(20);
    expect(forwardEnemy.damage).toBe(0);
    expect(isMinionDisabledHere(game, originEnemy)).toBe(true);
    expect(isMinionDisabledHere(game, originAlly)).toBe(true);
  });

  it('makes each Volcanic Eruption projectile inspect its trap origin first', async () => {
    const game = setup();
    const entry = previews.cards.find(entry => entry.definition.name === 'Volcanic Eruption')!;
    forcePlaceSite(game, 1, 2, 2, mapRowToCard(entry.definition as any) as Extract<Card, { kind: 'Site' }>);
    const originEnemy = add(game, 'Origin Enemy', 2, 2, { player: 2 });
    const originAlly = add(game, 'Origin Ally', 2, 2);
    const eastEnemy = add(game, 'East Enemy', 3, 2, { player: 2 });
    expect(await activateTrapSite(game, 1, 2, 2, { omitDirection: 'N' })).toBe(true);
    expect(originEnemy.damage).toBe(3);
    expect(originAlly.damage).toBe(0);
    expect(eastEnemy.damage).toBe(0);
  });

  it('casts from an actual Avatar UUID and disables the impact location plus four orthogonal neighbors', async () => {
    const game = setup();
    const primary = add(game, 'Primary', 2, 2, { player: 2 });
    const adjacent = add(game, 'Adjacent', 3, 2, { player: 2 });
    const diagonal = add(game, 'Diagonal', 3, 1, { player: 2 });
    const below = add(game, 'Below', 2, 2, { player: 2, region: 'underground' });
    (game as any)._lastCasterId = game.avatars[1].id;
    expect(await runSpell(game, 1, { name: 'Frostbolt' }, { kind: 'immediate' })).toBe(true);
    expect(primary.damage).toBe(3);
    expect(isMinionDisabledHere(game, primary)).toBe(true);
    expect(isMinionDisabledHere(game, adjacent)).toBe(true);
    expect(isMinionDisabledHere(game, diagonal)).toBe(false);
    expect(isMinionDisabledHere(game, below)).toBe(false);
    expect(isMinionDisabledHere(game, game.avatars[1])).toBe(false);
  });

  it('hits Ward rather than passing through it, and removes Ward/Stealth from adjacent disabled minions', async () => {
    const game = setup();
    const primary = add(game, 'Warded', 2, 2, { player: 2 });
    const adjacent = add(game, 'Hidden Neighbor', 3, 2, { player: 2, stealth: true });
    (primary as any)._ward = 1; (adjacent as any)._ward = 1;
    await castFrostbolt(game, 1, 'N', { x: 2, y: 3, region: 'surface' });
    expect(primary.damage).toBe(0);
    expect((primary as any)._ward ?? 0).toBe(0);
    expect(isMinionDisabledHere(game, primary)).toBe(true);
    expect(adjacent.stealth).toBe(false);
    expect((adjacent as any)._ward ?? 0).toBe(0);
  });

  it('stops at void without an impact or freeze, and does not disable newly arriving units', async () => {
    const game = setup();
    game.board[2][2].site = null;
    const beyond = add(game, 'Beyond Void', 2, 1, { player: 2 });
    await castFrostbolt(game, 1, 'N', { x: 2, y: 3, region: 'surface' });
    expect(beyond.damage).toBe(0);
    expect(isMinionDisabledHere(game, beyond)).toBe(false);
    game.board[2][2].site = { id: 'restored', type: 'Site', name: 'Plain', elements: ['Earth'], controller: 1, isWater: false };
    await castFrostbolt(game, 1, 'N', { x: 2, y: 3, region: 'surface' });
    const newcomer = add(game, 'Newcomer', 3, 1);
    expect(isMinionDisabledHere(game, newcomer)).toBe(false);
  });

  it('remains spell damage, so Amulet of Niniane prevents its damage but not the impact disable', async () => {
    const game = setup();
    const target = add(game, 'Protected', 2, 2, { player: 2 });
    equip(game, target, 'Amulet of Niniane');
    (game as any)._lastCasterId = game.avatars[1].id;
    await runSpell(game, 1, { name: 'Frostbolt' }, { kind: 'immediate' });
    expect(target.damage).toBe(0);
    expect(isMinionDisabledHere(game, target)).toBe(true);
  });
});

describe('Elemental Genesis and expiry', () => {
  it('Frost Elemental can disable another unit at its current location', () => {
    const game = setup();
    const elemental = add(game, 'Frost Elemental', 2, 2);
    const target = add(game, 'Enemy', 2, 2, { player: 2, stealth: false });
    handleUnitSummoned(game, 1, elemental, (elemental as any)._srcCard);
    expect(isMinionDisabledHere(game, target)).toBe(true);
    expect(target.damage).toBe(0);
  });

  it('Lava Elemental deals minion-ability damage to an adjacent target, not Fire Magic damage', () => {
    const game = setup();
    const elemental = add(game, 'Lava Elemental', 2, 2);
    const target = add(game, 'Lava Salamander', 3, 2, { player: 2 });
    handleUnitSummoned(game, 1, elemental, (elemental as any)._srcCard);
    expect(target.damage).toBe(2);
    handleUnitSummoned(game, 1, elemental, (elemental as any)._srcCard);
    expect(target.damage).toBe(2);
  });

  it('honors same-region adjacency and allows selecting an Avatar without disabling it', async () => {
    const game = setup(); (game as any)._cpuPlayerIds = [];
    const elemental = add(game, 'Frost Elemental', 2, 2);
    const diagonal = add(game, 'Diagonal', 3, 1, { player: 2 });
    const below = add(game, 'Below', 3, 2, { player: 2, region: 'underground' });
    await resolveElementalGenesis(game, elemental, async (_pid, choices) => {
      expect(choices.options.map(option => option.value)).not.toContain(diagonal.id);
      expect(choices.options.map(option => option.value)).not.toContain(below.id);
      return game.avatars[1].id;
    });
    expect(isMinionDisabledHere(game, game.avatars[1])).toBe(false);
  });

  it('expires at the disabling controller next turn, not the victim turn', () => {
    const game = setup();
    const target = add(game, 'Victim', 2, 2, { player: 2 });
    disableUnitUntilNextTurn(game, target, 1, 'Frost Elemental');
    game.turn = 2; game.turnNumber = 2; game.phase = 'Start'; beginTurnForTest(game);
    expect(isMinionDisabledHere(game, target)).toBe(true);
    game.turn = 1; game.turnNumber = 3; game.phase = 'Start'; beginTurnForTest(game);
    expect(isMinionDisabledHere(game, target)).toBe(false);
  });

  it('does not resolve a silenced Elemental Genesis', () => {
    const game = setup();
    const elemental = add(game, 'Lava Elemental', 2, 2);
    const target = add(game, 'Enemy', 3, 2, { player: 2 });
    (game as any)._tempSilencedUnits = { [elemental.id]: 3 };
    handleUnitSummoned(game, 1, elemental, (elemental as any)._srcCard);
    expect(target.damage).toBe(0);
  });

  it.each(['Frost Elemental', 'Lava Elemental'])('allows %s to select enemy Ward, which breaks instead of resolving the effect', async name => {
    const game = setup(); (game as any)._cpuPlayerIds = [];
    const elemental = add(game, name, 2, 2);
    const target = add(game, 'Warded Enemy', 3, 2, { player: 2 });
    (target as any)._ward = 1;
    await resolveElementalGenesis(game, elemental, async (_pid, choices) => {
      expect(choices.options.map(option => option.value)).toContain(target.id);
      expect((target as any)._ward).toBe(1);
      return target.id;
    });
    expect((target as any)._ward ?? 0).toBe(0);
    expect(target.damage).toBe(0);
    expect(isMinionDisabledHere(game, target)).toBe(false);
  });

  it('can disable an allied Warded minion, removing its Ward as a consequence of Disabled', async () => {
    const game = setup(); (game as any)._cpuPlayerIds = [];
    const elemental = add(game, 'Frost Elemental', 2, 2);
    const target = add(game, 'Warded Ally', 3, 2);
    (target as any)._ward = 1;
    await resolveElementalGenesis(game, elemental, async () => target.id);
    expect(isMinionDisabledHere(game, target)).toBe(true);
    expect((target as any)._ward ?? 0).toBe(0);
  });

  it('cannot disable Monks of Kobalsa, including while a stale Silence marker is present', async () => {
    const game = setup(); (game as any)._cpuPlayerIds = [];
    const elemental = add(game, 'Frost Elemental', 2, 2);
    const monks = add(game, 'Monks of Kobalsa', 3, 2, { player: 2 });
    (game as any)._tempSilencedUnits = { [monks.id]: 3 };
    expect(unitCannotBeModified(game, monks)).toBe(true);
    expect(disableUnitUntilNextTurn(game, monks, 1, 'Test')).toBe(false);
    await resolveElementalGenesis(game, elemental, async () => monks.id);
    expect(isMinionDisabledHere(game, monks)).toBe(false);
    expect((monks as any)._timedUnitDisables).toBeUndefined();
  });

  it('honors copied printed immutability but still permits ordinary damage', async () => {
    const game = setup();
    const copy = add(game, 'Copied Monks', 2, 2, { player: 2 });
    (copy as any)._srcCard.text = 'Can’t be modified.';
    expect(disableUnitUntilNextTurn(game, copy, 1, 'Frostbolt')).toBe(false);
    await castFrostbolt(game, 1, 'N', { x: 2, y: 3, region: 'surface' });
    expect(copy.damage).toBe(3);
    expect(isMinionDisabledHere(game, copy)).toBe(false);
  });
});

describe('Colored Spellcasters', () => {
  it.each([
    ['Frost Elemental', ['Air', 'Water'], ['Earth', 'Fire']],
    ['Lava Elemental', ['Earth', 'Fire'], ['Air', 'Water']],
  ] as const)('%s casts only its permitted elemental spells', (name, permitted, forbidden) => {
    const game = setup(); const elemental = add(game, name, 2, 2);
    for (const element of permitted) expect(unitCanCastElement(game, elemental, element, { [element]: 1 })).toBe(true);
    for (const element of forbidden) expect(unitCanCastElement(game, elemental, element, { [element]: 1 })).toBe(false);
    expect(unitCanCastElement(game, elemental, 'Air', {})).toBe(false);
  });

  it('matches any required element on a mixed spell and respects disabled status', () => {
    const game = setup(); const elemental = add(game, 'Frost Elemental', 2, 2);
    expect(unitCanCastElement(game, elemental, 'Earth', { Earth: 1, Water: 1 })).toBe(true);
    expect(unitCanCastElement(game, elemental, 'Earth', { Earth: 1, Fire: 1 })).toBe(false);
    disableUnitUntilNextTurn(game, elemental, 2, 'Test');
    expect(unitCanCastElement(game, elemental, 'Water', { Water: 1 })).toBe(false);
  });

  it('retains the equipment grant while Silence prevents casting', () => {
    const game = setup(); const elemental = add(game, 'Frost Elemental', 2, 2);
    equip(game, elemental, 'Hand of Glory');
    (game as any)._tempSilencedUnits = { [elemental.id]: 3 };
    refreshUnitArtifactPassives(game, elemental);
    expect(elemental.spellcaster).toBe(true);
    expect(unitCanCastElement(game, elemental, 'Fire', { Fire: 1 })).toBe(false);
    expect(unitCanCastElement(game, elemental, 'Air', { Air: 1 })).toBe(false);
    expect(unitCanCastElement(game, elemental, 'Water', { Water: 1 })).toBe(false);
  });
});

describe('Southpaw Dyrodor damage grid', () => {
  it('matches the printed 4/3/2/1 grid and supports rotation but not reflection', () => {
    expect(southpawDamagePattern()).toEqual([
      { dx: -1, dy: 0, damage: 4 }, { dx: -1, dy: -1, damage: 3 },
      { dx: 0, dy: -1, damage: 2 }, { dx: 1, dy: -1, damage: 1 },
    ]);
    expect(southpawDamagePattern(1)[0]).toEqual({ dx: 0, dy: -1, damage: 4 });
    expect(southpawDamagePattern(0, true)).toEqual([]);
  });

  it('hits allies and enemies in its region and taps to pay, without hitting below the grid', () => {
    const game = setup(); const source = add(game, 'Southpaw Dyrodor', 2, 2);
    const west = add(game, 'West Enemy', 1, 2, { player: 2 });
    const nw = add(game, 'NW Ally', 1, 1);
    const north = add(game, 'North Enemy', 2, 1, { player: 2 });
    const ne = add(game, 'NE Enemy', 3, 1, { player: 2 });
    const below = add(game, 'Below', 1, 2, { player: 2, region: 'underground' });
    expect(activateSouthpawDyrodor(game, source)).toBe(true);
    expect([west.damage, nw.damage, north.damage, ne.damage]).toEqual([4, 3, 2, 1]);
    expect(below.damage).toBe(0); expect(source.tapped).toBe(true);
    expect(activateSouthpawDyrodor(game, source)).toBe(false);
  });

  it('damages oversized units once per affected location, with the whole grid simultaneous', () => {
    const game = setup(); const source = add(game, 'Southpaw Dyrodor', 2, 2);
    const multi = add(game, 'Megamoeba', 1, 2, { player: 2 });
    (multi as any)._multiTileLocations = [{ x: 1, y: 2, region: 'surface' }, { x: 1, y: 1, region: 'surface' }];
    game.board[1][1].units.push(multi);
    activateSouthpawDyrodor(game, source);
    expect(multi.damage).toBe(7);
  });

  it('keeps Sir Gawain present for all simultaneous grid hits before death checks', () => {
    const game = setup(); const source = add(game, 'Southpaw Dyrodor', 2, 2);
    const west = add(game, 'West', 1, 2, { player: 2 });
    const north = add(game, 'North', 2, 1, { player: 2 });
    const gawain = add(game, 'Sir Gawain', 1, 1, { player: 2, power: 4, def: 4 });
    activateSouthpawDyrodor(game, source);
    expect(west.damage).toBe(0); expect(north.damage).toBe(0);
    expect(game.board[1][1].units.some(unit => unit.id === gawain.id)).toBe(false);
  });

  it.each(['silenced', 'disabled', 'sick'] as const)('cannot activate while %s', state => {
    const game = setup(); const source = add(game, 'Southpaw Dyrodor', 2, 2);
    if (state === 'silenced') (game as any)._tempSilencedUnits = { [source.id]: 3 };
    if (state === 'disabled') disableUnitUntilNextTurn(game, source, 2, 'Test');
    if (state === 'sick') source.summonedThisTurn = true;
    expect(activateSouthpawDyrodor(game, source)).toBe(false);
    expect(source.tapped).toBe(false);
  });

  it('AI chooses a useful non-mirrored orientation without hitting its own Avatar', () => {
    const game = setup(); const source = add(game, 'Southpaw Dyrodor', 2, 2);
    const enemy = add(game, 'Enemy', 3, 2, { player: 2 });
    const orientation = bestSouthpawOrientation(game, source);
    expect(orientation.score).toBeGreaterThan(0);
    expect(orientation.reflected).toBe(false);
    activateSouthpawDyrodor(game, source, orientation.turns, orientation.reflected);
    expect(enemy.damage).toBe(2);
    expect(game.avatars[1].life).toBe(20);
  });
});
